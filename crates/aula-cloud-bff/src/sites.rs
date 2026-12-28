//! What the pages and the players read of a build: its files in the bucket (`aula_cloud_store::stored`). The git + build
//! server writes them.

use std::collections::BTreeMap;
use std::sync::Arc;

use aula_cloud_store::bucket::Object;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::records::current;
use aula_cloud_store::stored::{NotComplete, REPORTS, RunReport, SITES, SiteFile, not_complete};
use aula_contract::{PLAYS, PlayFile, SiteVideo, SnapshotVideo, Starts, StoredFile, TEXTS};
use futures_util::{StreamExt as _, TryStreamExt as _, stream};
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::answer::Failure;
use crate::server::Server;

/// How many files a page reads at the same time.
const AT_ONCE: usize = 16;

/// What a video of a build says, and when: its text file and its play file.
pub struct Said {
    pub video: SnapshotVideo,
    /// Its first narrator: where no player is on the page, each time is of this voice (ADR 57).
    pub narrator: String,
    /// When its parts start, by the id of each prebuilt voice.
    pub voices: BTreeMap<String, Starts>,
}

impl Said {
    /// The times of its first narrator.
    pub fn starts(&self) -> &Starts {
        // The check of the build refuses a video whose first narrator is not a prebuilt voice.
        &self.voices[&self.narrator]
    }
}

/// What the page of a video plays.
pub struct Played {
    /// The version of its player.
    pub aula: String,
    /// `player` of a [`Start`](aula_contract::Start), as the CLI wrote it.
    pub player: Value,
    /// The name of its picture, a file of the video.
    pub picture: String,
    /// Its title: the text of the picture.
    pub title: String,
}

/// A file of a video.
pub enum VideoFile {
    /// Its picture, a PNG file.
    Picture,
    /// Another file.
    Stored(StoredFile),
}

impl Server {
    /// The JSON file `hash` of the folder `folder`, or `None` when there is no such file. A request can have any text as
    /// `hash`.
    async fn file<T: DeserializeOwned>(
        &self,
        folder: &str,
        hash: &str,
    ) -> Result<Option<T>, Failure> {
        if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Ok(None);
        }
        let key = format!("{folder}/{hash}");
        let file = match self.memory.get(&key) {
            Some(file) => file,
            None => {
                let object = self.store.bucket.get(&key, None).await?;
                let Some(Object { body, .. }) = object else { return Ok(None) };
                let file = String::from_utf8(body.collect().await?.to_vec())?;
                let file: Arc<str> = file.into();
                self.memory.keep(key, file.clone());
                file
            }
        };
        Ok(Some(serde_json::from_str(&file)?))
    }

    /// The JSON file `hash` of the folder `folder`, which a row or another file names.
    async fn named<T: DeserializeOwned>(&self, folder: &str, hash: &str) -> Result<T, Failure> {
        let file = self.file(folder, hash).await?;
        Ok(file.ok_or_else(|| format!("the bucket has no {folder}/{hash}"))?)
    }

    /// The site file `hash`, or `None` when there is no such file. A request can have any text as `hash`.
    pub async fn site(&self, hash: &str) -> Result<Option<SiteFile>, Failure> {
        self.file(SITES, hash).await
    }

    /// The site of the current build of a commit. `None`: no build of it passed.
    pub async fn site_of(
        &self,
        project: &ProjectId,
        commit: &str,
    ) -> Result<Option<SiteFile>, Failure> {
        let builds = self.store.builds_of(project, commit).await?;
        Ok(match current(&builds).and_then(|build| build.site.as_deref()) {
            Some(site) => Some(self.named(SITES, site).await?),
            None => None,
        })
    }

    /// The report of a run, with the hash that its row has. `None`: the run did not end.
    pub async fn report(&self, hash: Option<&str>) -> Result<Option<RunReport>, Failure> {
        Ok(match hash {
            Some(report) => Some(self.named(REPORTS, report).await?),
            None => None,
        })
    }

    /// The play file of `video`.
    pub async fn play(&self, video: &SiteVideo) -> Result<PlayFile, Failure> {
        self.named(PLAYS, &video.play).await
    }

    /// What `video` says, and when.
    pub async fn said(&self, video: &SiteVideo) -> Result<Said, Failure> {
        let PlayFile { starts, .. } = self.play(video).await?;
        let narrator = video.narrator.clone();
        Ok(Said { video: self.named(TEXTS, &video.text).await?, narrator, voices: starts })
    }

    /// What each of `videos` says, and when, by the id of the video.
    pub async fn said_of(&self, videos: &[&SiteVideo]) -> Result<BTreeMap<String, Said>, Failure> {
        let said = videos.iter().map(async |video| Ok((video.id.clone(), self.said(video).await?)));
        let said: Vec<_> = said.collect();
        stream::iter(said).buffer_unordered(AT_ONCE).try_collect().await
    }

    /// The text file of each of `videos`, by the id of the video.
    pub async fn texts_of(
        &self,
        videos: &[&SiteVideo],
    ) -> Result<BTreeMap<String, SnapshotVideo>, Failure> {
        let texts = videos
            .iter()
            .map(async |video| Ok((video.id.clone(), self.named(TEXTS, &video.text).await?)));
        let texts: Vec<_> = texts.collect();
        stream::iter(texts).buffer_unordered(AT_ONCE).try_collect().await
    }

    /// The videos of `site` that are not complete. `published` is the site of the newest version of the project.
    pub async fn not_complete(
        &self,
        site: &SiteFile,
        published: Option<&SiteFile>,
    ) -> Result<Vec<NotComplete>, Failure> {
        let texts = self.texts_of(&site.videos.iter().collect::<Vec<_>>()).await?;
        Ok(not_complete(site, &texts, published))
    }

    /// The file `name` of `video`. The site file names the picture, and the play file the other files.
    pub async fn file_of(
        &self,
        video: &SiteVideo,
        name: &str,
    ) -> Result<Option<VideoFile>, Failure> {
        if name == video.picture {
            return Ok(Some(VideoFile::Picture));
        }
        Ok(self.play(video).await?.files.remove(name).map(VideoFile::Stored))
    }

    /// What the page of `video` of `site` plays.
    pub async fn played(&self, site: &SiteFile, video: &SiteVideo) -> Result<Played, Failure> {
        Ok(Played {
            aula: site.aula.clone(),
            player: self.play(video).await?.player,
            picture: video.picture.clone(),
            title: video.title.clone(),
        })
    }
}
