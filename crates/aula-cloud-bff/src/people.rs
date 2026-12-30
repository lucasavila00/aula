//! The members of an organization: the table `members`, and the page that lists them. `orgs.rs` writes a row when a person
//! joins.

use aula_cloud_contract::{Page, PersonRow};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::done_by;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use sqlx::Result;

use crate::answer::Failure;
use crate::levels::{Allowed, Level, column};
use crate::paging::{cursor_of, page};
use crate::server::Server;

/// The most rows that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;

impl Server {
    /// The page at `cursor` of the persons in the organization of `by` whose email has `words`, in the order of their
    /// emails, or why there is none.
    pub async fn people(
        &self,
        by: &Allowed,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<Page<PersonRow>, String>, Failure> {
        let rows = sqlx::query!(
            r#"SELECT id, email, level, level_at, has_words($2, email) AS "found!",
                 (SELECT admins.email FROM people admins WHERE admins.id = level_by) AS level_by
               FROM members JOIN people ON people.id = person WHERE org = $1 ORDER BY email, id"#,
            by.org.id.key(),
            words,
        )
        .fetch_all(&self.store.database)
        .await?;
        let level_of = |email: &str, kept: &str| self.level_of(&by.org.id, email, kept);
        let levels = rows.iter().map(|row| level_of(&row.email, &row.level));
        let admins = levels.filter(|level| *level == Level::Admin).count();
        let found: Vec<_> = rows.into_iter().filter(|row| row.found).collect();
        Ok(page(cursor, ROWS_OF_PAGE, found.len(), |range| {
            let rows = found.into_iter().skip(range.start).take(range.len()).map(|row| {
                let forced = self.is_forced_admin(&by.org.id, &row.email);
                let level = level_of(&row.email, &row.level);
                PersonRow {
                    id: row.id,
                    level,
                    email: row.email,
                    forced,
                    last_admin: level == Level::Admin && admins == 1,
                    level_set: done_by(row.level_by, row.level_at).filter(|_| !forced),
                }
            });
            rows.collect()
        }))
    }

    /// Gives the person `id` a level: the cursor of the page of `people` with `words` that has the person, or none for the
    /// first page. The forced
    /// admin keeps theirs, and so does the last admin.
    pub async fn set_level(
        &self,
        by: &Allowed,
        id: &str,
        level: Level,
        words: &[String],
    ) -> Result<Option<String>, Reply> {
        let mut change = self.store.database.begin().await.map_err(Failure::from)?;
        // One change of a level at a time: two admins cannot take the level of each other.
        sqlx::query!("SELECT id FROM orgs WHERE id = $1 FOR NO KEY UPDATE", by.org.id.key())
            .fetch_one(&mut *change)
            .await
            .map_err(Failure::from)?;
        let rows = sqlx::query!(
            r#"SELECT id, email, level, has_words($2, email) AS "found!"
               FROM members JOIN people ON people.id = person WHERE org = $1 ORDER BY email, id"#,
            by.org.id.key(),
            words,
        )
        .fetch_all(&mut *change)
        .await
        .map_err(Failure::from)?;
        let person = rows.iter().find(|row| row.id == id);
        let person =
            person.ok_or_else(|| failure(StatusCode::NOT_FOUND, "there is no such person"))?;
        if self.is_forced_admin(&by.org.id, &person.email) {
            let why = "The server sets the level of this person (orgAdminEmail).";
            return Err(failure(StatusCode::FORBIDDEN, why));
        }
        let others = rows.iter().filter(|row| row.id != id);
        let mut others = others.map(|row| self.level_of(&by.org.id, &row.email, &row.level));
        if level == Level::Write && !others.any(|level| level == Level::Admin) {
            let why = "An organization has one admin or more. Make another person an admin first.";
            return Err(failure(StatusCode::FORBIDDEN, why));
        }
        let level = column(level);
        sqlx::query!(
            "UPDATE members SET level = $1, level_by = $3, level_at = now()
             WHERE org = $4 AND person = $2 AND level <> $1",
            level,
            id,
            by.person.key(),
            by.org.id.key(),
        )
        .execute(&mut *change)
        .await
        .map_err(Failure::from)?;
        change.commit().await.map_err(Failure::from)?;
        let index = rows.iter().filter(|row| row.found).position(|row| row.id == id);
        Ok(index.filter(|index| *index >= ROWS_OF_PAGE).map(|index| cursor_of(index, ROWS_OF_PAGE)))
    }

    /// Turns the code mode of a person on or off.
    pub async fn set_code_mode(&self, person: &PersonId, on: bool) -> Result<()> {
        sqlx::query!("UPDATE people SET code_mode = $1 WHERE id = $2", on, person.key())
            .execute(&self.store.database)
            .await?;
        Ok(())
    }
}
