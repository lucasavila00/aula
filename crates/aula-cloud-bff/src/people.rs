//! The members of an organization: the table `members`, and the page that lists them. `orgs.rs` writes a row when a person
//! joins.

use aula_cloud_contract::{Page, PersonRow};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::done_by;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use sqlx::Result;

use crate::answer::Failure;
use crate::levels::{Allowed, Level, Member, column};
use crate::paging::{cursor_of, page};
use crate::server::Server;

/// The most rows that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;

impl Server {
    /// The page at `cursor` of the persons in the organization of `member`, in the order of their emails, or why there is none.
    pub async fn people(
        &self,
        member: &Member,
        cursor: Option<&str>,
    ) -> Result<Result<Page<PersonRow>, String>, Failure> {
        let rows = sqlx::query!(
            r#"SELECT id, email, level, level_at,
                 (SELECT admins.email FROM people admins WHERE admins.id = level_by) AS level_by
               FROM members JOIN people ON people.id = person WHERE org = $1 ORDER BY email, id"#,
            member.org.id.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        let is_admin = |email: &str, level: &str| {
            self.is_forced_admin(&member.org.id, email) || level == column(Level::Admin)
        };
        let admins = rows.iter().filter(|row| is_admin(&row.email, &row.level)).count();
        Ok(page(cursor, ROWS_OF_PAGE, rows.len(), |range| {
            let rows = rows.into_iter().skip(range.start).take(range.len()).map(|row| {
                let forced = self.is_forced_admin(&member.org.id, &row.email);
                let is_admin = is_admin(&row.email, &row.level);
                PersonRow {
                    id: row.id,
                    level: if is_admin { Level::Admin } else { Level::Write },
                    email: row.email,
                    forced,
                    last_admin: is_admin && admins == 1,
                    level_set: done_by(row.level_by, row.level_at).filter(|_| !forced),
                }
            });
            rows.collect()
        }))
    }

    /// Gives the person `id` a level: the cursor of the page of `people` that has the person. The forced admin
    /// keeps theirs, and so does the last admin.
    pub async fn set_level(&self, by: &Allowed, id: &str, level: Level) -> Result<String, Reply> {
        let mut change = self.store.database.begin().await.map_err(Failure::from)?;
        // One change of a level at a time: two admins cannot take the level of each other.
        sqlx::query!("SELECT id FROM orgs WHERE id = $1 FOR NO KEY UPDATE", by.org.id.key())
            .fetch_one(&mut *change)
            .await
            .map_err(Failure::from)?;
        let rows = sqlx::query!(
            "SELECT id, email, level FROM members JOIN people ON people.id = person WHERE org = $1 ORDER BY email, id",
            by.org.id.key(),
        )
        .fetch_all(&mut *change)
        .await
        .map_err(Failure::from)?;
        let index = rows.iter().position(|row| row.id == id);
        let index =
            index.ok_or_else(|| failure(StatusCode::NOT_FOUND, "there is no such person"))?;
        if self.is_forced_admin(&by.org.id, &rows[index].email) {
            let why = "The server sets the level of this person (adminEmail).";
            return Err(failure(StatusCode::FORBIDDEN, why));
        }
        let is_admin = |email: &str, level: &str| {
            self.is_forced_admin(&by.org.id, email) || level == column(Level::Admin)
        };
        let mut others = rows.iter().filter(|row| row.id != id);
        if level == Level::Write && !others.any(|row| is_admin(&row.email, &row.level)) {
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
        Ok(cursor_of(index, ROWS_OF_PAGE))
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
