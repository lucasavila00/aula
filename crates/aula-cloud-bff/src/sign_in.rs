//! Authentication: who has a sign-in with a provider (`docs/adr/77-a-space-names-its-provider.md`). It knows no space and no
//! level: `levels.rs` asks it first, and then what the person is in the space.
//!
//! `sign_ins` has one row for each browser and each MCP client that is signed in. The row has the identity of the person at
//! the issuer, the client of the app there, and the refresh token. Each other thing that gives access is a key of one row.
//!
//! The server believes a yes of the issuer for one hour. `Authentication::renew` is the only function that says if a
//! key gives access, and that asks the issuer again.

use std::sync::Arc;

use aula_cloud_store::people::PersonId;
use reqwest::Client;
use sqlx::{PgConnection, PgExecutor, PgPool};

use crate::answer::Failure;
use crate::issuer::{Answer, Discoveries, Issuer, Pending, Refreshed, Refused, SignInUrl};
use crate::sealed::{self, Use};

/// How long the server believes a yes of the issuer: the longest that a person whom the issuer cut off can
/// still use the app.
const YES_SECONDS: i64 = 3600;

/// How a person signs in. Two are the same when the issuer and the client are the same.
pub struct Provider {
    /// The URL of the OIDC issuer.
    pub issuer: String,
    /// The client of the app at the issuer.
    pub client: String,
    /// The secret of that client. Only the requests to the issuer use it.
    pub secret: String,
}

impl Provider {
    /// What a person reads when the issuer is down.
    pub fn try_again(&self) -> String {
        format!("{} is down: try again", self.issuer)
    }
}

/// The sign-ins of an install.
pub struct Authentication {
    pub database: PgPool,
    /// The network.
    pub http: Client,
    /// The origin of the app.
    pub app: String,
    /// `TOKEN_SIGNING_SECRET`.
    pub secret: String,
    /// What the issuers say of themselves.
    pub discoveries: Discoveries,
}

/// The signed-in person of a request.
#[derive(Clone)]
pub struct Person {
    /// The id of the sign-in.
    pub sign_in: i64,
    pub id: PersonId,
    /// In lower case.
    pub email: String,
    /// Whether the person turned on code mode.
    pub code_mode: bool,
    /// Whether the person turned on **Show archived projects**. It counts only for an admin: `Member::in_web_app`.
    pub show_archived: bool,
}

/// What a key of a sign-in gives.
pub enum Renewed {
    Signed(Person),
    Ended,
    /// The issuer is down: `Provider::try_again` is the text for the person.
    Unavailable,
}

/// A person who signed in at an issuer, before the row.
pub struct Started {
    pub issuer: String,
    client: String,
    pub subject: String,
    /// In lower case.
    email: String,
    upstream: Vec<u8>,
}

/// A row of `sign_ins`, with its person.
struct Row {
    person: Person,
    issuer: String,
    client: String,
    subject: String,
    upstream: Vec<u8>,
    /// The seconds since the last yes.
    age: i64,
    /// The issuer said no yes and no no some seconds ago. `true`: it was down. Another cause is in the settings of the
    /// install.
    unknown: Option<bool>,
}

impl Authentication {
    /// The person of a sign-in with `provider`, when the issuer said yes less than one hour ago. If not, it asks the issuer
    /// first. A sign-in with another provider is `Ended`.
    pub async fn renew(
        self: &Arc<Self>,
        provider: &Arc<Provider>,
        sign_in: i64,
    ) -> Result<Renewed, Failure> {
        match self.sign_in(&self.database, sign_in).await? {
            None => Ok(Renewed::Ended),
            Some(row) if row.issuer != provider.issuer || row.client != provider.client => {
                Ok(Renewed::Ended)
            }
            Some(row) if row.age < YES_SECONDS => Ok(Renewed::Signed(row.person)),
            Some(_) => {
                // A request that goes away does not stop this: the issuer can have changed its refresh token.
                let (own, provider) = (self.clone(), provider.clone());
                tokio::spawn(async move { own.ask(&provider, sign_in).await }).await?
            }
        }
    }

