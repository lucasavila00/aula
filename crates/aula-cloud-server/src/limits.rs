//! The hourly limits of the MCP calls of a person: `toolCallsPerPersonPerHour`, and
//! `tokensPerPersonPerHour` for the tool `remote`. The table `starts` has a row for each call of the last
//! hour. `builds.rs` has the limit of the builds.

use std::sync::Arc;

use axum::body::{Body, to_bytes};
use axum::extract::{Request, State};
use axum::http::{Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse as _, Response};
use chrono::{DateTime, Utc};
use serde_json::Value;

use crate::answer::{Failure, text};
use crate::oauth::MOST_BYTES;
use crate::people::PersonId;
use crate::server::Server;
use crate::sign_in::Person;

const HOUR: i64 = 3_600_000;

/// Refuses a call of a tool over a limit with 429. It goes after `signed_in`, which gives the person.
pub async fn limited(
    State(server): State<Arc<Server>>,
    request: Request,
    next: Next,
) -> Result<Response, Failure> {
    if request.method() != Method::POST {
        return Ok(next.run(request).await);
    }
    let person: Option<&Person> = request.extensions().get();
    let person = person.ok_or("the call has no person")?.clone();
    let (parts, body) = request.into_parts();
    let Ok(body) = to_bytes(body, MOST_BYTES).await else {
        return Ok(StatusCode::PAYLOAD_TOO_LARGE.into_response());
    };
    let limits = &server.settings.limits;
    let (tools, tokens) =
        (limits.tool_calls_per_person_per_hour, limits.tokens_per_person_per_hour);
    for name in tools_of(&body) {
        if let Some(after) = over(&server, "tool", &person.id, tools.get()).await? {
            let calls = if tools.get() == 1 { "MCP tool call" } else { "MCP tool calls" };
            return Ok(text(
                StatusCode::TOO_MANY_REQUESTS,
                format!(
                    "Tool call limit reached: {tools} {calls} in one hour (toolCallsPerPersonPerHour) for {}.\nTry again after {after}.",
                    person.email
                ),
            ));
        }
        if name == "remote"
            && let Some(after) = over(&server, "token", &person.id, tokens.get()).await?
        {
            let write = if tokens.get() == 1 { "write token" } else { "write tokens" };
            return Ok(text(
                StatusCode::TOO_MANY_REQUESTS,
                format!(
                    "Token limit reached: {tokens} {write} in one hour (tokensPerPersonPerHour) for {}.\nTry again after {after}.",
                    person.email
                ),
            ));
        }
    }
    Ok(next.run(Request::from_parts(parts, Body::from(body))).await)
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
