//! The sites: what a build that passed gives to its viewers.
//!
//! Each file is an object of the bucket with the SHA-256 of its bytes as its name: `files/<hash>`. The table
//! `site_videos` says which files each video has, and `sites` has the playlists. The build sends the objects first. The
//! rows come in the transaction that ends the build as passed, and they never change.
//!
//! The player and the CDN files are not in a site: the bucket has one copy of each.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

use aula_cloud_build::{Failure as Unbuilt, Mixed, Work};
use aula_contract::{BuildBuilt, BuildSite, BuildVideo, MIX_FOLDER};
use aula_diagnostic::plural;
use aula_site::content_type;
use futures_util::{TryStreamExt as _, stream};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest as _, Sha256};
use sqlx::PgConnection;
use sqlx::types::Json;

use crate::answer::Failure;
use crate::making::size_text;
use crate::projects::ProjectId;
use crate::server::Server;
use crate::stored::{Site, SiteVideo};

/// The largest site.
const LARGEST: u64 = 500_000_000;
/// How many files a build sends at the same time.
const AT_ONCE: usize = 16;

/// A file that a viewer loads.
#[derive(Debug, Deserialize, Serialize)]
pub struct StoredFile {
    /// The SHA-256 of its bytes. It is the object `files/<hash>`.
    pub hash: String,
    /// Its size in bytes.
    pub size: u64,
    /// Its `Content-Type`.
    #[serde(rename = "type")]
    pub kind: String,
}

/// The files of the videos of a build: their paths on the disk, by their hashes.
type Sent = BTreeMap<String, PathBuf>;

/// The site of a build that passes: its rows.
pub struct NewSite {
    id: String,
    site: BuildSite,
    videos: Vec<NewVideo>,
}

/// A row of `site_videos`.
struct NewVideo {
    aula: String,
    /// `videos` of the metadata file.
    about: BuildVideo,
    /// The hash of its picture.
    picture: String,
    /// Each file by its path in the site.
    files: BTreeMap<String, StoredFile>,
    /// Its length with its first narrator.
    seconds: f64,
    /// What `aula mix` wrote for its player.
    player: Value,
}

/// The key of the file `hash`.
pub fn key(hash: &str) -> String {
    format!("files/{hash}")
}

/// The id of the site of the build `build`: its SHA-256 in lowercase base32.
pub fn id(build: &str) -> String {
    const LETTERS: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";
    let hash = Sha256::digest(build);
    let bit = |at: usize| hash.get(at / 8).map_or(0, |byte| byte >> (7 - at % 8) & 1);
    let letter = |at| (at..at + 5).fold(0, |letter, at| letter << 1 | bit(at));
    (0..256).step_by(5).map(|at| char::from(LETTERS[usize::from(letter(at))])).collect()
}

/// The folder and the picture of each video of a site, in the bucket.
pub struct Folders {
    /// By the id of the video: the hash of its picture, and its files.
    videos: BTreeMap<String, (String, BTreeMap<String, StoredFile>)>,
    /// The line of the log.
    pub line: String,
}

/// Sends the folder and the picture of each video of `metadata`. `folder` is the site: it has only folders and files.
pub async fn send_folders(
    server: &Server,
    work: &Work,
    folder: PathBuf,
    metadata: BuildBuilt,
) -> Result<Folders, Unbuilt> {
    let (folders, sent) = work.blocking(move || read_folders(&folder, &metadata)).await?;
    send(server, sent).await?;
    Ok(folders)
}

/// The files of the videos. It blocks its thread.
fn read_folders(folder: &Path, metadata: &BuildBuilt) -> Result<(Folders, Sent), Unbuilt> {
    let refused =
        |why: String| Unbuilt::failed(format!("the site of aula build is refused: {why}"));
    let (mut videos, mut sent) = (BTreeMap::new(), Sent::new());
    let (mut count, mut bytes) = (0, 0);
    let mut add = |path: PathBuf, kind: &str| {
        let mut hash = Sha256::new();
        let size = io::copy(&mut File::open(&path)?, &mut hash)?;
        let hash = format!("{:x}", hash.finalize());
        count += 1;
        bytes += size;
        if bytes > LARGEST {
            return Err(refused(format!("it is larger than {} MB", LARGEST / 1_000_000)));
        }
        sent.insert(hash.clone(), path);
        Ok(StoredFile { hash, size, kind: kind.to_owned() })
    };
    for BuildVideo { id, page, thumbnail, .. } in &metadata.videos {
        let mut files = BTreeMap::new();
        let mut folders = vec![folder.join(page)];
        while let Some(next) = folders.pop() {
            for entry in fs::read_dir(next)? {
                let path = entry?.path();
                if path.is_dir() {
                    folders.push(path);
                    continue;
                }
                let name = path.strip_prefix(folder).unwrap_or(&path).to_str();
                let name = name
                    .ok_or_else(|| refused(format!("the name of {} is not UTF-8", path.display())))?
                    .to_owned();
                let file = add(path, content_type(&name))?;
                files.insert(name, file);
            }
        }
        if !files.contains_key(&format!("{page}index.html")) {
            return Err(refused(format!("it has no page {page}index.html of the video {id}")));
        }
        let picture = thumbnail.as_ref().ok_or_else(|| refused(format!("{id} has no picture")))?;
        let picture = add(picture.into(), "image/png")?.hash;
        videos.insert(id.clone(), (picture, files));
    }
    let line = format!("the site: {}, {}", plural(count, "file", "files"), size_text(bytes));
    Ok((Folders { videos, line }, sent))
}

