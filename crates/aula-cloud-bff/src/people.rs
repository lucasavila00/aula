//! The persons who signed in: the table `people`, and the page that lists them. `sign_in.rs` writes a row at
//! each sign-in.

use aula_cloud_contract::{Page, PersonRow};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::done_by;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use sqlx::Result;

use crate::answer::Failure;
use crate::levels::{Allowed, Level, column, level_of};
use crate::paging::{cursor_of, page};
use crate::server::Server;

/// The most rows that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;

impl Server {
    /// The page at `cursor` of the persons, in the order of their emails, or why there is none.
    pub async fn people(
        &self,
        cursor: Option<&str>,
    ) -> Result<Result<Page<PersonRow>, String>, Failure> {
        let rows = sqlx::query!(
            r#"SELECT id, email, level, level_at,
                 (SELECT admins.email FROM people admins WHERE admins.id = people.level_by) AS level_by
               FROM people ORDER BY email, id"#
        )
        .fetch_all(&self.store.database)
        .await?;
        Ok(page(cursor, ROWS_OF_PAGE, rows.len(), |range| {
            let rows = rows.into_iter().skip(range.start).take(range.len()).map(|row| {
                let forced = row.email == self.settings.forced_admin;
                PersonRow {
                    id: row.id,
                    level: level_of(&self.settings, &row.email, &row.level),
                    email: row.email,
                    forced,
                    level_set: done_by(row.level_by, row.level_at).filter(|_| !forced),
                }
            });
            rows.collect()
        }))
    }

    /// Gives the person `id` a level: the cursor of the page of `people` that has the person. The forced admin
    /// keeps theirs.
    pub async fn set_level(&self, by: &Allowed, id: &str, level: Level) -> Result<String, Reply> {
        let rows = sqlx::query!("SELECT id, email FROM people ORDER BY email, id")
            .fetch_all(&self.store.database)
            .await
            .map_err(Failure::from)?;
        let index = rows.iter().position(|row| row.id == id);
        let index =
            index.ok_or_else(|| failure(StatusCode::NOT_FOUND, "there is no such person"))?;
        if rows[index].email == self.settings.forced_admin {
            let why = "The server sets the level of this person (FORCED_ADMIN_EMAIL).";
            return Err(failure(StatusCode::FORBIDDEN, why));
        }
        let level = column(level);
        sqlx::query!(
            "UPDATE people SET level = $1, level_by = $3, level_at = now()
             WHERE id = $2 AND level <> $1",
            level,
            id,
            by.person.key(),
        )
        .execute(&self.store.database)
        .await
        .map_err(Failure::from)?;
        Ok(cursor_of(index, ROWS_OF_PAGE))
    }

    /// The email of a person.
    pub async fn email_of(&self, person: &PersonId) -> Result<String> {
        sqlx::query_scalar!("SELECT email FROM people WHERE id = $1", person.key())
            .fetch_one(&self.store.database)
            .await
    }

    /// Shows the archived projects to an admin in the web app, or hides them.
    pub async fn set_show_archived(&self, by: &Allowed, on: bool) -> Result<()> {
        sqlx::query!("UPDATE people SET show_archived = $1 WHERE id = $2", on, by.person.key())
            .execute(&self.store.database)
            .await?;
        Ok(())
    }

    /// Turns the code mode of a person on or off.
    pub async fn set_code_mode(&self, person: &PersonId, on: bool) -> Result<()> {
        sqlx::query!("UPDATE people SET code_mode = $1 WHERE id = $2", on, person.key())
            .execute(&self.store.database)
            .await?;
        Ok(())
    }
}
