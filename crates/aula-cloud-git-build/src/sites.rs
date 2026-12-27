//! The sites: what a build that passed gives to its viewers.
//!
//! Each file is an object of the bucket with the SHA-256 of its bytes as its name: `files/<hash>`, or
//! `files/<hash>.<extension>` for a clip and a PNG file. The table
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

/// The most bytes of the clips and the pictures of a site.
const LARGEST: u64 = 500_000_000;
/// How many files a build sends at the same time.
const AT_ONCE: usize = 16;

/// The kinds of the clips and the pictures that a build can give, by the extension of the name, each with its `Content-Type`.
/// The project chooses their bytes, and a site is on the origin of the app: a browser must run none of them.
const KINDS: [(&str, &str); 8] = [
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("svg", "image/svg+xml"),
    ("mp4", "video/mp4"),
    ("webm", "video/webm"),
    ("wav", "audio/wav"),
    ("mp3", "audio/mpeg"),
];

/// The `Content-Type` of the file `name` of `aula mix`, or `None` when a build cannot give it. Only the player reads a file
/// with no extension: a sound, a scene or the times of a video.
fn kind_of(name: &str) -> Option<&'static str> {
    let Some((_, extension)) = name.split_once('.') else {
        return Some("application/octet-stream");
    };
    KINDS.iter().find(|(known, _)| extension == *known).map(|(_, kind)| *kind)
}

fn refused(why: &str) -> Unbuilt {
    Unbuilt::failed(format!("the site of aula build is refused: {why}"))
}

/// The files of the videos of a build: their paths on the disk, by their names in the bucket.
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
    /// The name of its picture in the bucket.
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

/// The folder of each video of a site, in the bucket.
pub struct Folders {
    /// The files of each video, by its id.
    videos: BTreeMap<String, BTreeMap<String, StoredFile>>,
    /// The line of the log.
    pub line: String,
}

/// Sends the folder of each video of `metadata`. `folder` is the site.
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

