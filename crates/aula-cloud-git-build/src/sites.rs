//! The sites: what a build that passed gives to its viewers.
//!
//! Each file is an object of the bucket with the SHA-256 of its bytes as its name: `files/<hash>`. The table
//! `site_videos` says which files each video has and what it says, and `sites` has the playlists. The build sends the objects first. The
//! rows come in the transaction that ends the build as passed, and they never change.
//!
//! The player and the CDN files are not in a site: the bucket has one copy of each.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

use aula_cloud_build::{Failure as Unbuilt, Mixed, Work};
use aula_cloud_store::Failure;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::sites::{StoredFile, key};
use aula_contract::{BuildBuilt, BuildSite, BuildVideo, MIX_FOLDER, SnapshotVideo, Starts};
use aula_diagnostic::{causes, plural};
use futures_util::{TryStreamExt as _, stream};
use serde_json::Value;
use sha2::{Digest as _, Sha256};
use sqlx::PgConnection;
use sqlx::types::Json;

use crate::GitBuild;
use crate::making::size_text;

/// The largest site.
const LARGEST: u64 = 500_000_000;
/// How many files a build sends at the same time.
const AT_ONCE: usize = 16;

/// The kinds of file that a build can give, by the extension of the name, each with its `Content-Type`. A site is on the
/// origin of the app, so a browser must run none of them. `aula mix` names its files by their hashes: `read_mix` gives
/// their type.
const KINDS: [(&str, &str); 9] = [
    ("json", "application/json"),
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("svg", "image/svg+xml"),
    ("mp4", "video/mp4"),
    ("webm", "video/webm"),
    ("wav", "audio/wav"),
    ("mp3", "audio/mpeg"),
];

/// The `Content-Type` of the file `name` of a build, or `None` when a build cannot give it.
fn kind_of(name: &str) -> Option<&'static str> {
    let (_, extension) = name.rsplit_once('.')?;
    let known = KINDS.iter().find(|(known, _)| extension.eq_ignore_ascii_case(known));
    known.map(|(_, kind)| *kind)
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
    /// Its part of `snapshot` of the metadata file.
    snapshot: SnapshotVideo,
    /// When its parts start, by the id of each prebuilt voice.
    starts: BTreeMap<String, Starts>,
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
    server: &GitBuild,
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
    // The activity has the title of a video, and its column is JSONB, which refuses the character NUL.
    let titles = metadata.videos.iter().map(|video| (&video.id, &video.title));
    let said = metadata.snapshot.videos.iter().map(|video| (&video.id, &video.title));
    if let Some((id, _)) = titles.chain(said).find(|(_, title)| title.contains('\0')) {
        return Err(refused(format!("the title of the video {id} has the character NUL")));
    }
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
        let mut folders = vec![folder.join(id)];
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
                let kind = kind_of(&name).ok_or_else(|| {
                    refused(format!(
                        "it has the file {name}, but a video can have only PNG, JPEG and SVG pictures, MP4, WebM, WAV and MP3 clips, and JSON files"
                    ))
                })?;
                let file = add(path, kind)?;
                files.insert(name, file);
            }
        }
        if !files.contains_key(page) {
            return Err(refused(format!(
                "it has no file {page} with the data of the page of {id}"
            )));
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
    server: &GitBuild,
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
    let BuildBuilt { aula, site, videos, snapshot, .. } = metadata;
    let mut snapshots: BTreeMap<_, _> =
        snapshot.videos.into_iter().map(|video| (video.id.clone(), video)).collect();
    let (mut rows, mut sent) = (Vec::new(), Sent::new());
    for about in videos {
        let found = folders.videos.remove(&about.id).zip(mixed.videos.remove(&about.id));
        let ((picture, mut files), mix) =
            found.ok_or_else(|| Unbuilt::failed(format!("aula mix has no video {}", about.id)))?;
        let snapshot = snapshots
            .remove(&about.id)
            .ok_or_else(|| Unbuilt::failed(format!("the snapshot has no video {}", about.id)))?;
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
        let (aula, player, starts) = (aula.clone(), mix.player, mix.starts);
        rows.push(NewVideo { aula, about, picture, files, seconds, player, snapshot, starts });
    }
    Ok((NewSite { id, site, videos: rows }, sent))
}

