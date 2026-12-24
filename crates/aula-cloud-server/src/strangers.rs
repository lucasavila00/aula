//! What a stranger can read. A stranger is a request with no sign-in. It can open the home page.
//!
//! Each published video of a project has a key of 128 random bits (`video_keys`). In a public project, the key opens
//! the one video. A listed project also opens its own page and the pages of its playlists, which have the links with
//! the keys.
//!
//! | URL | What decides |
//! | --- | --- |
//! | `<app>/` | [`Server::listed_projects`]. With none, the page is the same for each install. |
//! | The action `/actions/projects/show`, the only one | [`Server::listed_projects`]: it shows another page of them |
//! | `<app>/v/<key>` | [`Server::opens`] |
//! | `<media>/embed/<key>` | [`Server::opens`] |
//! | `<media>/v/<key>/<site id>/<path>` | [`Server::opens_file`], which first asks [`Server::opens`] |
//! | `<app>/projects/<address>`, `<app>/projects/<address>/playlists/<playlist>` | [`Server::listed`] |
//! | `<app>/stills/<address>/<picture>` | [`Server::opens_page`], which first asks [`Server::listed`] |
//!
//! All else is closed: each other page, each action, a site by its id, git and MCP. The other pages take a
//! [`Person`](crate::sign_in::Person), which a stranger cannot make.
//!
//! A closed `/v/` or `/embed/` gives the same answer, 404, for each reason. Each other closed page gives the sign-in, as for a
//! project that does not exist.

use std::collections::HashMap;
use std::io::BufReader;

use aula_cloud_contract::{SHOW_PROJECTS, Visibility};
use aula_contract::{
    BuildVideo, ChapterTimes, HOST_FILE, MIX_FOLDER, PLAYER_FOLDER, PrebuiltVideo, VideoTimes,
};
use percent_encoding::percent_decode_str;
use sqlx::SqliteConnection;

use crate::answer::Failure;
use crate::making::mix_file;
use crate::pages::view::Project;
use crate::projects::ProjectId;
use crate::records::{Build, current};
use crate::server::Server;
use crate::session::secret;
use crate::stored::{End, Said, Site};

/// The start of the path of a link with a key, on the two origins.
pub const LINKS: &str = "/v/";
/// The start of the path of the player for a page of another site, on the media origin.
pub const EMBED: &str = "/embed/";

/// The published video of a key.
pub struct Opened {
    pub project: Project,
    /// The id of the site of the published version of now.
    pub site: String,
    /// The record of this site.
    pub files: Site,
    /// The video in this version.
    pub video: BuildVideo,
}

/// Makes the key of each video of a version that has none yet. `end` is the end of the build of the version. The
/// transaction that publishes the version calls it, so each published video has a key, and it never changes. A key
/// opens nothing while the project is private.
pub async fn make_keys(
    database: &mut SqliteConnection,
    project: &ProjectId,
    end: &End,
) -> Result<(), Failure> {
    let End::Passed { videos, .. } = end else { return Ok(()) };
    for video in videos {
        let key = secret::<16>()?;
        sqlx::query!(
            "INSERT INTO video_keys (project, video, key) VALUES (?, ?, ?)
             ON CONFLICT (project, video) DO NOTHING",
            project,
            video,
            key,
        )
        .execute(&mut *database)
        .await?;
    }
    Ok(())
}

impl Server {
    /// The link of each published video of a project, by the id of the video: `/v/<key>`.
    pub async fn links_of(&self, project: &ProjectId) -> Result<HashMap<String, String>, Failure> {
        let rows = sqlx::query!("SELECT video, key FROM video_keys WHERE project = ?", project);
        let rows = rows.fetch_all(&self.database).await?.into_iter();
        Ok(rows.map(|row| (row.video, format!("{LINKS}{}", row.key))).collect())
    }

    /// The build of the published version of a project, with the id and the record of its site.
    pub async fn published(&self, project: &Project) -> Result<Option<(Build, Site)>, Failure> {
        let Some(main) = project.refs.main() else { return Ok(None) };
        let builds = self.builds_of(&project.id, main.as_str()).await?;
        let Some(build) = current(&builds) else { return Ok(None) };
        Ok(self.site(build)?.map(|files| (build.clone(), files)))
    }

    /// The video of `key`, when its project is public and not archived, and its published version of now has the
    /// video.
    pub async fn opens(&self, key: &str) -> Result<Option<Opened>, Failure> {
        let Some((project, id)) = self.project_of_key(key).await? else { return Ok(None) };
        let open = match project.visibility {
            Visibility::Private => false,
            Visibility::PublicUnlisted | Visibility::PublicListed => !project.archived,
        };
        if !open {
            return Ok(None);
        }
        let Some(project) = self.open_project(project)? else { return Ok(None) };
        let Some((build, files)) = self.published(&project).await? else { return Ok(None) };
        let (Some(site), Some(video)) = (build.site, files.video(&id).cloned()) else {
            return Ok(None);
        };
        Ok(Some(Opened { project, site, files, video }))
    }