    /// Asks the issuer. The requests of a sign-in that come at the same time, also to other copies of this server, wait
    /// for the first one at its row, and have its answer.
    async fn ask(&self, provider: &Provider, id: i64) -> Result<Renewed, Failure> {
        let mut change = self.database.begin().await?;
        sqlx::query!("SELECT id FROM sign_ins WHERE id = $1 FOR UPDATE", id)
            .fetch_optional(&mut *change)
            .await?;
        let Some(row) = self.sign_in(&mut *change, id).await? else { return Ok(Renewed::Ended) };
        if row.age < YES_SECONDS {
            return Ok(Renewed::Signed(row.person));
        }
        if let Some(down) = row.unknown {
            return unknown(provider, down);
        }
        let (issuer, secret) = (&provider.issuer, &self.secret);
        let identity = identity(issuer, &row.subject);
        let upstream = sealed::open(secret, Use::Refresh, &identity, &row.upstream);
        let Some(upstream) = upstream.and_then(|token| String::from_utf8(token).ok()) else {
            // `TOKEN_SIGNING_SECRET` changed.
            end(&mut *change, id).await?;
            change.commit().await?;
            return Ok(Renewed::Ended);
        };
        let Refreshed { refresh, answer } =
            Issuer::refresh(self, provider, &row.subject, &upstream).await;
        if let Some(refresh) = refresh {
            let upstream = sealed::seal(secret, Use::Refresh, &identity, refresh.as_bytes())?;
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
        unknown(provider, down)
    }

    /// The row of a sign-in. One that nobody used for 90 days ended.
    async fn sign_in(
        &self,
        database: impl PgExecutor<'_>,
        id: i64,
    ) -> Result<Option<Row>, Failure> {
        let row = sqlx::query!(
            r#"SELECT person AS "person: PersonId", issuer, client, subject, email, code_mode, show_archived, upstream,
                 EXTRACT(EPOCH FROM now() - confirmed_at)::BIGINT AS "age!",
                 CASE WHEN unknown_at > clock_timestamp() - interval '5 seconds' THEN unknown_down END AS unknown
               FROM sign_ins JOIN identities USING (issuer, subject) JOIN people ON people.id = person
               WHERE sign_ins.id = $1 AND confirmed_at > now() - interval '90 days'"#,
            id,
        )
        .fetch_optional(database)
        .await?;
        Ok(row.map(|row| Row {
            person: Person {
                sign_in: id,
                id: row.person,
                email: row.email,
                code_mode: row.code_mode,
                show_archived: row.show_archived,
            },
            issuer: row.issuer,
            client: row.client,
            subject: row.subject,
            upstream: row.upstream,
            age: row.age,
            unknown: row.unknown,
        }))
    }

    /// Where a person signs in with `provider`.
    pub async fn start(&self, provider: &Provider) -> Result<SignInUrl, Failure> {
        Ok(Issuer::discover(self, provider).await?.sign_in())
    }

    /// The person of a code of `provider`, or why there is none. An issuer that gives no refresh token cannot
    /// be asked again, so it makes no sign-in.
    pub async fn finish(
        &self,
        provider: &Provider,
        code: String,
        pending: Pending,
    ) -> Result<Result<Started, Refused>, Failure> {
        let tokens = match Issuer::discover(self, provider).await?.tokens(code, pending).await? {
            Ok(tokens) => tokens,
            Err(refused) => return Ok(Err(refused)),
        };
        let Some(upstream) = tokens.refresh else {
            return Ok(Err(Refused(format!(
                "{} gave no refresh token: turn on the refresh tokens of the client {}",
                provider.issuer, provider.client
            ))));
        };
        let person = tokens.person;
        let Some(email) = person.email else {
            return Ok(Err(Refused(format!(
                "{} gave no email for this person: give the person an email, and put the claim email in the ID token of the client {}",
                provider.issuer, provider.client
            ))));
        };
        let identity = identity(&provider.issuer, &person.subject);
        Ok(Ok(Started {
            upstream: sealed::seal(&self.secret, Use::Refresh, &identity, upstream.as_bytes())?,
            issuer: provider.issuer.clone(),
            client: provider.client.clone(),
            subject: person.subject,
            email,
        }))
    }

    /// Ends a sign-in and all its keys.
    pub async fn end(&self, id: i64) -> Result<(), Failure> {
        end(&self.database, id).await
    }
}

/// The answer when the issuer said no yes and no no.
fn unknown(provider: &Provider, down: bool) -> Result<Renewed, Failure> {
    if down {
        Ok(Renewed::Unavailable)
    } else {
        Err(format!("{} refused a request of this app", provider.issuer).into())
    }
}

/// The text that binds a refresh token to its identity. A URL has no space.
fn identity(issuer: &str, subject: &str) -> String {
    format!("{issuer} {subject}")
}

async fn end(database: impl PgExecutor<'_>, id: i64) -> Result<(), Failure> {
    sqlx::query!("DELETE FROM sign_ins WHERE id = $1", id).execute(database).await?;
    Ok(())
}

impl Started {
    /// Writes the row, and those of the identity and of the account: the id of the sign-in. `cookie` is the SHA-256 of the cookie of a browser. This deletes the sign-ins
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
        // The identity comes first: another first sign-in at the same time waits for its row, and makes no account.
        let new = PersonId::new();
        sqlx::query!(
            "INSERT INTO identities (issuer, subject, person) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            self.issuer,
            self.subject,
            new.key(),
        )
        .execute(&mut *database)
        .await?;
        sqlx::query!(
            "INSERT INTO people (id, email) SELECT person, $3 FROM identities WHERE issuer = $1 AND subject = $2
             ON CONFLICT (id) DO UPDATE SET email = excluded.email",
            self.issuer,
            self.subject,
            self.email,
        )
        .execute(&mut *database)
        .await?;
        let id = sqlx::query_scalar!(
            "INSERT INTO sign_ins (issuer, subject, client, upstream, confirmed_at, cookie)
             VALUES ($1, $2, $3, $4, now(), $5) RETURNING id",
            self.issuer,
            self.subject,
            self.client,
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
