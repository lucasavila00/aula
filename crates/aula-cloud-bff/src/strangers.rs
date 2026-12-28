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
//! | `PersonOrStranger` | The home page of an organization, and the action that shows another page of its projects | [`Server::listed_projects`]. With none, the home page is the same for each install. |
//! | `PersonOrStrangerIfPublic` | `/<org>/v/<link id>` | [`Server::opens`] |
//! | `CredentialHolder`, with `needs: Credential::LinkId` | `/<org>/embed/<link id>` and `/<org>/v/<link id>/<site>/<path>` | [`Server::opens`], and [`Server::opens_file`], which first asks it |
//! | `PersonOrStrangerIfListed` | The page of a project, and those of its playlists | [`Server::listed`] |
//!
//! All else is closed: each other page, each other action, a site by its hash, git and MCP. The guard gives their handlers
//! a [`Member`](crate::levels::Member), which a stranger cannot make, or the handler checks its own credential.
//!
//! Each closed page gives the sign-in, also for a link id or an address that does not exist: the answer does not say if there
//! is a private video. `/<org>/embed/<link id>` and a file cannot sign in, so they give the same 404 for each reason.

use aula_cloud_contract::Visibility;
use aula_cloud_store::orgs::OrgId;
use aula_cloud_store::projects::{Owner, Project, ProjectId, Unarchived};
use aula_cloud_store::stored::SiteFile;
use aula_contract::SiteVideo;

use crate::answer::Failure;
use crate::media::page_of;
use crate::pages::view::Passed;
use crate::server::Server;
use crate::sites::{Played, VideoFile};

/// The published video of a link id, for a stranger.
pub struct Opened {
    pub project: Project,
    /// The hash of the site of the published version of now.
    pub hash: String,
    pub site: SiteFile,
    /// The video in this version.
    pub video: SiteVideo,
}

/// A file of a site that a link id opens.
pub enum OpenedFile {
    /// The page of the video.
    Page(Played),
    /// A file of the video.
    File(VideoFile),
}

impl Server {
    /// The video of `link_id` in `org`, when its project is public and not archived, and its published version of now has
    /// the video.
    pub async fn opens(&self, org: &OrgId, link_id: &str) -> Result<Option<Opened>, Failure> {
        let Some(project) = self.project_of_link(org, link_id).await? else { return Ok(None) };
        let project = self.store.unarchived_now(&project).await?.map(Unarchived::into_inner);
        let Some(project) = project.filter(|project| project.visibility != Visibility::Private)
        else {
            return Ok(None);
        };
        let published = self.video_of_link(&project.id, link_id).await?;
        Ok(published.map(|(Passed { id, site, .. }, video)| Opened {
            project,
            hash: id,
            site,
            video,
        }))
    }

    /// The project of `org` that has `link_id`.
    pub async fn project_of_link(
        &self,
        org: &OrgId,
        link_id: &str,
    ) -> sqlx::Result<Option<ProjectId>> {
        sqlx::query_scalar!(
            r#"SELECT project AS "project: ProjectId" FROM link_ids WHERE org = $1 AND link_id = $2"#,
            org.key(),
            link_id,
        )
        .fetch_optional(&self.store.database)
        .await
    }

    /// The video of `link_id` in the published version of now, with its site.
    pub async fn video_of_link(
        &self,
        project: &ProjectId,
        link_id: &str,
    ) -> Result<Option<(Passed, SiteVideo)>, Failure> {
        let Some(published) = self.published(project).await? else { return Ok(None) };
        let video = published.site.videos.iter().find(|video| video.link_id == link_id).cloned();
        Ok(video.map(|video| (published, video)))
    }

    /// The project at `address` in `org`, when anyone can open its page: it is listed and not archived.
    pub async fn listed(&self, org: &OrgId, address: &str) -> sqlx::Result<Option<Project>> {
        let owner = self.store.owner(org, address).await?;
        let project = owner.and_then(Owner::open).map(Unarchived::into_inner);
        Ok(project.filter(|project| project.visibility == Visibility::PublicListed))
    }

    /// The projects of `org` that its home page shows to a stranger: those that are listed, are not archived and have a
    /// published video, each with its published version. They are in the order of their main addresses.
    pub async fn listed_projects(&self, org: &OrgId) -> Result<Vec<(Project, Passed)>, Failure> {
        let mut listed = Vec::new();
        for project in self.unarchived_projects(org).await? {
            if project.visibility != Visibility::PublicListed {
                continue;
            }
            let Some(published) = self.published(&project.id).await? else { continue };
            if published.site.playlists().next().is_some() {
                listed.push((project.into_inner(), published));
            }
        }
        Ok(listed)
    }

    /// What `link_id` of `org` opens at `path` of the site `site`: the page of its video, or a file of the video by its name. `path` has no
    /// `%`.
    ///
    /// The site can be that of each published version that has the video, so a person who watches during a publish
    /// continues to the end.
    pub async fn opens_file(
        &self,
        org: &OrgId,
        link_id: &str,
        site: &str,
        path: &str,
    ) -> Result<Option<OpenedFile>, Failure> {
        let Some(Opened { project, hash, site: of_now, video, .. }) =
            self.opens(org, link_id).await?
        else {
            return Ok(None);
        };
        let was_published = sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM builds JOIN tasks ON tasks.id = task
                   JOIN versions ON versions.project = tasks.project AND versions.source = builds."commit"
                 WHERE site = $1 AND tasks.project = $2
               ) AS "was!""#,
            site,
            project.id.key(),
        );
        if !was_published.fetch_one(&self.store.database).await? {
            return Ok(None);
        }
        let site = if site == hash { Some(of_now) } else { self.site(site).await? };
        let Some(site) = site else { return Ok(None) };
        let Some(video) = site.video(&video.id) else { return Ok(None) };
        Ok(if page_of(path) == Some(&video.id) {
            Some(OpenedFile::Page(self.played(&site, video).await?))
        } else {
            self.file_of(video, path).await?.map(OpenedFile::File)
        })
    }
}
