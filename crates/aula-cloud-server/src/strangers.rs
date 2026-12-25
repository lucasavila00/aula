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
//! | `Own(Credential::Key)` | `/embed/<key>` and `/v/<key>/<site id>/<path>` of the media origin | [`Server::opens`], and [`Server::opens_file`], which first asks it |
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
use aula_contract::{BuildVideo, HOST_FILE, MIX_FOLDER, PLAYER_FOLDER};
use sqlx::PgConnection;

use crate::answer::Failure;
use crate::pages::view::{Passed, Project};
use crate::projects::{Owner, ProjectId};
use crate::server::Server;
use crate::session::secret;
use crate::stored::{End, Site};

/// The published video of a key.
pub struct Opened {
    pub project: Project,
    /// The published version of now.
    pub published: Passed,
    /// The video in this version.
    pub video: BuildVideo,
}

/// A site that a key opens for one video.
pub struct OpenedSite {
    pub site: Site,
    /// The id of the video.
    pub video: String,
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
    pub async fn links_of(
        &self,
        project: &ProjectId,
    ) -> Result<HashMap<String, WatchPath>, Failure> {
        let rows =
            sqlx::query!("SELECT video, key FROM video_keys WHERE project = $1", project.key());
        let rows = rows.fetch_all(&self.database).await?.into_iter();
        Ok(rows.map(|row| (row.video, WatchPath { key: row.key })).collect())
    }

    /// The video of `key`, when its project is public and not archived, and its published version of now has the
    /// video.
    pub async fn opens(&self, key: &str) -> Result<Option<Opened>, Failure> {
        let Some((project, id)) = self.project_of_key(key).await? else { return Ok(None) };
        let open = match project.visibility {
            Visibility::Private => false,
            Visibility::PublicUnlisted | Visibility::PublicListed => true,
        };
        if !open {
            return Ok(None);
        }
        let Some(project) = self.open_project(project.into_inner())? else { return Ok(None) };
        let Some(published) = self.published(&project).await? else { return Ok(None) };
        let video = published.site.video(&id).cloned();
        Ok(video.map(|video| Opened { project, published, video }))
    }

    /// The project at `address`, when anyone can open its page: it is listed and not archived.
    pub async fn listed(&self, address: &str) -> Result<Option<Project>, Failure> {
        let project = self.owner(address).await?.and_then(Owner::open);
        let project = project.filter(|row| row.visibility == Visibility::PublicListed);
        let Some(project) = project else { return Ok(None) };
        Ok(self.open_project(project.into_inner())?)
    }

    /// The projects that the home page of a stranger shows: those that are listed, are not archived and have a
    /// published video, each with its published version. They are in the order of their main addresses.
    pub async fn listed_projects(&self) -> Result<Vec<(Project, Passed)>, Failure> {
        let mut listed = Vec::new();
        for row in self.unarchived_projects().await? {
            if row.visibility != Visibility::PublicListed {
                continue;
            }
            let Some(project) = self.open_project(row.into_inner())? else { continue };
            let Some(published) = self.published(&project).await? else { continue };
            if published.site.series().next().is_some() {
                listed.push((project, published));
            }
        }
        Ok(listed)
    }

    /// What `key` opens of the site `id`, when it opens the file `path` of it: a file that the player of the video
    /// loads. `path` has no `%`.
    ///
    /// The site can be the one of each published version that has the video, so a person who watches during a
    /// publish continues to the end.
    pub async fn opens_file(
        &self,
        key: &str,
        id: &str,
        path: &str,
    ) -> Result<Option<OpenedSite>, Failure> {
        let Some(opened) = self.opens(key).await? else { return Ok(None) };
        let Opened { project, published, video } = opened;
        let was_published = sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM builds
                 WHERE site = $1 AND project = $2 AND branch = 'main' AND state = 'passed'
               ) AS "published!""#,
            id,
            project.id.key(),
        );
        if !was_published.fetch_one(&self.database).await? {
            return Ok(None);
        }
        let site = if published.id == id { Some(published.site) } else { self.files.site(id)? };
        let Some(site) = site else { return Ok(None) };
        let Some(in_site) = site.video(&video.id) else { return Ok(None) };
        let open = if let Some(name) = path.strip_prefix(MIX_FOLDER) {
            // The build has the file: the server checked each name with its bytes.
            let said = self.said_in(id).await?;
            let audio = said.as_ref().and_then(|said| said.audio.get(&video.id));
            audio.is_some_and(|audio| audio.mix.files.iter().any(|own| own == name))
        } else {
            // The folder of the video has only the files of this video. The root of the site has files that name each
            // video.
            path == HOST_FILE || path.starts_with(PLAYER_FOLDER) || path.starts_with(&*in_site.page)
        };
        Ok(open.then_some(OpenedSite { site, video: video.id }))
    }
}
