//! What a reader can read. A reader is a request with no sign-in, for the published videos of a public project.
//!
//! [`Server::opens`] is the only function that decides it. All that is not in [`Asked`] is closed: each other
//! page, each action, a link with a commit, git, MCP and the site of a draft. A closed request gets the answer
//! of a project that does not exist: a project that is not public, or that is archived, is not told apart.
//!
//! A page that a reader cannot open takes a [`Person`], not an `Option<Person>`, so it does not compile for a
//! reader.

use axum::http::Method;
use percent_encoding::percent_decode_str;

use crate::answer::Failure;
use crate::records::current;
use crate::server::Server;
use crate::sign_in::Person;

/// What a request with no sign-in asks for.
pub enum Asked<'a> {
    /// A path of the app.
    App { method: &'a Method, path: &'a str },
    /// The files of the site with this id, on the media origin.
    Site(&'a str),
}

/// What a path of the app that can be open names.
struct Published {
    address: String,
    /// The name of a thumbnail, for the path of one.
    still: Option<String>,
}

impl Server {
    /// Whether a request with no sign-in can read `asked`.
    pub async fn opens(&self, asked: Asked<'_>) -> Result<bool, Failure> {
        let (method, path) = match asked {
            Asked::App { method, path } => (method, path),
            Asked::Site(site) => return Ok(self.is_open_site(site).await?),
        };
        if method != Method::GET && method != Method::HEAD {
            return Ok(false);
        }
        let Some(Published { address, still }) = published(path) else { return Ok(false) };
        let project = self.project_at(&address).await?;
        let Some(project) = project.filter(|project| project.public && !project.archived) else {
            return Ok(false);
        };
        let Some(still) = still else { return Ok(true) };
        // The folder of the thumbnails also has those of the drafts.
        let Some(project) = self.open_project(project)? else { return Ok(false) };
        let Some(main) = project.refs.main() else { return Ok(false) };
        let builds = self.builds_of(&project.id, main.as_str()).await?;
        let site = current(&builds).map(|build| self.site(build)).transpose()?.flatten();
        Ok(site.is_some_and(|site| {
            site.videos.iter().any(|video| video.thumbnail.as_deref() == Some(&*still))
        }))
    }

    /// Whether `site` is the site of a published version of a public project: of each version, so that a person
    /// who watches an older one continues.
    async fn is_open_site(&self, site: &str) -> sqlx::Result<bool> {
        let open = sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM builds JOIN projects ON projects.id = builds.project
                 WHERE builds.site = ? AND builds.branch = 'main' AND builds.state = 'passed'
                   AND projects.public = 1 AND projects.archived_at IS NULL
               ) AS "open: bool""#,
            site,
        );
        open.fetch_one(&self.database).await
    }
}

/// The project that `path` names, when it is the path of one of these:
///
/// | Path | |
/// | --- | --- |
/// | `/projects/<address>` | The page of the project |
/// | `/projects/<address>/playlists/<playlist>` | The page of a playlist |
/// | `/r/<address>/<video>/` | The page of a video |
/// | `/stills/<address>/<name>` | A thumbnail |
fn published(path: &str) -> Option<Published> {
    let decoded = |text| percent_decode_str(text).decode_utf8().ok();
    let page = |address: &str| Some(Published { address: address.to_owned(), still: None });
    if let Some(path) = path.strip_prefix("/projects/") {
        let parts: Vec<_> = path.split('/').collect();
        return match *parts {
            [address] => page(&decoded(address)?),
            [address, "playlists", playlist] if !playlist.is_empty() => page(&decoded(address)?),
            _ => None,
        };
    }
    if let Some(link) = path.strip_prefix("/r/") {
        // The page decodes the whole link, and `@` starts the commit of one.
        let link = decoded(link)?;
        let (address, video) = link.split_once('/')?;
        return if video.is_empty() || video.starts_with('@') { None } else { page(address) };
    }
    let (address, name) = path.strip_prefix("/stills/")?.split_once('/')?;
    let still = Some(decoded(name)?.into_owned());
    Some(Published { address: decoded(address)?.into_owned(), still })
}

/// Who asks for a page: a signed-in person, or for a page that is open, a person or a reader (`None`).
pub trait Asker {
    /// The signed-in person.
    fn person(&self) -> Option<&Person>;
}

impl Asker for Person {
    fn person(&self) -> Option<&Person> {
        Some(self)
    }
}

impl Asker for Option<Person> {
    fn person(&self) -> Option<&Person> {
        self.as_ref()
    }
}