/// Sends the files that `aula mix` made, and gives the site of the build with the id `id`.
pub async fn send_mix(
    server: &Server,
    work: &Work,
    id: String,
    folders: Folders,
    metadata: BuildBuilt,
    mixed: Mixed,
) -> Result<NewSite, Unbuilt> {
    let read = work.blocking(move || read_mix(id, folders, metadata, mixed));
    let (site, sent) = read.await?;
    send(server, sent).await?;
    Ok(site)
}

/// The site, with the files of `aula mix` in the files of each video. It blocks its thread.
fn read_mix(
    id: String,
    mut folders: Folders,
    metadata: BuildBuilt,
    mut mixed: Mixed,
) -> Result<(NewSite, Sent), Unbuilt> {
    let BuildBuilt { aula, site, videos, .. } = metadata;
    let (mut rows, mut sent) = (Vec::new(), Sent::new());
    for about in videos {
        let found = folders.videos.remove(&about.id).zip(mixed.videos.remove(&about.id));
        let ((picture, mut files), mix) =
            found.ok_or_else(|| Unbuilt::failed(format!("aula mix has no video {}", about.id)))?;
        for hash in mix.files {
            // The build runner checked that the name of the file is the SHA-256 of its bytes.
            let path = mixed.folder.join(&hash);
            let size = fs::metadata(&path)?.len();
            let kind = "application/octet-stream".to_owned();
            sent.insert(hash.clone(), path);
            files.insert(format!("{MIX_FOLDER}{hash}"), StoredFile { hash, size, kind });
        }
        // `speech::check` refuses a video whose first narrator is not a prebuilt voice.
        let seconds = mix.starts[&about.narrator].end;
        let (aula, player) = (aula.clone(), mix.player);
        rows.push(NewVideo { aula, about, picture, files, seconds, player });
    }
    Ok((NewSite { id, site, videos: rows }, sent))
}

/// Sends each file that the bucket does not have.
async fn send(server: &Server, files: Sent) -> Result<(), Unbuilt> {
    let files = stream::iter(files.into_iter().map(Ok));
    let sent = files.try_for_each_concurrent(AT_ONCE, async |(hash, path)| {
        let key = key(&hash);
        if server.bucket.has(&key).await? {
            return Ok(());
        }
        server.bucket.put_file(&key, &path).await
    });
    sent.await.map_err(|error: Failure| Unbuilt::stopped(error))
}

impl NewSite {
    /// Writes the rows of the site, in the transaction that ends its build as passed.
    pub async fn write(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
    ) -> Result<(), Failure> {
        sqlx::query!(
            "INSERT INTO sites (site, project, playlists) VALUES ($1, $2, $3)",
            self.id,
            project.key(),
            Json(&self.site) as _,
        )
        .execute(&mut *change)
        .await?;
        for (place, video) in (0..).zip(&self.videos) {
            let BuildVideo { id, title, description, chapters, page, narrator, .. } = &video.about;
            sqlx::query!(
                "INSERT INTO site_videos (site, project, video, place, title, description, chapters, seconds, page,
                   picture, narrator, voices, aula, player, files)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)",
                self.id,
                project.key(),
                id,
                place,
                title,
                description.as_deref(),
                i64::from(*chapters),
                video.seconds,
                page,
                video.picture,
                narrator,
                &video.about.prebuilt_voices,
                video.aula,
                video.player,
                Json(&video.files) as _,
            )
            .execute(&mut *change)
            .await?;
        }
        Ok(())
    }
}

impl Server {
    /// The site `id`: its playlists and its videos.
    pub async fn site(&self, id: &str) -> sqlx::Result<Option<Site>> {
        let playlists = sqlx::query_scalar!(
            r#"SELECT playlists AS "playlists: Json<BuildSite>" FROM sites WHERE site = $1"#,
            id,
        );
        let Some(Json(site)) = playlists.fetch_optional(&self.database).await? else {
            return Ok(None);
        };
        let videos = sqlx::query_as!(
            SiteVideo,
            "SELECT video AS id, title, description, chapters, seconds, page, picture, narrator, voices, aula
             FROM site_videos WHERE site = $1 ORDER BY place",
            id,
        );
        Ok(Some(Site { site, videos: videos.fetch_all(&self.database).await? }))
    }

    /// The file `path` of the site `site`.
    pub async fn site_file(&self, site: &str, path: &str) -> sqlx::Result<Option<StoredFile>> {
        // Two videos that have the same path have the same file: a path of a folder is of one video, and the name of
        // each other file is its hash.
        let file = sqlx::query_scalar!(
            r#"SELECT files -> $2 AS "file!: Json<StoredFile>" FROM site_videos
               WHERE site = $1 AND files ? $2 LIMIT 1"#,
            site,
            path,
        );
        Ok(file.fetch_optional(&self.database).await?.map(|Json(file)| file))
    }

    /// Whether a video of the project has the picture `hash`.
    pub async fn has_picture(&self, project: &ProjectId, hash: &str) -> sqlx::Result<bool> {
        sqlx::query_scalar!(
            r#"SELECT EXISTS (SELECT 1 FROM site_videos WHERE project = $1 AND picture = $2) AS "has!""#,
            project.key(),
            hash,
        )
        .fetch_one(&self.database)
        .await
    }

    /// The version of aula that made the site `site`.
    pub async fn aula_of(&self, site: &str) -> sqlx::Result<Option<String>> {
        sqlx::query_scalar!("SELECT aula FROM site_videos WHERE site = $1 LIMIT 1", site)
            .fetch_optional(&self.database)
            .await
    }
}
