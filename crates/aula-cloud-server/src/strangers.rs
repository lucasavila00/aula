//! What a stranger can read. A stranger is a request with no sign-in. It can open the home page.
//!
//! Each published video of a project has a key of 128 random bits (`video_keys`). In a public project, the key opens
//! the one video. A listed project also opens its own page and the pages of its playlists, which have the links with
//! the keys.
//!
//! The table of the routes (`aula-cloud-contract/src/routes.rs`) says who can ask for each path. These rows are for a
//! stranger too, and show data of the install:
//!
//! | Who | Rows | What decides |
//! | --- | --- | --- |
//! | `Visitor` | The home page, and the action that shows another page of its projects | [`Server::listed_projects`]. With none, the home page is the same for each install. |
//! | `Key` | `/v/<key>` of the app | [`Server::opens`] |
//! | `Own(Credential::Key)` | `/embed/<key>` and `/v/<key>/<site id>/<path>` of the media origin | [`Server::opens`], and [`Server::opens_file`] |
//! | `Listed` | The page of a project, and those of its playlists | [`Server::listed`] |
//! | `Listed` | The picture of a video | [`Server::listed`], and then only a picture of the published version |
//!
//! All else is closed: each other page, each other action, a site by its id, git and MCP. The guard gives their handlers
//! a [`Person`](crate::sign_in::Person), which a stranger cannot make, or the handler checks its own credential.
//!
//! A closed `/v/` or `/embed/` gives the same answer, 404, for each reason. Each other closed page gives the sign-in, as for a
//! project that does not exist.

use std::collections::HashMap;

use aula_cloud_contract::{Visibility, WatchPath};
use aula_contract::{HOST_FILE, PLAYER_FOLDER};
use sqlx::types::Json;
use sqlx::{PgConnection, Result};

use crate::answer::Failure;
use crate::projects::{Address, Owner, Project, ProjectId, Unarchived, VisibilityColumn};
use crate::server::Server;
use crate::session::secret;
use crate::sites::StoredFile;
use crate::stored::{End, Site, SiteVideo};

/// The published video of a key.
pub struct Opened {
    pub project: ProjectId,
    /// The main address of the project.
    pub address: Address,
    pub visibility: Visibility,
    /// The id of the site of the published version of now.
    pub site: String,
    /// The video in this version.
    pub video: SiteVideo,
}

/// A file of a site that a key opens.
pub enum OpenedFile {
    /// `aula-host.json`, with only this video.
    Host { video: String },
    /// The file `path` of the player of aula `aula`.
    Player { aula: String, path: String },
    /// A file of the video.
    Stored(StoredFile),
}

/// Makes the key of each video of a version that has none yet. `end` is the end of the build of the version. The
/// transaction that publishes the version calls it, so each published video has a key, and it never changes. A key
/// opens nothing while the project is private.
pub async fn make_keys(
    database: &mut PgConnection,
    project: &ProjectId,
    end: &End,
) -> Result<(), Failure> {
    let End::Passed { videos, .. } = end else { return Ok(()) };
    for video in videos {
        let key = secret::<16>()?;
        sqlx::query!(
            "INSERT INTO video_keys (project, video, key) VALUES ($1, $2, $3)
             ON CONFLICT (project, video) DO NOTHING",
            project.key(),
            video,
            key,
        )
        .execute(&mut *database)
        .await?;
    }
    Ok(())
}

impl Server {
    /// The link of each published video of a project, by the id of the video.
    pub async fn links_of(&self, project: &ProjectId) -> Result<HashMap<String, WatchPath>> {
        let rows =
            sqlx::query!("SELECT video, key FROM video_keys WHERE project = $1", project.key());
        let rows = rows.fetch_all(&self.database).await?.into_iter();
        Ok(rows.map(|row| (row.video, WatchPath { key: row.key })).collect())
    }

