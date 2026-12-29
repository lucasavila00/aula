//! The limits of a person: `docs/adr/34-cloud-rate-limits.md`. The table `starts` has a row for each MCP call and each token of
//! the tool `remote` of the last hour, and the runs are the builds.

use aula_cloud_store::people::PersonId;
use chrono::{TimeDelta, Utc};

use crate::answer::Failure;
use crate::server::Server;
use crate::sign_in::Person;

/// Why `person` can start no build now. A push and a retry of a build ask it before they do anything. It reserves nothing, so
/// two requests at the same time can both pass.
pub async fn no_build(server: &Server, person: &Person) -> Result<Option<String>, Failure> {
    let builds = server.settings.limits.builds_per_person_per_hour;
    let hour = sqlx::query!(
        r#"SELECT COUNT(*) AS "started!", MIN(queued_at) AS oldest
           FROM runs JOIN tasks ON tasks.id = task WHERE kind = 'build' AND asked_by = $1 AND NOT by_server
             AND queued_at >= now() - interval '1 hour'"#,
        person.id.key(),
    )
    .fetch_one(&server.store.database)
    .await?;
    let Some(oldest) = hour.oldest.filter(|_| hour.started >= i64::from(builds.get())) else {
        return Ok(None);
    };
    let after = (oldest + TimeDelta::hours(1)).format("%H:%M");
    let name = if builds.get() == 1 { "build" } else { "builds" };
    Ok(Some(format!(
        "Build limit reached: {builds} {name} in one hour (buildsPerPersonPerHour) for {}. Try again after {after} UTC.",
        person.email
    )))
}

/// Counts a call of a tool by `person`, or gives what the agent reads when it is over the limit.
pub async fn count_call(server: &Server, person: &Person) -> Result<Result<(), String>, Failure> {
    let tools = server.settings.limits.mcp_tool_calls_per_person_per_hour;
    if let Some(after) = over(server, "tool", &person.id, tools.get()).await? {
        let calls = if tools.get() == 1 { "MCP tool call" } else { "MCP tool calls" };
        return Ok(Err(format!(
            "Tool call limit reached: {tools} {calls} in one hour (mcpToolCallsPerPersonPerHour) for {}.\nTry again after {after}.",
            person.email
        )));
    }
    Ok(Ok(()))
}

/// Counts a write token of `person`, or gives what the agent reads when it is over the limit.
pub async fn count_token(server: &Server, person: &Person) -> Result<Result<(), String>, Failure> {
    let tokens = server.settings.limits.git_tokens_per_person_per_hour;
    if let Some(after) = over(server, "token", &person.id, tokens.get()).await? {
        let write = if tokens.get() == 1 { "write token" } else { "write tokens" };
        return Ok(Err(format!(
            "Token limit reached: {tokens} {write} in one hour (gitTokensPerPersonPerHour) for {}.\nTry again after {after}.",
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
    let mut change = server.store.database.begin().await?;
    // Two calls at the same time do not count the same rows.
    sqlx::query!("SELECT id FROM people WHERE id = $1 FOR UPDATE", person.key())
        .fetch_one(&mut *change)
        .await?;
    sqlx::query!(
        "DELETE FROM starts WHERE person = $1 AND at <= now() - interval '1 hour'",
        person.key(),
    )
    .execute(&mut *change)
    .await?;
    let counted = sqlx::query!(
        r#"SELECT COUNT(*) AS "count!", MIN(at) AS oldest FROM starts WHERE kind = $1 AND person = $2"#,
        kind,
        person.key(),
    )
    .fetch_one(&mut *change)
    .await?;
    if counted.count >= i64::from(most) {
        change.commit().await?;
        let after = counted.oldest.unwrap_or_else(Utc::now) + TimeDelta::hours(1);
        return Ok(Some(after.format("%H:%M").to_string()));
    }
    sqlx::query!(
        "INSERT INTO starts (kind, person, at) VALUES ($1, $2, now())",
        kind,
        person.key(),
    )
    .execute(&mut *change)
    .await?;
    change.commit().await?;
    Ok(None)
}
