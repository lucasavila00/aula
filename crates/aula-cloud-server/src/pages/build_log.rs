//! The log of a build, below the path of its page: `/log.txt` is the whole log as plain text, for a
//! person, and `/log?after=<next>` is what the page asks for, the lines after those that it has.
//!
//! Who can open the page can read them, and no one else. The code of a video can write a line: each answer has a type
//! that is not HTML, and tells the browser to keep it.

use aula_cloud_contract::{BuildLog, BuildPath, LogLine};
use aula_inertia::{Reply, Request, failure};
use axum::Json;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use chrono::{DateTime, SecondsFormat, Utc};
use percent_encoding::percent_decode_str;

use super::WebApp;
use super::builds;
use super::view::{View, reading};
use crate::answer::text;
use crate::session::parameter;
use crate::steps::ORDER;

/// What a path asks for.
pub struct Asked {
    build: BuildPath,
    /// Whether it is the page: with `false`, it is a person who wants the text.
    page: bool,
}

impl Asked {
    /// `/projects/<address>/builds/<commit>/<n>/log` or `…/log.txt`.
    pub fn of(path: &str) -> Option<Self> {
        let parts: Vec<_> = path.split('/').collect();
        let ["", "projects", address, "builds", commit, n, what @ ("log" | "log.txt")] = parts[..]
        else {
            return None;
        };
        let address = percent_decode_str(address).decode_utf8().ok()?.into_owned();
        let build = BuildPath { address, commit: commit.to_owned(), n: n.parse().ok()? };
        Some(Self { build, page: what == "log" })
    }
}

pub async fn answer(app: &WebApp, request: &Request, asked: Asked) -> Result<Response, Reply> {
    let view = View::of(app, request).await?;
    // The state is read before the file: with an end, the file has each line.
    let (_, build) = builds::at(&view, &asked.build).await?;
    let read = |from| reading(|| view.server.files.log(&build.id, from));
    let mut answer = if asked.page {
        let after = parameter(request.url.query(), "after").unwrap_or_default();
        let wrong = |_| failure(StatusCode::BAD_REQUEST, "after is not the next of an answer");
        let (lines, next) = read(after.parse().map_err(wrong)?)?;
        let ended =
            build.ended_at.as_deref().map(DateTime::parse_from_rfc3339).and_then(Result::ok);
        let until = ended.map_or_else(Utc::now, Into::into).timestamp_millis();
        let steps = ORDER.map(ToOwned::to_owned).to_vec();
        #[expect(clippy::cast_precision_loss, reason = "a time has fewer than 53 bits")]
        Json(BuildLog { steps, lines, next, until: until as f64 }).into_response()
    } else {
        let lines = read(0)?.0;
        text(StatusCode::OK, lines.iter().map(plain).collect::<Vec<_>>().join("\n"))
    };
    answer
        .headers_mut()
        .insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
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
