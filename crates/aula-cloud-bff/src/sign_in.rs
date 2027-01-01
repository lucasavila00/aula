//! The sign-ins: one row of `sign_ins` for each browser and each MCP client that is signed in. The row has
//! the identity of the person at the issuer, and the refresh token. Each other thing that gives access is a key of one row.
//!
//! The server believes a yes of the issuer for one hour. `Server::renew` is the only function that says if a
//! key gives access, and that asks the issuer again.

use aula_cloud_contract::Refusal;
use std::sync::Arc;

use aula_cloud_store::people::PersonId;
use aula_contract::NarrationLanguage;
use sqlx::types::Json;
use sqlx::{PgConnection, PgExecutor};

use crate::answer::Failure;
use crate::issuer::{Answer, Issuer, Pending, Refreshed, Refused};
use crate::sealed::{self, Use};
use crate::server::Server;

/// How long the server believes a yes of the issuer: the longest that a person whom the issuer cut off can
/// still use the app.
const YES_SECONDS: i64 = 3600;

/// The signed-in person of a request.
#[derive(Clone)]
pub struct Person {
    /// The id of the sign-in.
    pub sign_in: i64,
    pub id: PersonId,
    /// In lower case.
    pub email: String,
    /// The language of the web app and of the controls of the player.
    pub language: NarrationLanguage,
    /// Whether the person turned on code mode.
    pub code_mode: bool,
}

/// What a key of a sign-in gives.
pub enum Renewed {
    Signed(Person),
    Ended,
    /// The issuer is down: `Server::issuer_is_down` is for the person.
    Unavailable,
}

impl Renewed {
    /// The person who signed in, if the server could read one.
    pub const fn person(&self) -> Option<&Person> {
        match self {
            Self::Signed(person) => Some(person),
            Self::Ended | Self::Unavailable => None,
        }
    }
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
    /// The issuer said no yes and no no some seconds ago. `true`: it was down. Another cause is in the config of the
    /// install.
    unknown: Option<bool>,
}

impl Server {
    /// The person of a sign-in, when the issuer said yes less than one hour ago. If not, it asks the issuer
    /// first.
    pub async fn renew(self: &Arc<Self>, sign_in: i64) -> Result<Renewed, Failure> {
        match self.sign_in(&self.store.database, sign_in).await? {
            None => Ok(Renewed::Ended),
            Some(row) if row.age < YES_SECONDS => Ok(Renewed::Signed(row.person)),
            Some(_) => {
                // A request that goes away does not stop this: the issuer can have changed its refresh token.
                let server = self.clone();
                tokio::spawn(async move { server.ask(sign_in).await }).await?
            }
        }
    }

    /// Asks the issuer. The requests of a sign-in that come at the same time, also to other copies of this server, wait
    /// for the first one at its row, and have its answer.
    async fn ask(&self, id: i64) -> Result<Renewed, Failure> {
        let mut change = self.store.database.begin().await?;
        sqlx::query!("SELECT id FROM sign_ins WHERE id = $1 FOR UPDATE", id)
            .fetch_optional(&mut *change)
            .await?;
        let Some(row) = self.sign_in(&mut *change, id).await? else { return Ok(Renewed::Ended) };
        if row.age < YES_SECONDS {
            return Ok(Renewed::Signed(row.person));
        }
        if let Some(down) = row.unknown {
            return self.unknown(down);
        }
        let (issuer, secret) = (&self.config.oidc_issuer_url, &self.config.token_signing_secret);
        let upstream = sealed::open(secret, Use::Refresh, &row.subject, &row.upstream);
        let Some(upstream) = upstream.and_then(|token| String::from_utf8(token).ok()) else {
            // `TOKEN_SIGNING_SECRET` changed.
            end(&mut *change, id).await?;
            change.commit().await?;
            return Ok(Renewed::Ended);
        };
        let Refreshed { refresh, answer } = Issuer::refresh(self, &row.subject, &upstream).await;
        if let Some(refresh) = refresh {
            let upstream = sealed::seal(secret, Use::Refresh, &row.subject, refresh.as_bytes())?;
            sqlx::query!("UPDATE sign_ins SET upstream = $1 WHERE id = $2", upstream, id)
                .execute(&mut *change)
                .await?;
        }
        let (down, cause) = match answer {
            Answer::Yes(email) => {
                if let Some(email) = email {
                    let person = row.person.id.key();
                    sqlx::query!("UPDATE people SET email = $1 WHERE id = $2", email, person)
                        .execute(&mut *change)
                        .await?;
                }
                sqlx::query!("UPDATE sign_ins SET confirmed_at = now() WHERE id = $1", id)
                    .execute(&mut *change)
                    .await?;
                let row = self.sign_in(&mut *change, id).await?;
                change.commit().await?;
                return Ok(row.map_or(Renewed::Ended, |row| Renewed::Signed(row.person)));
            }
            Answer::No(cause) => {
                eprintln!("aula-cloud: {issuer} ended a sign-in: {cause}");
                end(&mut *change, id).await?;
                change.commit().await?;
                return Ok(Renewed::Ended);
            }
            Answer::Down(cause) => (true, cause),
            Answer::Failed(cause) => (false, cause),
        };
        eprintln!("aula-cloud error: a refresh at {issuer} failed: {cause}");
        // `now()` is the start of the transaction, before the question.
        sqlx::query!(
            "UPDATE sign_ins SET unknown_at = clock_timestamp(), unknown_down = $1 WHERE id = $2",
            down,
            id,
        )
        .execute(&mut *change)
        .await?;
        change.commit().await?;
        self.unknown(down)
    }

