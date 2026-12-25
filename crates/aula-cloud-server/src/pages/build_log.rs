//! The log of a build: the lines that its page asks for, and the whole log as plain text.
//!
//! Who can open the page of the build can read it, and no one else. The code of a video can write a line: each answer
//! has a type that is not HTML, and tells the browser to keep it.

use aula_cloud_contract::{BuildLog, BuildPath, LogLine};
use aula_inertia::{Reply, failure};
use axum::Json;
use axum::extract::Request;
use axum::http::request::Parts;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use chrono::{DateTime, SecondsFormat, Utc};

use super::WebApp;
use super::builds;
use super::view::{View, reading};
use crate::answer::{Failure, text};
use crate::session::parameter;
use crate::steps::ORDER;

/// The lines after `?after=<next>`, or from the first one.
pub async fn lines(
    app: WebApp,
    view: View,
    request: Request,
    path: BuildPath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    let query = parts.uri.query();
    only_text(&app, &parts, lines_of(&view, &path, query).await).await
}

async fn lines_of(view: &View, path: &BuildPath, query: Option<&str>) -> Result<Response, Reply> {
    let after = parameter(query, "after").unwrap_or_else(|| "0".to_owned());
    let wrong = |_| failure(StatusCode::BAD_REQUEST, "after is not the next of an answer");
    let after = after.parse().map_err(wrong)?;
    // The state is read before the file: with an end, the file has each line.
    let (_, build) = builds::at(view, path).await?;
    let (lines, next) = reading(|| view.server.files.log(&build.id, after))?;
    let ended = build.ended_at.as_deref().map(DateTime::parse_from_rfc3339).and_then(Result::ok);
    let until = ended.map_or_else(Utc::now, Into::into).timestamp_millis();
    let steps = ORDER.map(ToOwned::to_owned).to_vec();
    #[expect(clippy::cast_precision_loss, reason = "a time has fewer than 53 bits")]
    let log = BuildLog { steps, lines, next, until: until as f64 };
    Ok(Json(log).into_response())
}

/// The whole log, for a person.
pub async fn raw(
    app: WebApp,
    view: View,
    request: Request,
    path: BuildPath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    only_text(&app, &parts, raw_of(&view, &path).await).await
}

async fn raw_of(view: &View, path: &BuildPath) -> Result<Response, Reply> {
    let (_, build) = builds::at(view, path).await?;
    let (lines, _) = reading(|| view.server.files.log(&build.id, 0))?;
    let lines: Vec<_> = lines.iter().map(plain).collect();
    Ok(text(StatusCode::OK, lines.join("\n")))
}

/// `answer`, whose type a browser keeps, or the refusal.
async fn only_text(
    app: &WebApp,
    parts: &Parts,
    answer: Result<Response, Reply>,
) -> Result<Response, Failure> {
    let mut answer = match answer {
        Ok(answer) => answer,
        Err(reply) => {
            let request = aula_inertia::Request::new(app, parts);
            return Ok(aula_inertia::answer(app, &request, reply).await?);
        }
    };
    let nosniff = HeaderValue::from_static("nosniff");
    answer.headers_mut().insert(header::X_CONTENT_TYPE_OPTIONS, nosniff);
    Ok(answer)
}

/// A line with its time: `2026-12-18T14:05:00.000Z checking 1/3 intro`.
fn plain(LogLine { at, step, text, .. }: &LogLine) -> String {
    #[expect(clippy::cast_possible_truncation, reason = "it was an i64")]
    let at = DateTime::<Utc>::from_timestamp_millis(*at as i64).unwrap_or_default();
    let at = at.to_rfc3339_opts(SecondsFormat::Millis, true);
    match text {
        Some(text) => format!("{at} {text}"),
        None => format!("{at} ## {step}"),
    }
}
