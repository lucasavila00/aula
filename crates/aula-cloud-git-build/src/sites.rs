//! The sites: what a build that passed gives to its viewers.
//!
//! All of it is in the bucket, each file with the SHA-256 of its bytes as its name (`aula_cloud_store::stored`): the files
//! of the videos, then what each video says and what plays it, then the site file. The row of the build has the hash of the
//! site file.
//!
//! The player and the CDN files are not in a site: the bucket has one copy of each.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::{fs, io};

use aula_cloud_build::{Failure as Unbuilt, Mixed, Work};
use aula_cloud_store::Failure;
use aula_cloud_store::bucket::{Bucket, hash};
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::stored::{
    PLAYS, PlayFile, SITES, SiteChapter, SiteFile, SiteVideo, StoredFile, TEXTS, file,
};
use aula_contract::{BuildBuilt, BuildVideo, SnapshotChapter};
use aula_diagnostic::causes;
use futures_util::{StreamExt as _, TryStreamExt as _, stream};

use crate::GitBuild;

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

/// What a build sends to the bucket for its site.
struct Made {
    site: SiteFile,
    videos: Vec<NewVideo>,
}

/// What a build sends for one video.
struct NewVideo {
    /// The names of its two files.
    text: String,
    play: String,
    /// The bytes of the two.
    said: Vec<u8>,
    played: Vec<u8>,
    /// Each file that it plays or shows: its path on the disk, by its name.
    files: BTreeMap<String, PathBuf>,
}

/// Refuses a title that the database cannot keep.
pub fn check_titles(metadata: &BuildBuilt) -> Result<(), Unbuilt> {
    // The activity has the title of a video in a JSONB, which refuses the character NUL.
    let titles = metadata.videos.iter().map(|video| (&video.id, &video.title));
    let said = metadata.snapshot.videos.iter().map(|video| (&video.id, &video.title));
    match titles.chain(said).find(|(_, title)| title.contains('\0')) {
        Some((id, _)) => {
            Err(refused(&format!("the title of the video {id} has the character NUL")))
        }
        None => Ok(()),
    }
}

/// Sends what `aula mix` made, and gives the hash of the site file of the build.
pub async fn send_mix(
    server: &GitBuild,
    work: &Work,
    project: &ProjectId,
    metadata: BuildBuilt,
    mixed: Mixed,
) -> Result<String, Unbuilt> {
    let project = project.key().to_owned();
    let Made { site, videos } = work.blocking(move || read_mix(project, metadata, mixed)).await?;
    let sent = send(&server.store.bucket, site, videos).await;
    sent.map_err(|error| Unbuilt::stopped(causes(&*error)))
}

/// The site, with the files of each video. It blocks its thread.
fn read_mix(project: String, metadata: BuildBuilt, mut mixed: Mixed) -> Result<Made, Unbuilt> {
    let BuildBuilt { aula, site, videos: abouts, snapshot, .. } = metadata;
    let mut snapshots: BTreeMap<_, _> =
        snapshot.videos.into_iter().map(|video| (video.id.clone(), video)).collect();
    let (mut listed, mut videos) = (Vec::new(), Vec::new());
    let (mut known, mut bytes) = (BTreeSet::new(), 0);
    for about in abouts {
        let mix = mixed.videos.remove(&about.id);
        let mix =
            mix.ok_or_else(|| Unbuilt::failed(format!("aula mix has no video {}", about.id)))?;
        let snapshot = snapshots
            .remove(&about.id)
            .ok_or_else(|| Unbuilt::failed(format!("the snapshot has no video {}", about.id)))?;
        let (mut files, mut paths) = (BTreeMap::new(), BTreeMap::new());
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
            if name.contains('.') && known.insert(name.clone()) {
                bytes += size;
            }
            files.insert(name.clone(), StoredFile { size, kind: kind.to_owned() });
            paths.insert(name, path);
        }
        if bytes > LARGEST {
            let most = LARGEST / 1_000_000;
            return Err(refused(&format!("its clips and pictures have more than {most} MB")));
        }
        let picture = mix
            .thumbnail
            .ok_or_else(|| Unbuilt::failed(format!("aula mix has no picture of {}", about.id)))?;
        let said = serde_json::to_vec(&snapshot).map_err(io::Error::from)?;
        // `speech::check` refuses a video whose first narrator is not a prebuilt voice, and `starts::check` one with no
        // start for a chapter.
        let first = &mix.starts[&about.narrator];
        let chapters = snapshot.chapters.into_iter().zip(&first.chapters);
        let chapters = chapters.map(|(SnapshotChapter { id, heading, .. }, start)| SiteChapter {
            id,
            heading,
            start: *start,
        });
        let (chapters, seconds) = (chapters.collect(), first.end);
        let play = PlayFile { starts: mix.starts, player: mix.player, files };
        let played = serde_json::to_vec(&play).map_err(io::Error::from)?;
        let (text, play) = (hash(&said), hash(&played));
        let BuildVideo { id, link_id, title, description, narrator, prebuilt_voices, .. } = about;
        listed.push(SiteVideo {
            id,
            // `making::check_links` refuses a video with none.
            link_id: link_id.unwrap_or_default(),
            title,
            description,
            seconds,
            narrator,
            voices: prebuilt_voices,
            picture,
            chapters,
            text: text.clone(),
            play: play.clone(),
        });
        videos.push(NewVideo { text, play, said, played, files: paths });
    }
    Ok(Made { site: SiteFile { project, aula, site, videos: listed }, videos })
}