    /// The answer when the issuer said no yes and no no.
    fn unknown(&self, down: bool) -> Result<Renewed, Failure> {
        if down {
            Ok(Renewed::Unavailable)
        } else {
            Err(format!("{} refused a request of this app", self.config.oidc_issuer_url).into())
        }
    }

    /// The row of a sign-in at the issuer of the config. One that nobody used for 90 days ended.
    async fn sign_in(
        &self,
        database: impl PgExecutor<'_>,
        id: i64,
    ) -> Result<Option<Row>, Failure> {
        let row = sqlx::query!(
            r#"SELECT people.id AS "person: PersonId", subject, email, upstream, code_mode,
                 to_jsonb(language) AS "language!: Json<NarrationLanguage>",
                 EXTRACT(EPOCH FROM now() - confirmed_at)::BIGINT AS "age!",
                 CASE WHEN unknown_at > clock_timestamp() - interval '5 seconds' THEN unknown_down END AS unknown
               FROM sign_ins JOIN identities USING (issuer, subject) JOIN people ON people.id = identities.person
                 JOIN person_settings ON person_settings.person = people.id
               WHERE sign_ins.id = $1 AND issuer = $2 AND confirmed_at > now() - interval '90 days'"#,
            id,
            self.config.oidc_issuer_url,
        )
        .fetch_optional(database)
        .await?;
        Ok(row.map(|row| Row {
            person: Person {
                sign_in: id,
                id: row.person,
                email: row.email,
                language: row.language.0,
                code_mode: row.code_mode,
            },
            subject: row.subject,
            upstream: row.upstream,
            age: row.age,
            unknown: row.unknown,
        }))
    }

    /// The person of a code of the issuer, or why there is none. An issuer that gives no refresh token cannot
    /// be asked again, so it makes no sign-in.
    pub async fn start(
        &self,
        code: String,
        pending: Pending,
    ) -> Result<Result<Started, Refused>, Failure> {
        let config = &self.config;
        let tokens = match Issuer::discover(self).await?.tokens(code, pending).await? {
            Ok(tokens) => tokens,
            Err(refused) => return Ok(Err(refused)),
        };
        let Some(upstream) = tokens.refresh else {
            return Ok(Err(Refused(format!(
                "{} gave no refresh token: turn on the refresh tokens of the client {}",
                config.oidc_issuer_url, config.oidc_client_id
            ))));
        };
        let person = tokens.person;
        let Some(email) = person.email else {
            return Ok(Err(Refused(format!(
                "{} gave no email for this person: give the person an email, and put the claim email in the ID token of the client {}",
                config.oidc_issuer_url, config.oidc_client_id
            ))));
        };
        let secret = &config.token_signing_secret;
        Ok(Ok(Started {
            upstream: sealed::seal(secret, Use::Refresh, &person.subject, upstream.as_bytes())?,
            subject: person.subject,
            email,
        }))
    }

    /// Ends a sign-in and all its keys.
    pub async fn end(&self, id: i64) -> Result<(), Failure> {
        end(&self.store.database, id).await
    }

    /// Why nothing works for a person whom the server cannot ask the issuer about.
    pub fn issuer_is_down(&self) -> Refusal {
        Refusal::SignInIsDown { issuer: self.config.oidc_issuer_url.clone() }
    }
}

async fn end(database: impl PgExecutor<'_>, id: i64) -> Result<(), Failure> {
    sqlx::query!("DELETE FROM sign_ins WHERE id = $1", id).execute(database).await?;
    Ok(())
}

impl Started {
    /// Writes the row, and those of the person: the id of the sign-in. `cookie` is the SHA-256 of the cookie of a browser. This deletes the sign-ins
    /// that nobody uses. `language` is that of the browser: the first sign-in of the person keeps it in their settings.
    pub async fn write(
        &self,
        server: &Server,
        database: &mut PgConnection,
        cookie: Option<&str>,
        language: NarrationLanguage,
    ) -> Result<i64, Failure> {
        sqlx::query!(
            "DELETE FROM sign_ins WHERE confirmed_at <= now() - interval '90 days'
               OR id IN (SELECT id FROM oauth_grants WHERE NOT code_used AND code_ends <= now())"
        )
        .execute(&mut *database)
        .await?;
        let (issuer, new) = (&server.config.oidc_issuer_url, PersonId::new());
        // The identity comes first: another first sign-in at the same time waits for its row, and makes no account.
        sqlx::query!(
            "INSERT INTO identities (issuer, subject, person) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            issuer,
            self.subject,
            new.key(),
        )
        .execute(&mut *database)
        .await?;
        let person = sqlx::query_scalar!(
            r#"INSERT INTO people (id, email, signed_in_at)
                 SELECT person, $3, now() FROM identities WHERE issuer = $1 AND subject = $2
               ON CONFLICT (id) DO UPDATE SET email = excluded.email, signed_in_at = excluded.signed_in_at
               RETURNING id AS "id: PersonId""#,
            issuer,
            self.subject,
            self.email,
        )
        .fetch_one(&mut *database)
        .await?;
        sqlx::query!(
            "INSERT INTO person_settings (person, language) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            person.key(),
            language.tag(),
        )
        .execute(&mut *database)
        .await?;
        server.join_at_sign_in(database, &person).await?;
        let id = sqlx::query_scalar!(
            "INSERT INTO sign_ins (issuer, subject, upstream, confirmed_at, cookie)
             VALUES ($1, $2, $3, now(), $4) RETURNING id",
            issuer,
            self.subject,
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
