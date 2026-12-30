//! The admins of the installation, and what they did: `docs/adr/65-two-access-levels.md`. Each read and each write takes the
//! proof that the person is one.

use aula_cloud_contract::{ActivityRow, InstallationAdminRow, PageAfter, Platform};
use aula_cloud_store::installation_activity::{InstallationAction, record};
use aula_cloud_store::iso;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use sqlx::types::Json;

use crate::answer::Failure;
use crate::levels::InstallationAdmin;
use crate::paging::{Asked, asked, page_after};
use crate::server::Server;

/// The most rows of the activity that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;

impl Server {
    /// The admins of the installation, in the order of their emails.
    pub async fn installation_admins(
        &self,
        _: &InstallationAdmin,
    ) -> Result<Vec<InstallationAdminRow>, Failure> {
        let rows = sqlx::query!(
            "SELECT id, email FROM people WHERE installation_admin OR email = $1 ORDER BY email, id",
            self.config.seed_org.installation_admin_email,
        )
        .fetch_all(&self.store.database)
        .await?;
        let row = |id, email: String| InstallationAdminRow {
            forced: self.is_forced_installation_admin(&email),
            id,
            email,
        };
        Ok(rows.into_iter().map(|admin| row(admin.id, admin.email)).collect())
    }

    /// Makes the person with `email` an admin of the installation, or says why not.
    pub async fn add_installation_admin(
        &self,
        by: &InstallationAdmin,
        email: &str,
    ) -> Result<Result<(), String>, Failure> {
        let email = email.trim().to_lowercase();
        let mut change = self.store.database.begin().await?;
        let person = sqlx::query_scalar!("SELECT id FROM people WHERE email = $1", email)
            .fetch_optional(&mut *change)
            .await?;
        if person.is_none() {
            return Ok(Err("Nobody with this email signed in.".to_owned()));
        }
        let added = sqlx::query!(
            "UPDATE people SET installation_admin = TRUE WHERE email = $1 AND NOT installation_admin",
            email,
        )
        .execute(&mut *change)
        .await?;
        if self.is_forced_installation_admin(&email) || added.rows_affected() == 0 {
            return Ok(Err("This person is an admin already.".to_owned()));
        }
        let action = InstallationAction::AdminAdded { email };
        record(&mut change, &by.person.id, &action).await?;
        change.commit().await?;
        Ok(Ok(()))
    }

    /// Takes the right of the person `id`. The one that the config names keeps it.
    pub async fn remove_installation_admin(
        &self,
        by: &InstallationAdmin,
        id: &str,
    ) -> Result<(), Reply> {
        let mut change = self.store.database.begin().await.map_err(Failure::from)?;
        let email = sqlx::query_scalar!("SELECT email FROM people WHERE id = $1", id)
            .fetch_optional(&mut *change)
            .await
            .map_err(Failure::from)?;
        if email.is_some_and(|email| self.is_forced_installation_admin(&email)) {
            let why = "The config of the server names this admin (installationAdminEmail).";
            return Err(failure(StatusCode::FORBIDDEN, why));
        }
        let email = sqlx::query_scalar!(
            "UPDATE people SET installation_admin = FALSE WHERE id = $1 AND installation_admin RETURNING email",
            id,
        )
        .fetch_optional(&mut *change)
        .await
        .map_err(Failure::from)?;
        let email =
            email.ok_or_else(|| failure(StatusCode::NOT_FOUND, "there is no such admin"))?;
        let action = InstallationAction::AdminRemoved { email };
        record(&mut change, &by.person.id, &action).await.map_err(Failure::from)?;
        change.commit().await.map_err(Failure::from)?;
        Ok(())
    }

    /// The page at `cursor` of what the admins of the installation did, newest first, or why there is none.
    pub async fn installation_activity(
        &self,
        _: &InstallationAdmin,
        cursor: Option<&str>,
    ) -> Result<Result<PageAfter<ActivityRow>, String>, Failure> {
        let after = match asked::<i64>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(row)) => Some(row),
            // The row that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(row)) => sqlx::query_scalar!(
                "SELECT id FROM installation_activity WHERE id > $1 ORDER BY id LIMIT 1 OFFSET $2",
                row,
                i64::try_from(ROWS_OF_PAGE)?,
            )
            .fetch_optional(&self.store.database)
            .await?,
            Err(why) => return Ok(Err(why)),
        };
        let rows = sqlx::query!(
            r#"SELECT installation_activity.id, at, email, action AS "action: Json<InstallationAction>"
               FROM installation_activity JOIN people ON people.id = person
               WHERE $1::BIGINT IS NULL OR installation_activity.id < $1
               ORDER BY installation_activity.id DESC LIMIT $2"#,
            after,
            i64::try_from(ROWS_OF_PAGE + 1)?,
        )
        .fetch_all(&self.store.database)
        .await?;
        let page = page_after(rows, ROWS_OF_PAGE, after.as_ref(), |row| row.id);
        let items = page.items.into_iter().map(|row| ActivityRow {
            person: row.email,
            platform: Platform::Web,
            text: text(row.action.0),
            times: 1,
            href: None,
            time: iso(row.at),
        });
        Ok(Ok(PageAfter {
            items: items.collect(),
            previous_cursor: page.previous_cursor,
            next_cursor: page.next_cursor,
        }))
    }
}

/// What the page shows after the person.
fn text(action: InstallationAction) -> String {
    match action {
        InstallationAction::SettingChanged { setting, was, became } => {
            format!("changed the setting \u{201c}{setting}\u{201d} from {was} to {became}")
        }
        InstallationAction::AdminAdded { email } => {
            format!("made {email} an admin of the installation")
        }
        InstallationAction::AdminRemoved { email } => {
            format!("removed {email} from the admins of the installation")
        }
    }
}