    /// The project at `address`, when anyone can open its page: it is listed and not archived.
    pub async fn listed(&self, address: &str) -> Result<Option<Project>, Failure> {
        let project = self.project_at(address).await?;
        let project =
            project.filter(|row| row.visibility == Visibility::PublicListed && !row.archived);
        let Some(project) = project else { return Ok(None) };
        Ok(self.open_project(project)?)
    }

    /// The projects that the home page of a stranger shows: those that are listed, are not archived and have a
    /// published video. They are in the order of their main addresses.
    pub async fn listed_projects(&self) -> Result<Vec<Project>, Failure> {
        let mut listed = Vec::new();
        for row in self.projects().await? {
            if row.visibility != Visibility::PublicListed {
                continue;
            }
            let Some(project) = self.open_project(row)? else { continue };
            let Some((_, files)) = self.published(&project).await? else { continue };
            let mut videos = files.site.series.iter().flat_map(|series| &series.videos);
            if videos.any(|id| files.video(id).is_some()) {
                listed.push(project);
            }
        }
        Ok(listed)
    }

    /// Whether a stranger can ask for `path` of the app. A page then decides again what it shows: with
    /// [`Self::opens`] for `/v/<key>`, and with [`Self::listed`] for a page of a project.
    pub async fn opens_page(&self, path: &str) -> Result<bool, Failure> {
        if path == "/" || path.starts_with(LINKS) {
            return Ok(true);
        }
        if path == SHOW_PROJECTS.path() {
            return Ok(!self.listed_projects().await?.is_empty());
        }
        let parts: Vec<_> = path.split('/').collect();
        let (address, still) = match parts[..] {
            ["", "projects", address] | ["", "projects", address, "playlists", _] => {
                (address, None)
            }
            ["", "stills", address, still] => (address, Some(still)),
            _ => return Ok(false),
        };
        let decoded = |part| percent_decode_str(part).decode_utf8_lossy();
        let Some(project) = self.listed(&decoded(address)).await? else { return Ok(false) };
        let Some(still) = still.map(decoded) else { return Ok(true) };
        // Only a picture of the published version of now: a draft has pictures too.
        let published = self.published(&project).await?;
        Ok(published.is_some_and(|(_, files)| {
            files.videos.iter().any(|video| video.thumbnail.as_deref() == Some(&*still))
        }))
    }

    /// Whether a search engine can list the page at `path`: not the page of a key, but for a video of a listed
    /// project. The home page with no project to show says it itself.
    pub async fn finds(&self, path: &str) -> Result<bool, Failure> {
        let Some(key) = path.strip_prefix(LINKS) else { return Ok(true) };
        let opened = self.opens(key).await?;
        Ok(opened.is_some_and(|opened| opened.project.visibility == Visibility::PublicListed))
    }

    /// The id of the video of `key`, when it opens the file `path` of the site `site`: a file that the player
    /// of the video loads. `path` has no `%`.
    ///
    /// The site can be the one of each published version that has the video, so a person who watches during a
    /// publish continues to the end.
    pub async fn opens_file(
        &self,
        key: &str,
        site: &str,
        path: &str,
    ) -> Result<Option<String>, Failure> {
        let Some(Opened { project, video, .. }) = self.opens(key).await? else { return Ok(None) };
        let published = sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM builds
                 WHERE site = ? AND project = ? AND branch = 'main' AND state = 'passed'
               ) AS "published: bool""#,
            site,
            project.id,
        );
        if !published.fetch_one(&self.database).await? {
            return Ok(None);
        }
        let Some(files) = self.files.site(site)? else { return Ok(None) };
        let Some(in_site) = files.video(&video.id) else { return Ok(None) };
        let open = if let Some(name) = path.strip_prefix(MIX_FOLDER) {
            match self.said_in(site).await? {
                Some(said) => self.plays(&said, &video.id, name)?,
                None => false,
            }
        } else {
            // The folder of the video has only the files of this video. The root of the site has files that name each
            // video.
            path == HOST_FILE || path.starts_with(PLAYER_FOLDER) || path.starts_with(&*in_site.page)
        };
        Ok(open.then_some(video.id))
    }

    /// Whether `name` is the name of a file of `video`: its thumbnail, its times, or a scene, a picture or a sound in
    /// them.
    fn plays(&self, said: &Said, video: &str, name: &str) -> Result<bool, Failure> {
        let Some(PrebuiltVideo { mix, .. }) = said.narrators.get(video) else { return Ok(false) };
        let own = mix.thumbnail.files().map(|file| &file.name).chain(mix.times.values());
        if own.into_iter().any(|own| own == name) {
            return Ok(true);
        }
        for times in mix.times.values() {
            let Some(file) = self.files.read(&mix_file(times))? else { continue };
            let times: VideoTimes = serde_json::from_reader(BufReader::new(file))?;
            if times.chapters.iter().flat_map(ChapterTimes::files).any(|(own, _)| own == name) {
                return Ok(true);
            }
        }
        Ok(false)
    }
}
