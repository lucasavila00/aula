//! The narration URLs: the table `narration_urls`. An admin makes a secret URL that works for some days, and can expire
//! it before. `docs/adr/65-two-access-levels.md` says why only an admin can.
//!
//! The database has only the hash of the secret, so nobody can read a URL again. No row is deleted, and no expired URL
//! works again.

use aula_cloud_contract::{DoneBy, NarrationUrl, PageAfter};
use aula_cloud_store::activity::{Action, Actor, OnNarrationUrl, record_in};
use aula_cloud_store::projects::done_by;
use aula_cloud_store::{iso, random};
use chrono::{DateTime, TimeDelta, Utc};

use crate::answer::Failure;
use crate::levels::Allowed;
use crate::paging::{Asked, asked, page_after};
use crate::records::clean_name;
use crate::server::Server;
use crate::session::id_of;

/// How many days a URL can work.
pub const DAYS: [i64; 3] = [1, 7, 30];

/// The most URLs of a page of the list.
const ROWS_OF_PAGE: usize = 10;

/// A new URL. Only this has its secret.
pub struct Made {
    pub id: i64,
    pub name: String,
    pub url: String,
    pub expires_at: DateTime<Utc>,
}

impl Server {
    /// Makes a URL of the organization that works for `days`, for the agent of an admin, or says why not.
    pub async fn make_narration_url(
        &self,
        by: &Allowed,
        name: &str,
        days: i64,
    ) -> Result<Result<Made, String>, Failure> {
        let name = clean_name(name);
        if name.is_empty() {
            return Ok(Err("a narration URL needs a name".to_owned()));
        }
        if !DAYS.contains(&days) {
            return Ok(Err(format!("a narration URL works for 1, 7 or 30 days, not for {days}")));
        }
        let secret = random()?;
        let made_at = Utc::now();
        let expires_at = made_at + TimeDelta::days(days);
        let mut change = self.store.database.begin().await?;
        let id = sqlx::query_scalar!(
            "INSERT INTO narration_urls (org, secret_hash, name, made_by, made_at, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
            by.org.id.key(),
            id_of(&secret),
            name,
            by.person.key(),
            made_at,
            expires_at,
        )
        .fetch_one(&mut *change)
        .await?;
        let action =
            Action::NarrationUrlMade(OnNarrationUrl { narration_url: id, name: name.clone() });
        record_in(&mut change, &by.org.id, Actor::agent(&by.person), &action).await?;
        change.commit().await?;
        let url = format!("{}/{}/speech/{secret}", self.settings.app_url.url, by.org.address);
        Ok(Ok(Made { id, name, url, expires_at }))
    }

    /// The page at `cursor` of the URLs of the organization with `words`, newest first, or why there is none.
    pub async fn narration_urls(
        &self,
        by: &Allowed,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<PageAfter<NarrationUrl>, String>, Failure> {
        let after = match asked::<i64>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(id)) => Some(id),
            // The URL that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(id)) => {
                sqlx::query_scalar!(
                "SELECT urls.id FROM narration_urls urls JOIN people makers ON makers.id = made_by
                     WHERE org = $3 AND urls.id > $1 AND has_words($4, name, makers.email)
                     ORDER BY urls.id LIMIT 1 OFFSET $2",
                id,
                i64::try_from(ROWS_OF_PAGE)?,
                by.org.id.key(),
                words,
            )
                .fetch_optional(&self.store.database)
                .await?
            }
            Err(why) => return Ok(Err(why)),
        };
        let rows = sqlx::query!(
            r#"SELECT urls.id, name, makers.email AS made_by, made_at, expires_at, expired_at,
                 (SELECT email FROM people WHERE people.id = expired_by) AS expired_by,
                 expired_at IS NULL AND expires_at > now() AS "works!", sentences, characters, used_at
               FROM narration_urls urls JOIN people makers ON makers.id = made_by
               WHERE org = $3 AND ($1::BIGINT IS NULL OR urls.id < $1) AND has_words($4, name, makers.email)
               ORDER BY urls.id DESC LIMIT $2"#,
            after,
            i64::try_from(ROWS_OF_PAGE + 1)?,
            by.org.id.key(),
            words,
        )
        .fetch_all(&self.store.database)
        .await?;
        let page = page_after(rows, ROWS_OF_PAGE, after.as_ref(), |row| row.id);
        let items = page.items.into_iter().map(|row| NarrationUrl {
            id: row.id,
            name: row.name,
            made: DoneBy { person: row.made_by, time: iso(row.made_at) },
            expires_at: iso(row.expires_at),
            expired: done_by(row.expired_by, row.expired_at),
            works: row.works,
            sentences: row.sentences,
            characters: row.characters,
            used_at: row.used_at.map(iso),
        });
        Ok(Ok(PageAfter {
            items: items.collect(),
            previous_cursor: page.previous_cursor,
            next_cursor: page.next_cursor,
        }))
    }

    /// Expires the URL `id` now, for the agent of an admin, and gives its name, or says why not.
    pub async fn expire_narration_url(
        &self,
        by: &Allowed,
        id: i64,
    ) -> Result<Result<String, String>, Failure> {
        let mut change = self.store.database.begin().await?;
        let name = sqlx::query_scalar!(
            "UPDATE narration_urls SET expired_by = $2, expired_at = now()
             WHERE id = $1 AND org = $3 AND expired_at IS NULL AND expires_at > now() RETURNING name",
            id,
            by.person.key(),
            by.org.id.key(),
        )
        .fetch_optional(&mut *change)
        .await?;
        let Some(name) = name else {
            let known = sqlx::query_scalar!(
                "SELECT id FROM narration_urls WHERE id = $1 AND org = $2",
                id,
                by.org.id.key(),
            )
            .fetch_optional(&mut *change)
            .await?;
            return Ok(Err(match known {
                Some(_) => format!("the narration URL {id} is expired already"),
                None => {
                    format!("there is no narration URL {id}: give an id that narration_urls gives")
                }
            }));
        };
        let action =
            Action::NarrationUrlExpired(OnNarrationUrl { narration_url: id, name: name.clone() });
        record_in(&mut change, &by.org.id, Actor::agent(&by.person), &action).await?;
        change.commit().await?;
        Ok(Ok(name))
    }
}
