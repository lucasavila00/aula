//! The actions of the admins of the installation: the rows of the table `installation_activity`. Those in an organization are
//! in [`activity`](crate::activity).

use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use sqlx::{PgConnection, Result};

use crate::people::PersonId;

/// One action, as the column `action` has it in JSON. It has the names of the time of the action.
///
/// Rows have each variant and its fields, with the rule of [`Action`](crate::activity::Action).
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum InstallationAction {
    /// A new value of a setting.
    SettingChanged {
        /// What people read of it, for example `speech of a person in one day`.
        setting: String,
        /// The old value, for example `$10`.
        was: String,
        /// The new value.
        became: String,
    },
    /// A person who is now an admin of the installation.
    AdminAdded {
        /// The email of the person.
        email: String,
    },
    /// A person who is no longer an admin of the installation.
    AdminRemoved {
        /// The email of the person.
        email: String,
    },
}

/// Writes the row of an action of `by` on a page. `connection` is the transaction of the action.
pub async fn record(
    connection: &mut PgConnection,
    by: &PersonId,
    action: &InstallationAction,
) -> Result<()> {
    sqlx::query!(
        "INSERT INTO installation_activity (at, person, action) VALUES (now(), $1, $2)",
        by.key(),
        Json(action) as _,
    )
    .execute(connection)
    .await?;
    Ok(())
}
