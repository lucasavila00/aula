//! The built web app: its files, `/app/<path>`, on both origins, for anyone, and what the build wrote
//! about it.

use std::io::{self, BufReader};
use std::path::{Path, PathBuf};

use aula_cloud_contract::FilePath;
use aula_site::escape_html;
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{Html, IntoResponse as _, Response};
use serde::Deserialize;
use tower_http::services::ServeDir;

use crate::answer::{Failure, SAME_ORIGIN};
use crate::pages;

/// The built web app. `pnpm build:cloud-image` writes it next to the program: the folder `app` has the
/// files, and `app.json` the other fields.
#[derive(Deserialize)]
pub struct WebApp {
    /// The folder of the program: `/app/<path>` is the file `app/<path>` in it.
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
        Ok(Self { folder: folder.to_owned(), ..web_app })
    }

    /// The page of a message to a person, for an answer that is not a page of the web app.
    pub fn say(&self, status: StatusCode, message: &str) -> Response {
        let page = self.message.replace("<!--message-->", &escape_html(message));
        (status, Html(page)).into_response()
    }
}

/// A file of the built web app.
pub async fn file(
    app: pages::WebApp,
    (): (),
    request: Request,
    FilePath { path }: FilePath,
) -> Result<Response, Failure> {
    let folder = ServeDir::new(&app.server.web_app.folder);
    let mut files = folder.append_index_html_on_directories(false);
    let mut answer = files.try_call(request).await?.into_response();
    if answer.status().is_success() || answer.status() == StatusCode::NOT_MODIFIED {
        let kept = HeaderValue::from_static(aula_cdn::cache_control(&path, false));
        answer.headers_mut().insert(header::CACHE_CONTROL, kept);
        answer.headers_mut().extend([SAME_ORIGIN]);
    }
    Ok(answer)
}
