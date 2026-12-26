//! What a stranger can read. A stranger is a request with no sign-in. It can open the home page.
//!
//! Each published video has a link id of 128 random bits, from its code (`link_ids`). In a public project, the link id
//! opens the one video for a stranger too. A listed project also opens its own page and the pages of its playlists,
//! which have the links of the videos.
//!
//! The table of the routes (`aula-cloud-contract/src/routes.rs`) says who can ask for each path. These rows are for a
//! stranger too, and show data of the install:
//!
//! | Who | Rows | What decides |
//! | --- | --- | --- |
//! | `Visitor` | The home page, and the action that shows another page of its projects | [`Server::listed_projects`]. With none, the home page is the same for each install. |
//! | `LinkId` | `/v/<link id>` | [`Server::opens`] |
//! | `Own(Credential::LinkId)` | `/embed/<link id>` and `/v/<link id>/<site id>/<path>` | [`Server::opens`], and [`Server::opens_file`], which first asks it |
//! | `Listed` | The page of a project, and those of its playlists | [`Server::listed`] |
//! | `Listed` | The picture of a video | [`Server::listed`], and then only a picture of the published version |
//!
//! All else is closed: each other page, each other action, a site by its id, git and MCP. The guard gives their handlers
//! a [`Person`](crate::sign_in::Person), which a stranger cannot make, or the handler checks its own credential.
//!
//! Each closed page gives the sign-in, also for a link id or an address that does not exist: the answer does not say if there
//! is a private video. `/embed/<link id>` and a file cannot sign in, so they give the same 404 for each reason.

use aula_cloud_contract::Visibility;
use aula_cloud_store::projects::{
    Address, Owner, Project, ProjectId, Unarchived, VisibilityColumn,
};
use aula_cloud_store::records::published;
use aula_cloud_store::sites::StoredFile;
use aula_contract::HOST_FILE;
use sqlx::Result;
use sqlx::types::Json;

use crate::media::page_of;
use crate::server::Server;
use crate::sites::VideoPage;
use crate::sites::{Site, SiteVideo};

/// The published video of a link id, for a stranger.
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

/// A file of a site that a link id opens.
pub enum OpenedFile {
    /// `aula-host.json`, with only this video.
    Host { video: String },
    /// The page of the video.
    Page(VideoPage),
    /// A file of the video.
    Stored(StoredFile),
}

impl Server {
    /// The video of `link_id`, when its project is public and not archived, and its published version of now has the
    /// video.
    pub async fn opens(&self, link_id: &str) -> Result<Option<Opened>> {
        let row = sqlx::query!(
            r#"SELECT p.id AS "project: ProjectId", p.visibility AS "visibility: VisibilityColumn",
                 a.address AS "address: Address"
               FROM link_ids l
               JOIN projects p ON p.id = l.project
               JOIN project_addresses a ON a.project = l.project AND a.main
               WHERE l.link_id = $1 AND p.visibility <> 'private' AND p.archived_at IS NULL"#,
            link_id,
        );
        let Some(row) = row.fetch_optional(&self.store.database).await? else { return Ok(None) };
        let published = self.video_of_link(&row.project, link_id).await?;
        Ok(published.map(|(site, video)| Opened {
            project: row.project,
            address: row.address,
            visibility: row.visibility.into(),
            site,
            video,
        }))
    }

    /// The video of `link_id` in the published version of now, with the id of its site.
    pub async fn video_of_link(
        &self,
        project: &ProjectId,
        link_id: &str,
    ) -> Result<Option<(String, SiteVideo)>> {
        let build = published(&self.store.database, project).await?;
        let Some(site) = build.and_then(|build| build.site) else { return Ok(None) };
        let video = sqlx::query_as!(
            SiteVideo,
            "SELECT video AS id, link_id, title, description, chapters, seconds, page, picture, narrator, voices, aula
             FROM site_videos WHERE site = $1 AND link_id = $2",
            site,
            link_id,
        );
        let video = video.fetch_optional(&self.store.database).await?;
        Ok(video.map(|video| (site, video)))
    }

    /// The project at `address`, when anyone can open its page: it is listed and not archived.
    pub async fn listed(&self, address: &str) -> Result<Option<Project>> {
        let project =
            self.store.owner(address).await?.and_then(Owner::open).map(Unarchived::into_inner);
        Ok(project.filter(|project| project.visibility == Visibility::PublicListed))
    }

    /// The site of the published version of a project.
    pub async fn published_site(&self, project: &ProjectId) -> Result<Option<Site>> {
        Ok(self.published(project).await?.map(|published| published.site))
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
            if site.playlists().next().is_some() {
                listed.push((project.into_inner(), site));
            }
        }
        Ok(listed)
    }

    /// The file `path` of the site `site`, when `link_id` opens it: a file that the player of the video loads. `path` has no
    /// `%`.
    ///
    /// The site can be that of each build of each published version that has the video, so a person who watches during a
    /// publish or a Retry continues to the end.
    pub async fn opens_file(
        &self,
        link_id: &str,
        site: &str,
        path: &str,
    ) -> Result<Option<OpenedFile>> {
        let Some(Opened { project, video, .. }) = self.opens(link_id).await? else {
            return Ok(None);
        };
        let row = sqlx::query!(
            r#"SELECT v.aula, v.page, v.files -> $4 AS "file: Json<StoredFile>"
               FROM builds b
               JOIN versions n ON n.project = b.project AND n."commit" = b."commit"
               JOIN site_videos v ON v.site = b.site
               WHERE b.site = $1 AND b.project = $2 AND v.video = $3"#,
            site,
            project.key(),
            video.id,
            path,
        );
        let Some(row) = row.fetch_optional(&self.store.database).await? else { return Ok(None) };
        Ok(if path == HOST_FILE {
            Some(OpenedFile::Host { video: video.id })
        } else if page_of(path) == Some(&video.id) {
            Some(OpenedFile::Page(VideoPage { aula: row.aula, page: row.page }))
        } else {
            row.file.map(|Json(file)| OpenedFile::Stored(file))
        })
    }
}