    /// The video of `key`, when its project is public and not archived, and its published version of now has the
    /// video.
    pub async fn opens(&self, key: &str) -> Result<Option<Opened>> {
        let row = sqlx::query!(
            r#"SELECT p.id AS "project: ProjectId", p.visibility AS "visibility: VisibilityColumn",
                 a.address AS "address: Address", v.site, v.video, v.title, v.description, v.chapters, v.seconds, v.page,
                 v.picture, v.narrator, v.voices, v.aula
               FROM video_keys k
               JOIN projects p ON p.id = k.project
               JOIN project_addresses a ON a.project = k.project AND a.main
               JOIN versions n ON n.project = k.project
                 AND n.number = (SELECT MAX(number) FROM versions WHERE project = k.project)
               JOIN site_videos v ON v.site = n.site AND v.video = k.video
               WHERE k.key = $1 AND p.visibility <> 'private' AND p.archived_at IS NULL"#,
            key,
        );
        Ok(row.fetch_optional(&self.database).await?.map(|row| Opened {
            project: row.project,
            address: row.address,
            visibility: row.visibility.into(),
            site: row.site,
            video: SiteVideo {
                id: row.video,
                title: row.title,
                description: row.description,
                chapters: row.chapters,
                seconds: row.seconds,
                page: row.page,
                picture: row.picture,
                narrator: row.narrator,
                voices: row.voices,
                aula: row.aula,
            },
        }))
    }

    /// The project at `address`, when anyone can open its page: it is listed and not archived.
    pub async fn listed(&self, address: &str) -> Result<Option<Project>> {
        let project = self.owner(address).await?.and_then(Owner::open).map(Unarchived::into_inner);
        Ok(project.filter(|project| project.visibility == Visibility::PublicListed))
    }

    /// The site of the newest published version of a project.
    pub async fn published_site(&self, project: &ProjectId) -> Result<Option<Site>> {
        match self.latest(project).await? {
            Some(version) => self.site(&version.site).await,
            None => Ok(None),
        }
    }

    /// The projects that the home page of a stranger shows: those that are listed, are not archived and have a
    /// published video, each with the site of its published version. They are in the order of their main addresses.
    pub async fn listed_projects(&self) -> Result<Vec<(Project, Site)>> {
        let mut listed = Vec::new();
        for project in self.unarchived_projects().await? {
            if project.visibility != Visibility::PublicListed {
                continue;
            }
            let Some(site) = self.published_site(&project.id).await? else { continue };
            if site.series().next().is_some() {
                listed.push((project.into_inner(), site));
            }
        }
        Ok(listed)
    }

    /// The file `path` of the site `site`, when `key` opens it: a file that the player of the video loads. `path` has no
    /// `%`.
    ///
    /// The site can be the one of each published version that has the video, so a person who watches during a
    /// publish continues to the end.
    pub async fn opens_file(
        &self,
        key: &str,
        site: &str,
        path: &str,
    ) -> Result<Option<OpenedFile>> {
        let row = sqlx::query!(
            r#"SELECT v.video, v.aula, v.files -> $3 AS "file: Json<StoredFile>"
               FROM video_keys k
               JOIN projects p ON p.id = k.project
               JOIN versions n ON n.project = k.project AND n.site = $2
               JOIN site_videos v ON v.site = n.site AND v.video = k.video
               WHERE k.key = $1 AND p.visibility <> 'private' AND p.archived_at IS NULL"#,
            key,
            site,
            path,
        );
        let Some(row) = row.fetch_optional(&self.database).await? else { return Ok(None) };
        Ok(if path == HOST_FILE {
            Some(OpenedFile::Host { video: row.video })
        } else if let Some(path) = path.strip_prefix(PLAYER_FOLDER) {
            Some(OpenedFile::Player { aula: row.aula, path: path.to_owned() })
        } else {
            row.file.map(|Json(file)| OpenedFile::Stored(file))
        })
    }
}
