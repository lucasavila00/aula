//! The sign-ins: one row of `sign_ins` for each browser and each MCP client that is signed in. The row has
//! the person and the refresh token of the issuer. Each other thing that gives access is a key of one row.
//!
//! The server believes a yes of the issuer for one hour. `Server::renew` is the only function that says if a
//! key gives access, and that asks the issuer again.

use std::fmt;
use std::sync::Arc;
use std::time::Duration;

use sqlx::SqliteConnection;
use tokio::time::Instant;

use crate::answer::Failure;
use crate::issuer::{Answer, Issuer, Refreshed, Refused};
use crate::levels::{Level, level_of};
use crate::people::PersonId;
use crate::sealed::{self, Use};
use crate::server::Server;
use crate::session::now;

/// How long the server believes a yes of the issuer: the longest that a person whom the issuer cut off can
/// still use the app.
const YES_SECONDS: i64 = 3600;
/// A sign-in that nobody uses for this time ends.
const UNUSED_SECONDS: i64 = 90 * 24 * 3600;
/// The time between two questions for a sign-in when the first one got no yes and no no.
const AGAIN: Duration = Duration::from_secs(5);

/// The signed-in person of a request.
#[derive(Clone)]
pub struct Person {
    /// The id of the sign-in.
    pub sign_in: i64,
    pub id: PersonId,
    /// In lower case.
    pub email: String,
    pub level: Level,
    /// Whether the person turned on code mode.
    pub code_mode: bool,
    /// Whether the person turned on **Show archived projects**. It counts only for an admin: `Person::in_web_app`.
    pub show_archived: bool,
}

/// What a key of a sign-in gives.
pub enum Renewed {
    Signed(Person),
    Ended,
    /// The issuer is down: `Server::try_again` is the text for the person.
    Unavailable,
}

/// The last sign-in of a lock for which the issuer said no yes and no no.
pub struct Unknown {
    sign_in: i64,
    at: Instant,
    /// The issuer is down. Another cause is in the settings of the install.
    down: bool,
}

/// A person who signed in at the issuer, before the row.
pub struct Started {
    pub subject: String,
    /// In lower case.
    email: String,
    upstream: Vec<u8>,
}

/// A row of `sign_ins`, with its person.
struct Row {
    person: Person,
    subject: String,
    upstream: Vec<u8>,
    /// The seconds since the last yes.
    age: i64,
}

impl Server {
    /// The person of a sign-in, when the issuer said yes less than one hour ago. If not, it asks the issuer
    /// first.
    pub async fn renew(self: &Arc<Self>, sign_in: i64) -> Result<Renewed, Failure> {
        match self.sign_in(sign_in).await? {
            None => Ok(Renewed::Ended),
            Some(row) if row.age < YES_SECONDS => Ok(Renewed::Signed(row.person)),
            Some(_) => {
                // A request that goes away does not stop this: the issuer can have changed its refresh token.
                let server = self.clone();
                tokio::spawn(async move { server.ask(sign_in).await }).await?
            }
        }
    }

    /// Asks the issuer. The requests of a sign-in that come at the same time wait for the first one, and have
    /// its answer.
    async fn ask(&self, id: i64) -> Result<Renewed, Failure> {
        let locks = &self.refreshes;
        let mut last = locks[usize::try_from(id)? % locks.len()].lock().await;
        let Some(row) = self.sign_in(id).await? else { return Ok(Renewed::Ended) };
        if row.age < YES_SECONDS {
            return Ok(Renewed::Signed(row.person));
        }
        if let Some(last) = &*last
            && last.sign_in == id
            && last.at.elapsed() < AGAIN
        {
            return self.unknown(last.down);
        }
        let (issuer, secret) = (&self.settings.issuer, &self.settings.client_secret);
        let upstream = sealed::open(secret, Use::Refresh, &row.subject, &row.upstream);
        let Some(upstream) = upstream.and_then(|token| String::from_utf8(token).ok()) else {
            // The client secret changed.
            self.end(id).await?;
            return Ok(Renewed::Ended);
        };
        let Refreshed { refresh, answer } = Issuer::refresh(self, &upstream).await;
        if let Some(refresh) = refresh {
            let upstream = sealed::seal(secret, Use::Refresh, &row.subject, refresh.as_bytes())?;
            sqlx::query!("UPDATE sign_ins SET upstream = ? WHERE id = ?", upstream, id)
                .execute(&self.database)
                .await?;
        }
        let (down, cause) = match answer {
            Answer::Yes => {
                let now = now()?;
                let kept =
                    sqlx::query!("UPDATE sign_ins SET confirmed_at = ? WHERE id = ?", now, id)
                        .execute(&self.database)
                        .await?;
                // The person can have signed out since the read above.
                let ended = kept.rows_affected() == 0;
                return Ok(if ended { Renewed::Ended } else { Renewed::Signed(row.person) });
            }
            Answer::No(cause) => {
                eprintln!("aula-cloud: {issuer} ended a sign-in: {cause}");
                self.end(id).await?;
                return Ok(Renewed::Ended);
            }
            Answer::Down(cause) => (true, cause),
            Answer::Failed(cause) => (false, cause),
        };
        eprintln!("aula-cloud error: a refresh at {issuer} failed: {cause}");
        *last = Some(Unknown { sign_in: id, at: Instant::now(), down });
        self.unknown(down)
    }

