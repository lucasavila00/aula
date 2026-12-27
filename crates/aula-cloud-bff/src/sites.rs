//! What the pages and the players read of a site. The git + build server writes the sites.

use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::records::published;
use aula_cloud_store::sites::StoredFile;
use aula_contract::{BuildPlaylist, BuildSite};
use serde_json::Value;
use sqlx::types::Json;

use crate::server::Server;

/// What the pages read of a site: its rows in `sites` and `site_videos`.
pub struct Site {
    /// `site` of the metadata file.
    pub site: BuildSite,
    /// Its videos, in order. It has one or more.
    pub videos: Vec<SiteVideo>,
}

/// A row of `site_videos`, with no `player` and no `files`.
#[derive(Clone)]
pub struct SiteVideo {
    pub id: String,
    /// The end of its link when it is published (`pages/video.rs`).
    pub link_id: String,
    pub title: String,
    pub description: Option<String>,
    pub chapters: i64,
    /// Its length with its first narrator.
    pub seconds: f64,
    /// The name of its picture in the bucket.
    pub picture: String,
    /// Its first narrator.
    pub narrator: String,
    /// The ids of its prebuilt voices.
    pub voices: Vec<String>,
    /// The version of aula that made it, and so of its player.
    pub aula: String,
}

impl Site {
    /// The video `id`.
    pub fn video(&self, id: &str) -> Option<&SiteVideo> {
        self.videos.iter().find(|video| video.id == id)
    }

    /// The videos of `playlist`, in order.
    pub fn videos_of(&self, playlist: &BuildPlaylist) -> Vec<&SiteVideo> {
        playlist.videos.iter().filter_map(|id| self.video(id)).collect()
    }

    /// Each playlist that has a video, with its videos, in order.
    pub fn playlists(&self) -> impl Iterator<Item = (&BuildPlaylist, Vec<&SiteVideo>)> {
        let playlists =
            self.site.playlists.iter().map(|playlist| (playlist, self.videos_of(playlist)));
        playlists.filter(|(_, videos)| !videos.is_empty())
    }
}

/// What the page of a video plays.
pub struct Played {
    /// The version of its player.
    pub aula: String,
    /// `player` of a [`Start`](aula_contract::Start), as the CLI wrote it.
    pub player: Value,
}

impl Server {
    /// The site `id`: its playlists and its videos.
    pub async fn site(&self, id: &str) -> sqlx::Result<Option<Site>> {
        let playlists = sqlx::query_scalar!(
            r#"SELECT playlists AS "playlists: Json<BuildSite>" FROM sites WHERE site = $1"#,
            id,
        );
        let Some(Json(site)) = playlists.fetch_optional(&self.store.database).await? else {
            return Ok(None);
        };
        let videos = sqlx::query_as!(
            SiteVideo,
            "SELECT video AS id, link_id, title, description, chapters, seconds, picture, narrator, voices, aula
             FROM site_videos WHERE site = $1 ORDER BY place",
            id,
        );
        Ok(Some(Site { site, videos: videos.fetch_all(&self.store.database).await? }))
    }

    /// The file `name` of the video `video` of the site `site`.
    pub async fn video_file(
        &self,
        site: &str,
        video: &str,
        name: &str,
    ) -> sqlx::Result<Option<StoredFile>> {
        let file = sqlx::query_scalar!(
            r#"SELECT files -> $3 AS "file!: Json<StoredFile>" FROM site_videos
               WHERE site = $1 AND video = $2 AND files ? $3"#,
            site,
            video,
            name,
        );
        Ok(file.fetch_optional(&self.store.database).await?.map(|Json(file)| file))
    }

    /// Whether a video of the project has the picture `name`.
    pub async fn has_picture(&self, project: &ProjectId, name: &str) -> sqlx::Result<bool> {
        sqlx::query_scalar!(
            r#"SELECT EXISTS (SELECT 1 FROM site_videos WHERE project = $1 AND picture = $2) AS "has!""#,
            project.key(),
            name,
        )
        .fetch_one(&self.store.database)
        .await
    }

    /// Whether a video of the published version of the project has the picture `name`.
    pub async fn published_has_picture(
        &self,
        project: &ProjectId,
        name: &str,
    ) -> sqlx::Result<bool> {
        let build = published(&self.store.database, project).await?;
        let Some(site) = build.and_then(|build| build.site) else { return Ok(false) };
        sqlx::query_scalar!(
            r#"SELECT EXISTS (SELECT 1 FROM site_videos WHERE site = $1 AND picture = $2) AS "has!""#,
            site,
            name,
        )
        .fetch_one(&self.store.database)
        .await
    }

    /// What the page of the video `video` of the site `site` plays.
    pub async fn played(&self, site: &str, video: &str) -> sqlx::Result<Option<Played>> {
        let played = sqlx::query_as!(
            Played,
            "SELECT aula, player FROM site_videos WHERE site = $1 AND video = $2",
            site,
            video,
        );
        played.fetch_optional(&self.store.database).await
    }
}
