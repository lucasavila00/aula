//! The snapshot of a build: the hashes of what each chapter shows and says.

use aula_narration::script::{Cue, CueKind};
use aula_scene::{SceneView, binary};
use sha2::{Digest, Sha256};

use crate::run::json_text;
use crate::types::{
    ChapterBytes, ChapterCheck, CheckedItem, SnapshotBytes, SnapshotChapter, SnapshotVideo,
};

/// `bytes` in lowercase hexadecimal.
fn digest_hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        out.push(char::from(DIGITS[usize::from(byte >> 4)]));
        out.push(char::from(DIGITS[usize::from(byte & 0x0f)]));
    }
    out
}

/// Adds `bytes` to `hash`, with their length so that two lists of parts cannot collide.
fn hash_bytes(hash: &mut Sha256, bytes: &[u8]) {
    hash.update((bytes.len() as u64).to_le_bytes());
    hash.update(bytes);
}

fn hash_str(hash: &mut Sha256, text: &str) {
    hash_bytes(hash, text.as_bytes());
}

fn hash_opt_str(hash: &mut Sha256, text: Option<&str>) {
    match text {
        Some(text) => {
            hash.update([1]);
            hash_str(hash, text);
        }
        None => hash.update([0]),
    }
}

fn hash_u32(hash: &mut Sha256, n: u32) {
    hash.update(n.to_le_bytes());
}

fn hash_f64(hash: &mut Sha256, x: f64) {
    hash.update(x.to_bits().to_le_bytes());
}

fn hash_bool(hash: &mut Sha256, value: bool) {
    hash.update([u8::from(value)]);
}

/// Adds the narration script of a chapter to `hash`: each cue's words and timing, without its
/// source line (`place`).
fn hash_script(hash: &mut Sha256, cues: &[Cue]) {
    hash_u32(hash, cues.len() as u32);
    for cue in cues {
        hash.update([match cue.kind {
            CueKind::Title => 0,
            CueKind::Heading => 1,
            CueKind::Paragraph => 2,
        }]);
        hash_str(hash, &cue.text);
        hash_u32(hash, cue.words.len() as u32);
        for word in &cue.words {
            hash_str(hash, word);
        }
        hash_f64(hash, cue.pause);
        hash_u32(hash, cue.plain.len() as u32);
        for word in &cue.plain {
            hash_str(hash, word);
        }
        hash_u32(hash, cue.sentences.len() as u32);
        for sentence in &cue.sentences {
            hash_u32(hash, *sentence);
        }
        hash_f64(hash, cue.sentence_pause);
    }
}

/// The SHA-256 of each file, sorted and unique, added to `hash`.
fn hash_files(hash: &mut Sha256, files: &[Vec<u8>]) {
    let mut digests: Vec<[u8; 32]> =
        files.iter().map(|bytes| Sha256::digest(bytes).into()).collect();
    digests.sort_unstable();
    digests.dedup();
    hash_u32(hash, digests.len() as u32);
    for digest in digests {
        hash.update(digest);
    }
}

/// The fingerprint of a chapter: the SHA-256 of its scene, its narration script, the place of its
/// clips and the SHA-256 of each file that it shows (the pictures and the clips).
fn chapter_fingerprint(chapter: &SnapshotChapter, bytes: &ChapterBytes) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"chapter");
    hash_bytes(&mut hash, &bytes.scene);
    hash_script(&mut hash, &chapter.script);
    hash_u32(&mut hash, chapter.clips.len() as u32);
    for clip in &chapter.clips {
        hash_str(&mut hash, &clip.path);
        hash_opt_str(&mut hash, clip.image.as_deref());
        hash_u32(&mut hash, clip.at);
        hash_u32(&mut hash, clip.samples);
    }
    hash_files(&mut hash, &bytes.files);
    digest_hex(&hash.finalize())
}

/// The words of a paint in the data of a segment.
const PAINT_WORDS: u32 = (size_of::<aula_scene::scene::Paint>() / size_of::<f32>()) as u32;

/// The words of a view of the camera or of the zoomed camera in the data of a segment.
const VIEW_WORDS: u32 = (size_of::<aula_scene::scene::View>() / size_of::<f32>()) as u32;

