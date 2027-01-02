//! The log of a run: the lines that its page asks for, and the whole log as plain text.
//!
//! Who can open the page of the run can read it, and no one else. The code of a video can write a line: each answer
//! has a type that is not HTML, and tells the browser to keep it.

use crate::answer::Reply;
use aula_cloud_contract::{Refusal, RunLog, RunPath};
use aula_inertia::{failure, fault};
use axum::Json;
use axum::extract::Request;
use axum::http::request::Parts;
use axum::http::{HeaderName, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use chrono::Utc;

use super::WebApp;
use super::runs;
use super::view::View;
use crate::answer::{Failure, text};
use crate::log::plain;
use crate::session::parameter;

/// The lines after `?after=<next>`, or from the first one.
pub async fn lines(
    app: WebApp,
    view: View,
    request: Request,
    path: RunPath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    let query = parts.uri.query();
    only_text(&app, &parts, lines_of(&view, &path, query).await).await
}

async fn lines_of(view: &View, path: &RunPath, query: Option<&str>) -> Result<Response, Reply> {
    let after = parameter(query, "after").unwrap_or_else(|| "0".to_owned());
    let wrong = |_| failure(StatusCode::BAD_REQUEST, Refusal::WrongRequest);
    let after = after.parse().map_err(wrong)?;
    // The run is read before its log: with an end, the log has each line.
    let (_, run) = runs::at(view, path).await?;
    let (lines, next) = view.server.log(run.id, after).await.map_err(fault)?;
    let until = run.ended_at.unwrap_or_else(Utc::now).timestamp_millis();
    let log = RunLog { lines, next, until };
    Ok(Json(log).into_response())
}

/// The whole log, for a person.
pub async fn raw(
    app: WebApp,
    view: View,
    request: Request,
    path: RunPath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    only_text(&app, &parts, raw_of(&view, &path).await).await
}

async fn raw_of(view: &View, path: &RunPath) -> Result<Response, Reply> {
    let (_, run) = runs::at(view, path).await?;
    let (lines, _) = view.server.log(run.id, 0).await.map_err(fault)?;
    let lines: Vec<_> = lines.iter().map(plain).collect();
    Ok(text(StatusCode::OK, lines.join("\n")))
}

/// `answer`, whose type a browser keeps, or the refusal.
pub async fn only_text(
    app: &WebApp,
    parts: &Parts,
    answer: Result<Response, Reply>,
) -> Result<Response, Failure> {
    const KEPT: [(HeaderName, HeaderValue); 1] =
        [(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"))];
    app.answer_of(parts, answer.map(|answer| (KEPT, answer).into_response())).await
}