/// Sends each file that the bucket does not have, then the site file: its hash. A play file goes after the files that it
/// names, so when the bucket has it, the bucket has these files too.
async fn send(bucket: &Bucket, site: SiteFile, videos: Vec<NewVideo>) -> Result<String, Failure> {
    let (mut texts, mut plays, mut files) = (Vec::new(), Vec::new(), BTreeMap::new());
    let looked = stream::iter(videos.into_iter().map(async |video| {
        let has = bucket.has(&format!("{PLAYS}/{}", video.play)).await?;
        Ok::<_, Failure>((has, video))
    }));
    let looked: Vec<_> = looked.buffered(AT_ONCE).try_collect().await?;
    for (has, video) in looked {
        texts.push((format!("{TEXTS}/{}", video.text), Bytes::Read(video.said)));
        if !has {
            plays.push((format!("{PLAYS}/{}", video.play), Bytes::Read(video.played)));
            files
                .extend(video.files.into_iter().map(|(name, path)| (file(&name), Bytes::At(path))));
        }
    }
    send_new(bucket, files).await?;
    send_new(bucket, texts).await?;
    send_new(bucket, plays).await?;
    bucket.keep(SITES, serde_json::to_vec(&site)?).await
}

/// The bytes of an object.
enum Bytes {
    Read(Vec<u8>),
    /// They are in a file.
    At(PathBuf),
}

/// Sends each object, by its key, that the bucket does not have.
async fn send_new(
    bucket: &Bucket,
    objects: impl IntoIterator<Item = (String, Bytes)>,
) -> Result<(), Failure> {
    let objects = stream::iter(objects.into_iter().map(Ok));
    let sent = objects.try_for_each_concurrent(AT_ONCE, async |(key, bytes)| {
        if bucket.has(&key).await? {
            return Ok(());
        }
        match bytes {
            Bytes::Read(bytes) => bucket.put(&key, bytes.into()).await,
            Bytes::At(path) => bucket.put_file(&key, &path).await,
        }
    });
    sent.await
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_video_has_only_the_known_kinds_of_file() {
        for (name, kind) in [
            ("ab", Some("application/octet-stream")),
            ("ab.svg", Some("image/svg+xml")),
            ("ab.png", Some("image/png")),
            ("ab.mp4", Some("video/mp4")),
            ("ab.html", None),
            ("ab.js", None),
            ("ab.json", None),
            ("ab.svg.xml", None),
            ("ab.", None),
        ] {
            assert_eq!(kind_of(name), kind, "{name}");
        }
    }

    #[test]
    fn a_title_has_no_nul() {
        let refused = |title: &str| {
            let metadata = json!({
                "contract": 1, "aula": "1.9.0", "warnings": [], "times": { "check": 1, "site": 1 },
                "site": { "root": "video", "playlists": [] },
                "videos": [{
                    "id": "one", "title": title, "description": null, "chapters": 1,
                    "narrator": "nova", "prebuiltVoices": ["nova"],
                }],
                "language": "en", "cacheNumbers": {}, "cues": [],
                "snapshot": { "aula": "1.9.0", "videos": [] },
            });
            let refused = check_titles(&serde_json::from_value(metadata).unwrap()).err();
            refused.map(|refused| format!("{refused:?}")).unwrap_or_default()
        };
        assert_eq!(refused("One"), "");
        let nul = refused("One\0");
        assert!(nul.contains("the title of the video one has the character NUL"), "{nul}");
    }
}
