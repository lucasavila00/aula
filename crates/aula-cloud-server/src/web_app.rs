//! The built web app: its files, `/app/<path>`, on both origins, for anyone, and what the build wrote
//! about it.

use std::io::ErrorKind;
use std::io::{self, BufReader};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use aula_site::escape_html;
use axum::extract::{Path as Route, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{Html, IntoResponse as _, Response};
use serde::Deserialize;
use sha2::{Digest as _, Sha256};

use crate::answer::{Failure, SAME_ORIGIN};
use crate::files::inside;
use crate::server::Server;

/// The built web app. `pnpm build:cloud-image` writes it next to the program: the folder `app` has the
/// files, and `app.json` the other fields.
#[derive(Deserialize)]
pub struct WebApp {
    #[serde(skip)]
    pub folder: PathBuf,
    /// The version of aula: of the server, and so of the pages.
    pub version: String,
    /// The commit of aula that it was built from.
    pub commit: String,
    /// The HTML document of a page, with `<!--head-->` at the place of its title and `<!--page-->` at the place of its
    /// data.
    pub document: String,
    /// The HTML document of a page that has only a message, with `<!--message-->` at its place.
    pub message: String,
    /// The HTML of the cards of the tool `show`.
    pub card: String,
}

impl WebApp {
    /// The web app in the folder of the program.
    pub fn read(folder: &Path) -> io::Result<Self> {
        let about = std::fs::File::open(folder.join("app.json"))?;
        let web_app: Self = serde_json::from_reader(BufReader::new(about))?;
        Ok(Self { folder: folder.join("app"), ..web_app })
    }

    /// The page of a message to a person, for an answer that is not a page of the web app.
    pub fn say(&self, status: StatusCode, message: &str) -> Response {
        let page = self.message.replace("<!--message-->", &escape_html(message));
        (status, Html(page)).into_response()
    }
}

/// The file at `/app/<path>`.
pub async fn file(
    State(server): State<Arc<Server>>,
    Route(path): Route<String>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    let Some(file) = inside(&server.web_app.folder, &path) else {
        return Ok(StatusCode::NOT_FOUND.into_response());
    };
    let bytes = match tokio::fs::read(&file).await {
        Ok(bytes) => bytes,
        Err(error) if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::IsADirectory) => {
            return Ok(StatusCode::NOT_FOUND.into_response());
        }
        Err(error) => return Err(error.into()),
    };
    if method != Method::GET && method != Method::HEAD {
        return Ok(StatusCode::METHOD_NOT_ALLOWED.into_response());
    }
    let etag = format!("\"{:x}\"", Sha256::digest(&bytes));
    let known = headers
        .get(header::IF_NONE_MATCH)
        .is_some_and(|tag| tag == etag.as_str() || tag == format!("W/{etag}").as_str());
    let mut answer =
        if known { StatusCode::NOT_MODIFIED.into_response() } else { bytes.into_response() };
    let headers = answer.headers_mut();
    headers.insert(header::ETAG, HeaderValue::from_str(&etag)?);
    let kept = HeaderValue::from_static(aula_cdn::cache_control(&path, false));
    headers.insert(header::CACHE_CONTROL, kept);
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type(&file)));
    headers.extend([SAME_ORIGIN]);
    Ok(answer)
}

/// The type of a file that the build of the web app writes.
fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|extension| extension.to_str()) {
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        _ => "application/octet-stream",
    }
}