/// Sends each file that the bucket does not have.
async fn send(server: &GitBuild, files: Sent) -> Result<(), Unbuilt> {
    let files = stream::iter(files.into_iter().map(Ok));
    let sent = files.try_for_each_concurrent(AT_ONCE, async |(hash, path)| {
        let key = key(&hash);
        if server.store.bucket.has(&key).await? {
            return Ok(());
        }
        server.store.bucket.put_file(&key, &path).await
    });
    sent.await.map_err(|error: Failure| Unbuilt::stopped(causes(&*error)))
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
            let BuildVideo { id, title, description, chapters, page, narrator, link_id, .. } =
                &video.about;
            // `$16` and `$17` are text: sqlx sends JSON as JSONB, which refuses the character NUL.
            sqlx::query!(
                "INSERT INTO site_videos (site, project, video, place, title, description, chapters, seconds, page,
                   picture, narrator, voices, aula, player, files, snapshot, starts, link_id)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::TEXT::JSON,
                   $17::TEXT::JSON, $18)",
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
                serde_json::to_string(&video.snapshot)?,
                serde_json::to_string(&video.starts)?,
                // `making::check_links` refuses a video with none.
                link_id.as_deref(),
            )
            .execute(&mut *change)
            .await?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tempfile::TempDir;

    use super::*;

    #[test]
    fn a_site_has_only_the_known_kinds_of_file() {
        let folder = TempDir::new().unwrap();
        let root = folder.path();
        fs::create_dir_all(root.join("one/media")).unwrap();
        let picture = root.join("one.png");
        let metadata = json!({
            "contract": 1, "aula": "1.9.0", "warnings": [], "times": { "check": 1, "site": 1 },
            "site": { "root": "video", "playlists": [] },
            "videos": [{
                "id": "one", "title": "One", "description": null, "chapters": 1,
                "page": "one/page-01234567.json", "thumbnail": picture, "narrator": "nova",
                "prebuiltVoices": ["nova"],
            }],
            "language": "en", "cacheNumbers": {}, "cues": [],
            "snapshot": { "aula": "1.9.0", "videos": [] },
        });
        let metadata: BuildBuilt = serde_json::from_value(metadata).unwrap();
        fs::write(picture, "png").unwrap();
        // The files of the site that are not in the folder of a video stay out.
        fs::write(root.join("llms.txt"), "One").unwrap();
        for (name, kind) in [
            ("page-01234567.json", "application/json"),
            ("media/a.svg", "image/svg+xml"),
            ("media/a.PNG", "image/png"),
            ("media/a.jpg", "image/jpeg"),
            ("media/a.mp4", "video/mp4"),
        ] {
            let path = format!("one/{name}");
            fs::write(root.join(&path), "<svg><script>alert(1)</script></svg>").unwrap();
            let (folders, _) = read_folders(root, &metadata).unwrap();
            assert_eq!(folders.videos["one"].1[&path].kind, kind);
        }
        for name in ["index.html", "a.js", "media/a.svg.xml", "media/a.webp", "media/svg", "a.htm"]
        {
            let path = format!("one/{name}");
            fs::write(root.join(&path), "<script>alert(1)</script>").unwrap();
            let Err(refused) = read_folders(root, &metadata) else { panic!("{name}") };
            let refused = format!("{refused:?}");
            assert!(refused.contains(&format!("it has the file {path}, but")), "{refused}");
            fs::remove_file(root.join(&path)).unwrap();
        }
        let mut metadata = metadata;
        metadata.videos[0].title.push('\0');
        let Err(refused) = read_folders(root, &metadata) else { panic!("a title with NUL") };
        let refused = format!("{refused:?}");
        assert!(refused.contains("the title of the video one has the character NUL"), "{refused}");
    }
}
