//! The sign-ins: one row of `sign_ins` for each browser and each MCP client that is signed in. The row has
//! the person and the refresh token of the issuer. Each other thing that gives access is a key of one row.
//!
//! The server believes a yes of the issuer for one hour. `Server::renew` is the only function that says if a
//! key gives access, and that asks the issuer again.

use std::fmt;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_store::people::PersonId;
use sqlx::PgConnection;
use tokio::time::Instant;

use crate::answer::Failure;
use crate::issuer::{Answer, Issuer, Pending, Refreshed, Refused};
use crate::levels::{Level, level_of};
use crate::sealed::{self, Use};
use crate::server::Server;

/// How long the server believes a yes of the issuer: the longest that a person whom the issuer cut off can
/// still use the app.
const YES_SECONDS: i64 = 3600;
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
        let Refreshed { refresh, answer } = Issuer::refresh(self, &row.subject, &upstream).await;
        if let Some(refresh) = refresh {
            let upstream = sealed::seal(secret, Use::Refresh, &row.subject, refresh.as_bytes())?;
            sqlx::query!("UPDATE sign_ins SET upstream = $1 WHERE id = $2", upstream, id)
                .execute(&self.store.database)
                .await?;
        }
        let (down, cause) = match answer {
            Answer::Yes(email) => {
                if let Some(email) = email {
                    let person = row.person.id.key();
                    sqlx::query!("UPDATE people SET email = $1 WHERE id = $2", email, person)
                        .execute(&self.store.database)
                        .await?;
                }
                sqlx::query!("UPDATE sign_ins SET confirmed_at = now() WHERE id = $1", id)
                    .execute(&self.store.database)
                    .await?;
                // The person can have signed out since the read above.
                let row = self.sign_in(id).await?;
                return Ok(row.map_or(Renewed::Ended, |row| Renewed::Signed(row.person)));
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

    /// The row of a sign-in. One that nobody used for 90 days ended.
    async fn sign_in(&self, id: i64) -> Result<Option<Row>, Failure> {
        let row = sqlx::query!(
            r#"SELECT person AS "person: PersonId", subject, email, level, code_mode, show_archived, upstream,
                 EXTRACT(EPOCH FROM now() - confirmed_at)::BIGINT AS "age!"
               FROM sign_ins JOIN people ON people.id = person
               WHERE sign_ins.id = $1 AND confirmed_at > now() - interval '90 days'"#,
            id,
        )
        .fetch_optional(&self.store.database)
        .await?;
        Ok(row.map(|row| Row {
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
            age: row.age,
        }))
    }

    /// The person of a code of the issuer, or why there is none. An issuer that gives no refresh token cannot
    /// be asked again, so it makes no sign-in.
    pub async fn start(
        &self,
        code: String,
        pending: Pending,
    ) -> Result<Result<Started, Refused>, Failure> {
        let settings = &self.settings;
        let tokens = match Issuer::discover(self).await?.tokens(code, pending).await? {
            Ok(tokens) => tokens,
            Err(refused) => return Ok(Err(refused)),
        };
        let Some(upstream) = tokens.refresh else {
            return Ok(Err(Refused(format!(
                "{} gave no refresh token: turn on the refresh tokens of the client {}",
                settings.issuer, settings.client_id
            ))));
        };
        let person = tokens.person;
        let Some(email) = person.email else {
            return Ok(Err(Refused(format!(
                "{} gave no email for this person: give the person an email, and put the claim email in the ID token of the client {}",
                settings.issuer, settings.client_id
            ))));
        };
        let secret = &settings.client_secret;
        Ok(Ok(Started {
            upstream: sealed::seal(secret, Use::Refresh, &person.subject, upstream.as_bytes())?,
            subject: person.subject,
            email,
        }))
    }

    /// Ends a sign-in and all its keys.
    pub async fn end(&self, id: i64) -> Result<(), Failure> {
        sqlx::query!("DELETE FROM sign_ins WHERE id = $1", id)
            .execute(&self.store.database)
            .await?;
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
        database: &mut PgConnection,
        cookie: Option<&str>,
    ) -> Result<i64, Failure> {
        sqlx::query!(
            "DELETE FROM sign_ins WHERE confirmed_at <= now() - interval '90 days'
               OR id IN (SELECT id FROM oauth_grants WHERE NOT code_used AND code_ends <= now())"
        )
        .execute(&mut *database)
        .await?;
        let new = PersonId::new();
        let person = sqlx::query_scalar!(
            r#"INSERT INTO people (id, subject, email) VALUES ($1, $2, $3)
               ON CONFLICT (subject) DO UPDATE SET email = excluded.email
               RETURNING id AS "id: PersonId""#,
            new.key(),
            self.subject,
            self.email,
        )
        .fetch_one(&mut *database)
        .await?;
        let id = sqlx::query_scalar!(
            "INSERT INTO sign_ins (person, upstream, confirmed_at, cookie) VALUES ($1, $2, now(), $3) RETURNING id",
            person.key(),
            self.upstream,
            cookie,
        )
        .fetch_one(&mut *database)
        .await?;
        Ok(id)
    }
}

#[cfg(test)]
mod tests;
