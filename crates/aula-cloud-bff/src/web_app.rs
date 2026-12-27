//! The built web app: its files, `/app/<path>`, for anyone, and what the build wrote about it.
//!
//! The bucket has the files of each release, at `app/<path>`. During a rollout, a browser can ask a server for a file of
//! another release.

use std::io::{self, BufReader};
use std::path::{Path, PathBuf};

use aula_cloud_contract::FilePath;
use aula_cloud_store::bucket::Bucket;
use aula_site::{content_type, escape_html};
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{Html, IntoResponse as _, Response};
use futures_util::{TryStreamExt as _, stream};
use serde::Deserialize;
use tokio::fs;

use crate::answer::{Failure, SAME_ORIGIN};
use crate::media::{not_found, put, whole};
use crate::pages;

/// How many files a server sends to the bucket at the same time.
const AT_ONCE: usize = 16;

/// The built web app. `pnpm build:cloud-images` writes it next to the program: the folder `app` has the
/// files, and `app.json` the other fields.
#[derive(Deserialize)]
pub struct WebApp {
    /// The folder of the program: the file `app/<path>` in it is the object `app/<path>` of the bucket.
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

    /// Puts the files that `bucket` does not have in it: how many. A name never gets other bytes, so two servers can do it at
    /// the same time.
    pub async fn store(&self, bucket: &Bucket) -> Result<usize, Failure> {
        let there = bucket.list("app/").await?;
        let (mut new, mut folders) = (Vec::new(), vec!["app".to_owned()]);
        while let Some(folder) = folders.pop() {
            let mut entries = fs::read_dir(self.folder.join(&folder)).await?;
            while let Some(entry) = entries.next_entry().await? {
                let name = entry.file_name();
                let key = format!("{folder}/{}", name.to_str().ok_or("a file has a wrong name")?);
                if entry.file_type().await?.is_dir() {
                    folders.push(key);
                } else if !there.contains(&key) {
                    new.push(key);
                }
            }
        }
        let sent = stream::iter(new.iter().map(Ok));
        sent.try_for_each_concurrent(AT_ONCE, async |key| {
            bucket.put_file(key, &self.folder.join(key)).await
        })
        .await?;
        Ok(new.len())
    }

    /// The page of a message to a person, for an answer that is not a page of the web app.
    pub fn say(&self, status: StatusCode, message: &str) -> Response {
        let page = self.message.replace("<!--message-->", &escape_html(message));
        (status, Html(page)).into_response()
    }
}

/// A file of the built web app, of any release.
pub async fn file(
    app: pages::WebApp,
    (): (),
    request: Request,
    FilePath { path }: FilePath,
) -> Result<Response, Failure> {
    let bucket = &app.server.store.bucket;
    let Some(mut answer) = whole(bucket, request.headers(), &format!("app/{path}")).await? else {
        return Ok(not_found());
    };
    let kind = (header::CONTENT_TYPE, HeaderValue::from_static(content_type(&path)));
    put(&mut answer, [SAME_ORIGIN, kind]);
    Ok(answer)
}
