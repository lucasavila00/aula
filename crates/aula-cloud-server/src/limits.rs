//! The hourly limits of the MCP calls of a person: `toolCallsPerPersonPerHour`, and
//! `tokensPerPersonPerHour` for the tool `remote`. The table `starts` has a row for each call of the last
//! hour. `builds.rs` has the limit of the builds.

use aula_cloud_contract::MCP;
use axum::body::{Body, to_bytes};
use axum::extract::Request;
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse as _, Response};
use chrono::{TimeDelta, Utc};
use serde_json::Value;

use crate::answer::{Failure, text};
use crate::people::PersonId;
use crate::server::Server;
use crate::sign_in::Person;

/// The request `request` of `person`, or 429 when it is a call of a tool over a limit.
pub async fn limited(
    server: &Server,
    person: &Person,
    request: Request,
) -> Result<Result<Request, Response>, Failure> {
    if request.method() != Method::POST {
        return Ok(Ok(request));
    }
    let (parts, body) = request.into_parts();
    let Ok(body) = to_bytes(body, MCP.most()).await else {
        return Ok(Err(StatusCode::PAYLOAD_TOO_LARGE.into_response()));
    };
    let limits = &server.settings.limits;
    let (tools, tokens) =
        (limits.tool_calls_per_person_per_hour, limits.tokens_per_person_per_hour);
    for name in tools_of(&body) {
        if let Some(after) = over(server, "tool", &person.id, tools.get()).await? {
            let calls = if tools.get() == 1 { "MCP tool call" } else { "MCP tool calls" };
            return Ok(Err(text(
                StatusCode::TOO_MANY_REQUESTS,
                format!(
                    "Tool call limit reached: {tools} {calls} in one hour (toolCallsPerPersonPerHour) for {}.\nTry again after {after}.",
                    person.email
                ),
            )));
        }
        if name == "remote"
            && let Some(after) = over(server, "token", &person.id, tokens.get()).await?
        {
            let write = if tokens.get() == 1 { "write token" } else { "write tokens" };
            return Ok(Err(text(
                StatusCode::TOO_MANY_REQUESTS,
                format!(
                    "Token limit reached: {tokens} {write} in one hour (tokensPerPersonPerHour) for {}.\nTry again after {after}.",
                    person.email
                ),
            )));
        }
    }
    Ok(Ok(Request::from_parts(parts, Body::from(body))))
}

/// The names of the tools that a request calls. The MCP server answers a request that is not right.
fn tools_of(body: &[u8]) -> Vec<String> {
    let calls = match serde_json::from_slice(body) {
        Ok(Value::Array(calls)) => calls,
        Ok(call) => vec![call],
        Err(_) => Vec::new(),
    };
    let tools = calls.iter().filter(|call| call["method"] == "tools/call");
    tools.filter_map(|call| call["params"]["name"].as_str()).map(ToOwned::to_owned).collect()
}

/// Counts a call of `person`. Over the limit it counts none, and gives the time to try again, as `HH:MM`:
/// one hour after the oldest call.
async fn over(
    server: &Server,
    kind: &str,
    person: &PersonId,
    most: u32,
) -> Result<Option<String>, Failure> {
    let mut change = server.database.begin().await?;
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
