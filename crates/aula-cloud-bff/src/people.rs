//! The members of an organization: the table `members`, and the page that lists them. `orgs.rs` writes a row when a person
//! joins.

use aula_cloud_contract::{Page, PersonRow, Role};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::done_by;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use sqlx::Result;

use crate::answer::Failure;
use crate::paging::{cursor_of, page};
use crate::roles::{Allowed, RoleColumn, column};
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
            r#"SELECT id, email, role AS "role: RoleColumn", role_at,
                 (SELECT setters.email FROM people setters WHERE setters.id = role_by) AS role_by
               FROM members JOIN people ON people.id = person
               WHERE org = $1 AND has_words($2, email) ORDER BY email, id"#,
            by.org.id.key(),
            words,
        )
        .fetch_all(&self.store.database)
        .await?;
        Ok(page(cursor, ROWS_OF_PAGE, rows.len(), |range| {
            let rows = rows.into_iter().skip(range.start).take(range.len()).map(|row| PersonRow {
                id: row.id,
                email: row.email,
                role: row.role.0,
                role_set: done_by(row.role_by, row.role_at),
            });
            rows.collect()
        }))
    }

    /// Gives the person `id` a role: the cursor of the page of `people` with `words` that has the person, or none for the
    /// first page. Only a transfer gives the role of the owner, or takes it.
    pub async fn set_role(
        &self,
        by: &Allowed,
        id: &str,
        role: Role,
        words: &[String],
    ) -> Result<Option<String>, Reply> {
        let refused = || {
            let why = "Only a transfer of the organization changes its owner.";
            failure(StatusCode::FORBIDDEN, why)
        };
        if role == Role::Owner {
            return Err(refused());
        }
        let rows = sqlx::query!(
            r#"SELECT id, role AS "role: RoleColumn", has_words($2, email) AS "found!"
               FROM members JOIN people ON people.id = person WHERE org = $1 ORDER BY email, id"#,
            by.org.id.key(),
            words,
        )
        .fetch_all(&self.store.database)
        .await
        .map_err(Failure::from)?;
        let person = rows.iter().find(|row| row.id == id);
        let person =
            person.ok_or_else(|| failure(StatusCode::NOT_FOUND, "there is no such person"))?;
        if person.role.0 == Role::Owner {
            return Err(refused());
        }
        // The person can become the owner after the read.
        sqlx::query!(
            "UPDATE members SET role = $1, role_by = $3, role_at = now()
             WHERE org = $4 AND person = $2 AND role NOT IN ($1, 'owner')",
            column(role),
            id,
            by.person.id.key(),
            by.org.id.key(),
        )
        .execute(&self.store.database)
        .await
        .map_err(Failure::from)?;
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