/// The files of the folders of the videos: the data of a page and its site list. It blocks its thread.
fn read_folders(folder: &Path, metadata: &BuildBuilt) -> Result<(Folders, Sent), Unbuilt> {
    // The activity has the title of a video, and its column is JSONB, which refuses the character NUL.
    let titles = metadata.videos.iter().map(|video| (&video.id, &video.title));
    let said = metadata.snapshot.videos.iter().map(|video| (&video.id, &video.title));
    if let Some((id, _)) = titles.chain(said).find(|(_, title)| title.contains('\0')) {
        return Err(refused(&format!("the title of the video {id} has the character NUL")));
    }
    let (mut videos, mut sent) = (BTreeMap::new(), Sent::new());
    let (mut count, mut bytes) = (0, 0);
    for BuildVideo { id, page, .. } in &metadata.videos {
        let mut files = BTreeMap::new();
        for entry in fs::read_dir(folder.join(id))? {
            let path = entry?.path();
            let name = path.strip_prefix(folder).unwrap_or(&path).to_string_lossy().into_owned();
            if !name.ends_with(".json") {
                return Err(refused(&format!("it has the file {name}, which is not JSON")));
            }
            let mut hash = Sha256::new();
            let size = io::copy(&mut File::open(&path)?, &mut hash)?;
            let hash = format!("{:x}", hash.finalize());
            count += 1;
            bytes += size;
            sent.insert(hash.clone(), path);
            let kind = "application/json".to_owned();
            files.insert(name, StoredFile { name: hash, size, kind });
        }
        if !files.contains_key(page) {
            return Err(refused(&format!(
                "it has no file {page} with the data of the page of {id}"
            )));
        }
        videos.insert(id.clone(), files);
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
    let (mut rows, mut sent, mut bytes) = (Vec::new(), Sent::new(), 0);
    for about in videos {
        let found = folders.videos.remove(&about.id).zip(mixed.videos.remove(&about.id));
        let (mut files, mix) =
            found.ok_or_else(|| Unbuilt::failed(format!("aula mix has no video {}", about.id)))?;
        let snapshot = snapshots
            .remove(&about.id)
            .ok_or_else(|| Unbuilt::failed(format!("the snapshot has no video {}", about.id)))?;
        for name in mix.files {
            let kind = kind_of(&name).ok_or_else(|| {
                refused(&format!(
                    "the video {} plays or shows a file {name}, but a video can have only MP4, WebM, WAV and MP3 clips, and PNG, JPEG and SVG pictures with a sound",
                    about.id
                ))
            })?;
            // `aula mix` gives each file the SHA-256 of its bytes as its name.
            let path = mixed.folder.join(&name);
            let size = fs::metadata(&path)?.len();
            let new = sent.insert(name.clone(), path).is_none();
            if new && name.contains('.') {
                bytes += size;
            }
            let kind = kind.to_owned();
            files.insert(format!("{MIX_FOLDER}{name}"), StoredFile { name, size, kind });
        }
        if bytes > LARGEST {
            let most = LARGEST / 1_000_000;
            return Err(refused(&format!("its clips and pictures have more than {most} MB")));
        }
        let picture = mix
            .thumbnail
            .ok_or_else(|| Unbuilt::failed(format!("aula mix has no picture of {}", about.id)))?;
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
    let sent = files.try_for_each_concurrent(AT_ONCE, async |(name, path)| {
        let key = key(&name);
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
    fn a_video_has_only_the_known_kinds_of_file() {
        let folder = TempDir::new().unwrap();
        let root = folder.path();
        fs::create_dir(root.join("one")).unwrap();
        let metadata = json!({
            "contract": 1, "aula": "1.9.0", "warnings": [], "times": { "check": 1, "site": 1 },
            "site": { "root": "video", "playlists": [] },
            "videos": [{
                "id": "one", "title": "One", "description": null, "chapters": 1,
                "page": "one/page-01234567.json", "narrator": "nova", "prebuiltVoices": ["nova"],
            }],
            "language": "en", "cacheNumbers": {}, "cues": [],
            "snapshot": { "aula": "1.9.0", "videos": [] },
        });
        let metadata: BuildBuilt = serde_json::from_value(metadata).unwrap();
        // The files of the site that are not in the folder of a video stay out.
        fs::write(root.join("llms.txt"), "One").unwrap();
        fs::write(root.join("one/page-01234567.json"), "{}").unwrap();
        let (folders, _) = read_folders(root, &metadata).unwrap();
        let files: Vec<_> = folders.videos["one"].iter().collect();
        assert_eq!(files.len(), 1);
        assert_eq!(
            (&**files[0].0, &*files[0].1.kind),
            (&*metadata.videos[0].page, "application/json")
        );
        for name in ["index.html", "a.js", "a.svg", "page"] {
            let path = format!("one/{name}");
            fs::write(root.join(&path), "<script>alert(1)</script>").unwrap();
            let Err(refused) = read_folders(root, &metadata) else { panic!("{name}") };
            let refused = format!("{refused:?}");
            assert!(
                refused.contains(&format!("it has the file {path}, which is not")),
                "{refused}"
            );
            fs::remove_file(root.join(&path)).unwrap();
        }
        for (name, kind) in [
            ("ab", Some("application/octet-stream")),
            ("ab.svg", Some("image/svg+xml")),
            ("ab.png", Some("image/png")),
            ("ab.mp4", Some("video/mp4")),
            ("ab.html", None),
            ("ab.svg.xml", None),
            ("ab.", None),
        ] {
            assert_eq!(kind_of(name), kind, "{name}");
        }
        let mut metadata = metadata;
        metadata.videos[0].title.push('\0');
        let Err(refused) = read_folders(root, &metadata) else { panic!("a title with NUL") };
        let refused = format!("{refused:?}");
        assert!(refused.contains("the title of the video one has the character NUL"), "{refused}");
    }
}
