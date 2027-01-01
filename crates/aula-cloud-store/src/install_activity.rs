//! The actions of the install admins: the rows of the table `install_activity`. Those in an organization are
//! in [`activity`](crate::activity).

use aula_cloud_rules::InstallAction;
use sqlx::types::Json;
use sqlx::{PgConnection, Result};

use crate::people::PersonId;

/// Writes the row of an action of `by` on a page. `connection` is the transaction of the action.
pub async fn record(
    connection: &mut PgConnection,
    by: &PersonId,
    action: &InstallAction,
) -> Result<()> {
    sqlx::query!(
        "INSERT INTO install_activity (at, person, action) VALUES (now(), $1, $2)",
        by.key(),
        Json(action) as _,
    )
    .execute(connection)
    .await?;
    Ok(())
}