    /// The answer when the issuer said no yes and no no.
    fn unknown(&self, down: bool) -> Result<Renewed, Failure> {
        if down {
            Ok(Renewed::Unavailable)
        } else {
            Err(format!("{} refused a request of this app", self.settings.issuer).into())
        }
    }

    /// The row of a sign-in that is in use.
    async fn sign_in(&self, id: i64) -> Result<Option<Row>, Failure> {
        let now = now()?;
        let row = sqlx::query!(
            r#"SELECT person AS "person: PersonId", subject, email, level, code_mode AS "code_mode: bool",
                 show_archived AS "show_archived: bool", upstream, confirmed_at
               FROM sign_ins JOIN people ON people.id = person WHERE sign_ins.id = ?"#,
            id,
        )
        .fetch_optional(&self.database)
        .await?;
        let row = row.map(|row| Row {
            person: Person {
                sign_in: id,
                id: row.person,
                level: level_of(&self.settings, &row.email, &row.level),
                email: row.email,
                code_mode: row.code_mode,
                show_archived: row.show_archived,
            },
            subject: row.subject,
            upstream: row.upstream,
            age: now - row.confirmed_at,
        });
        Ok(row.filter(|row| row.age < UNUSED_SECONDS))
    }

    /// The person of a code of the issuer, or why there is none. An issuer that gives no refresh token cannot
    /// be asked again, so it makes no sign-in.
    pub async fn start(
        &self,
        code: &str,
        verifier: &str,
    ) -> Result<Result<Started, Refused>, Failure> {
        let settings = &self.settings;
        let tokens = match Issuer::discover(self).await?.tokens(code, verifier).await? {
            Ok(tokens) => tokens,
            Err(refused) => return Ok(Err(refused)),
        };
        let Some(upstream) = tokens.refresh else {
            return Ok(Err(Refused(format!(
                "{} gave no refresh token (its answer had {}): turn on the refresh tokens of the client {}",
                settings.issuer,
                tokens.fields.join(", "),
                settings.client_id
            ))));
        };
        let person = tokens.person;
        let Some(email) = person.email else {
            return Ok(Err(Refused(format!(
                "{} gave no email for this person: aula-cloud needs the claim email in the access token of the client {}",
                settings.issuer, settings.client_id
            ))));
        };
        let secret = &settings.client_secret;
        Ok(Ok(Started {
            upstream: sealed::seal(secret, Use::Refresh, &person.subject, upstream.as_bytes())?,
            subject: person.subject,
            email: email.to_lowercase(),
        }))
    }

    /// Ends a sign-in and all its keys.
    pub async fn end(&self, id: i64) -> Result<(), Failure> {
        sqlx::query!("DELETE FROM sign_ins WHERE id = ?", id).execute(&self.database).await?;
        Ok(())
    }

    /// What a person reads when the issuer is down.
    pub fn try_again(&self) -> impl fmt::Display {
        format!("{} is down: try again", self.settings.issuer)
    }
}

impl Started {
    /// Writes the row, and that of the person: the id of the sign-in. `cookie` is the SHA-256 of the cookie of a browser. This deletes the sign-ins
    /// that nobody uses.
    pub async fn write(
        &self,
        database: &mut SqliteConnection,
        cookie: Option<&str>,
    ) -> Result<i64, Failure> {
        let now = now()?;
        let unused = now - UNUSED_SECONDS;
        sqlx::query!(
            "DELETE FROM sign_ins WHERE confirmed_at <= ?
               OR id IN (SELECT id FROM oauth_grants WHERE code_used = 0 AND code_ends <= ?)",
            unused,
            now,
        )
        .execute(&mut *database)
        .await?;
        let new = PersonId::new();
        let person = sqlx::query_scalar!(
            r#"INSERT INTO people (id, subject, email) VALUES (?, ?, ?)
               ON CONFLICT (subject) DO UPDATE SET email = excluded.email
               RETURNING id AS "id: PersonId""#,
            new,
            self.subject,
            self.email,
        )
        .fetch_one(&mut *database)
        .await?;
        let row = sqlx::query!(
            "INSERT INTO sign_ins (person, upstream, confirmed_at, cookie) VALUES (?, ?, ?, ?)",
            person,
            self.upstream,
            now,
            cookie,
        )
        .execute(&mut *database)
        .await?;
        Ok(row.last_insert_rowid())
    }
}

#[cfg(test)]
mod tests;
