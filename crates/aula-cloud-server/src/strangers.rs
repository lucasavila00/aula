//! What a stranger can read. A stranger is a request with no sign-in, for one published video of a public
//! project.
//!
//! Each video of a project has a key of 128 random bits (`video_keys`). A key opens two things, and all else is
//! closed: each other page, each action, a link with an address, a site by its id, git and MCP.
//!
//! | URL | What decides |
//! | --- | --- |
//! | `<app>/v/<key>` | [`Server::opens`] |
//! | `<media>/v/<key>/<site id>/<path>` | [`Server::opens_file`], which first asks [`Server::opens`] |
//!
//! A closed request gets the same answer, 404, for each reason. The other pages take a
//! [`Person`](crate::sign_in::Person), which a stranger cannot make.

use std::io::BufReader;

use aula_cloud_contract::Visibility;
use aula_contract::{
    BuildVideo, ChapterTimes, HOST_FILE, MIX_FOLDER, PLAYER_FOLDER, PrebuiltVideo, VideoTimes,
};
use aula_site::CODE_FOLDER;

use crate::answer::Failure;
use crate::making::mix_file;
use crate::projects::ProjectId;
use crate::records::current;
use crate::server::Server;
use crate::session::secret;
use crate::stored::Said;

/// The start of the path of a link with a key, on the two origins.
pub const LINKS: &str = "/v/";

/// The published video of a key.
pub struct Opened {
    project: ProjectId,
    /// The id of the site of the published version of now.
    pub site: String,
    /// The video in this version.
    pub video: BuildVideo,
}

impl Server {
    /// The key of a video. The first request makes it, and it never changes.
    pub async fn key_of(&self, project: &ProjectId, video: &str) -> Result<String, Failure> {
        let key = secret::<16>()?;
        sqlx::query!(
            "INSERT INTO video_keys (project, video, key) VALUES (?, ?, ?)
             ON CONFLICT (project, video) DO NOTHING",
            project,
            video,
            key,
        )
        .execute(&self.database)
        .await?;
        let kept = sqlx::query_scalar!(
            "SELECT key FROM video_keys WHERE project = ? AND video = ?",
            project,
            video,
        );
        Ok(kept.fetch_one(&self.database).await?)
    }

    /// The video of `key`, when its project is public and not archived, and its published version of now has the
    /// video.
    pub async fn opens(&self, key: &str) -> Result<Option<Opened>, Failure> {
        let Some((project, id)) = self.project_of_key(key).await? else { return Ok(None) };
        let open = match project.visibility {
            Visibility::Private => false,
            Visibility::PublicUnlisted => !project.archived,
        };
        if !open {
            return Ok(None);
        }
        let Some(project) = self.open_project(project)? else { return Ok(None) };
        let Some(main) = project.refs.main() else { return Ok(None) };
        let builds = self.builds_of(&project.id, main.as_str()).await?;
        let Some(build) = current(&builds) else { return Ok(None) };
        let (Some(site), Some(files)) = (build.site.clone(), self.site(build)?) else {
            return Ok(None);
        };
        let video = files.videos.into_iter().find(|video| video.id == id);
        Ok(video.map(|video| Opened { project: project.id, site, video }))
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
            project,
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
            // The folder of the video has its page, its site list, its code and its media. The player of a prebuilt
            // page loads no code of the video, and one module of it lists each video of the repository. The root of
            // the site has files that name each video too.
            let own = path.strip_prefix(&*in_site.page);
            path == HOST_FILE
                || path.starts_with(PLAYER_FOLDER)
                || own.is_some_and(|own| !own.starts_with(CODE_FOLDER))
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