/// Adds the picture of a scene to `hash`, without the times that come from the narration. The
/// number of the keys of a `keys` segment comes from the length of its play, so only its last shape
/// counts, and only the last place of a view that code moves.
fn hash_picture_scene(hash: &mut Sha256, scene: &[u8]) {
    let Ok(view) = SceneView::new(scene) else {
        hash_bytes(hash, scene);
        return;
    };
    let words = |hash: &mut Sha256, first: u32, count: u32| {
        for at in first..first + count {
            hash_u32(hash, view.word(at));
        }
    };
    hash_u32(hash, view.width());
    hash_u32(hash, view.height());
    for channel in view.background() {
        hash.update(channel.to_bits().to_le_bytes());
    }
    hash_u32(hash, view.layers() as u32);
    for index in 0..view.layers() {
        let layer = view.layer(index);
        hash_u32(hash, layer.flags);
        hash_u32(hash, layer.extra);
        hash_u32(hash, layer.parent);
        if layer.flags & binary::LOOP != 0 {
            // The length of a round is a number of the video, not a time of the narration.
            hash_f64(hash, view.clock(layer.extra).a);
        }
        hash_u32(hash, layer.segments);
        for at in 0..layer.segments {
            let segment = view.segment(layer.first + at);
            hash_u32(hash, segment.kind);
            hash_u32(hash, segment.clock);
            hash_u32(hash, segment.rate);
            if segment.kind == binary::kind::KEYS {
                let last = view.key(segment.data, view.word(segment.data) - 1);
                words(hash, last.outline, 3);
                words(hash, last.paint, PAINT_WORDS);
                continue;
            }
            // The data of an animation ends with its paints: two when it changes its paint.
            if let Some(paint) = binary::kind::paint_at(segment.kind) {
                let paints = match segment.kind {
                    binary::kind::TRANSFORM | binary::kind::MORPH | binary::kind::BORDER_FILL => 2,
                    _ => 1,
                };
                words(hash, segment.data, paint + paints * PAINT_WORDS);
            }
        }
    }
    let views = [view.camera_frame(), view.zoomed_frame()];
    views.iter().for_each(|&(_, count)| hash_u32(hash, count));
    for at in views.iter().flat_map(|&(first, count)| first..first + count) {
        let segment = view.segment(at);
        hash_u32(hash, segment.kind);
        hash_u32(hash, segment.clock);
        hash_u32(hash, segment.rate);
        let (data, words_of_views) = match segment.kind {
            binary::kind::VIEW_KEYS => {
                let last = view.word(segment.data) - 1;
                (view.view_key(segment.data, last).1, VIEW_WORDS)
            }
            binary::kind::VIEW_MOVE => (segment.data, 2 * VIEW_WORDS),
            _ => (segment.data, VIEW_WORDS),
        };
        words(hash, data, words_of_views);
    }
    // The first two keys give the ambient motion: a longer chapter only repeats them.
    for index in 0..view.ambient_motion_keys().min(2) {
        for value in view.ambient_motion_key(index).iter().skip(1) {
            hash_f64(hash, *value);
        }
    }
    hash_u32(hash, view.pictures() as u32);
    for index in 0..view.pictures() {
        let picture = view.picture(index);
        hash_u32(hash, picture.width);
        hash_u32(hash, picture.height);
        hash.update(picture.hash);
    }
    hash_u32(hash, view.clocks() as u32);
    for index in 0..view.clocks() as u32 {
        let clock = view.clock(index);
        hash_u32(hash, clock.parent);
        hash_u32(hash, clock.rate);
    }
    hash_u32(hash, view.outlines());
    for index in 0..view.outlines() {
        let at = view.outline(index);
        words(hash, at, view.outline_words(at));
    }
}

/// The picture hash of a chapter: the SHA-256 of its scene and of each file that it shows,
/// without the narration and without the times that come from the narration.
fn chapter_picture(scene: &[u8], files: &[Vec<u8>]) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"picture");
    hash_picture_scene(&mut hash, scene);
    hash_files(&mut hash, files);
    digest_hex(&hash.finalize())
}

/// The head of a video: the SHA-256 of its manifest data (its title, description, narrator,
/// language, notice, captions and music), the scene and the narration script of its title card and
/// the scene of its thumbnail.
fn head_fingerprint(v: &SnapshotVideo, bytes: &SnapshotBytes) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"head");
    hash_str(&mut hash, &v.checked.title);
    hash_opt_str(&mut hash, v.description.as_deref());
    hash_str(&mut hash, &v.look.narrator);
    hash_str(&mut hash, v.language.tag());
    hash_opt_str(&mut hash, v.look.notice.as_deref());
    hash_bool(&mut hash, v.look.captions.on);
    hash.update([v.look.captions.size as u8, v.look.captions.colors as u8]);
    match &v.look.music {
        Some(music) => {
            hash.update([1]);
            hash_str(&mut hash, &music.track);
            hash_str(&mut hash, &music.seed);
        }
        None => hash.update([0]),
    }
    hash_bytes(&mut hash, &bytes.title_card);
    hash_script(&mut hash, &v.title_script);
    hash_bytes(&mut hash, &bytes.thumbnail);
    digest_hex(&hash.finalize())
}

/// One item of a snapshot. It has no source line, no finding and no note. A snapshot is only of a check with no
/// error, so each chapter is drawn: it has its length, and each of its items has its time.
fn snapshot_item(item: &CheckedItem) -> aula_contract::SnapshotItem {
    aula_contract::SnapshotItem {
        kind: item.kind,
        seconds: item.seconds.expect("the item of a drawn chapter has a time"),
        text: item.text.clone(),
        timing: item.timing.clone().filter(|timing| !timing.is_empty()),
    }
}

/// One chapter of a snapshot. Its id is the `name` of the checked chapter.
fn snapshot_chapter(
    c: &ChapterCheck,
    chapter: &SnapshotChapter,
    bytes: &ChapterBytes,
) -> aula_contract::SnapshotChapter {
    aula_contract::SnapshotChapter {
        id: c.name.clone(),
        heading: c.heading.clone(),
        fingerprint: chapter_fingerprint(chapter, bytes),
        picture: chapter_picture(&bytes.scene, &bytes.files),
        seconds: c.seconds.expect("a drawn chapter has a length"),
        items: c.items.iter().map(snapshot_item).collect(),
    }
}

/// One video of a snapshot.
fn snapshot_video((v, bytes): &(SnapshotVideo, SnapshotBytes)) -> aula_contract::SnapshotVideo {
    let chapters = v.checked.chapters.iter().zip(&v.chapters).zip(&bytes.chapters);
    aula_contract::SnapshotVideo {
        id: v.checked.name.clone(),
        title: v.checked.title.clone(),
        head: head_fingerprint(v, bytes),
        chapters: chapters
            .map(|((c, chapter), bytes)| snapshot_chapter(c, chapter, bytes))
            .collect(),
    }
}

/// The JSON of the snapshot of `videos`, made by aula version `aula`.
#[must_use]
pub fn snapshot(aula: &str, videos: &[(SnapshotVideo, SnapshotBytes)]) -> String {
    let videos = videos.iter().map(snapshot_video).collect();
    json_text(&aula_contract::Snapshot { aula: aula.to_string(), videos })
}
