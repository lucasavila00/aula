//! The hourly limits of the MCP calls of a person: `toolCallsPerPersonPerHour`, and
//! `tokensPerPersonPerHour` for the tool `remote`. The table `starts` has a row for each call of the last
//! hour. `builds.rs` has the limit of the builds.

use chrono::{DateTime, Utc};

use crate::answer::Failure;
use crate::people::PersonId;
use crate::server::Server;
use crate::sign_in::Person;

const HOUR: i64 = 3_600_000;

/// Counts the call of the tool `name` by `person`, or gives what the agent reads when it is over a limit.
pub async fn count(
    server: &Server,
    person: &Person,
    name: &str,
) -> Result<Result<(), String>, Failure> {
    let limits = &server.settings.limits;
    let (tools, tokens) =
        (limits.tool_calls_per_person_per_hour, limits.tokens_per_person_per_hour);
    if let Some(after) = over(server, "tool", &person.id, tools.get()).await? {
        let calls = if tools.get() == 1 { "MCP tool call" } else { "MCP tool calls" };
        return Ok(Err(format!(
            "Tool call limit reached: {tools} {calls} in one hour (toolCallsPerPersonPerHour) for {}.\nTry again after {after}.",
            person.email
        )));
    }
    if name == "remote"
        && let Some(after) = over(server, "token", &person.id, tokens.get()).await?
    {
        let write = if tokens.get() == 1 { "write token" } else { "write tokens" };
        return Ok(Err(format!(
            "Token limit reached: {tokens} {write} in one hour (tokensPerPersonPerHour) for {}.\nTry again after {after}.",
            person.email
        )));
    }
    Ok(Ok(()))
}

/// Counts a call of `person`. Over the limit it counts none, and gives the time to try again, as `HH:MM`:
/// one hour after the oldest call.
async fn over(
    server: &Server,
    kind: &str,
    person: &PersonId,
    most: u32,
) -> Result<Option<String>, Failure> {
    let now = Utc::now().timestamp_millis();
    let old = now - HOUR;
    sqlx::query!("DELETE FROM starts WHERE at <= ?", old).execute(&server.database).await?;
    let counted = sqlx::query!(
        "INSERT INTO starts (kind, person, at) SELECT ?1, ?2, ?3
           WHERE (SELECT COUNT(*) FROM starts WHERE kind = ?1 AND person = ?2) < ?4",
        kind,
        person,
        now,
        most,
    )
    .execute(&server.database)
    .await?;
    if counted.rows_affected() > 0 {
        return Ok(None);
    }
    let oldest = sqlx::query_scalar!(
        r#"SELECT MIN(at) AS "at: i64" FROM starts WHERE kind = ? AND person = ?"#,
        kind,
        person,
    )
    .fetch_one(&server.database)
    .await?;
    let after = DateTime::from_timestamp_millis(oldest.unwrap_or(now) + HOUR).unwrap_or_default();
    Ok(Some(after.format("%H:%M").to_string()))
}
