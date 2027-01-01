//! The snapshot of a build: the hashes of what each chapter shows and says.

use aula_contract::{SiteSettings, SnapshotChapter, SnapshotItem, SnapshotVideo, ThemeCaptions};
use aula_narration::script::Cue;
use aula_scene::hash::{Hashed, hash_scene};
use aula_script::narration::Kind;
use aula_timing::FPS;
use aula_timing::timeline::Clip;
use sha2::{Digest, Sha256};

use crate::types::{
    ChapterCheck, CheckedItem, CheckedSnapshot, ClipHash, DrawnChapter, ExampleCard, MusicPick,
};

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

/// Adds the captions of a video to `hash`.
fn hash_captions(hash: &mut Sha256, captions: ThemeCaptions) {
    hash_bool(hash, captions.on);
    hash.update([captions.size as u8, captions.colors as u8]);
}

/// Adds the music of a video to `hash`.
fn hash_music(hash: &mut Sha256, music: Option<&MusicPick>) {
    match music {
        Some(music) => {
            hash.update([1]);
            hash_str(hash, &music.track);
            hash_str(hash, &music.seed);
        }
        None => hash.update([0]),
    }
}

/// Adds the narration script of a chapter to `hash`: each cue's words and timing, without its
/// source line (`place`).
fn hash_script(hash: &mut Sha256, cues: &[Cue]) {
    hash_u32(hash, cues.len() as u32);
    for cue in cues {
        hash.update([match cue.kind {
            Kind::Title => 0,
            Kind::Heading => 1,
            Kind::Paragraph => 2,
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
        // `ipa` comes from `words`, and a cue that is not `spoken` has none.
        hash_u32(hash, cue.sentences.len() as u32);
        for sentence in &cue.sentences {
            hash_u32(hash, *sentence);
        }
        hash_f64(hash, cue.sentence_pause);
    }
}

/// Adds the SHA-256 of the file of each clip, and of its picture, to `hash`. The scene has the SHA-256 of its own pictures.
fn hash_clips(hash: &mut Sha256, clips: &[ClipHash]) {
    hash_u32(hash, clips.len() as u32);
    for ClipHash { file, image } in clips {
        hash.update(file);
        hash_bool(hash, image.is_some());
        hash.update(image.as_ref().map_or(&[][..], |image| image));
    }
}

/// Adds a scene that starts with the card of the project to `hash`. The first move starts at `first_move` (in seconds).
///
/// The default card has the number and the heading of the chapter, which a build has apart: with `card`, the scene of the
/// default card with the text of an example, that scene takes the place of the layers of the card. They are the ones that
/// start before the first move. The notice also starts there, and it is in screen space.
fn hash_carded(
    hash: &mut Sha256,
    scene: &[u8],
    card: Option<&[u8]>,
    first_move: f64,
    what: Hashed,
) {
    let Some(card) = card else {
        hash_scene(hash, scene, what, None);
        return;
    };
    hash_scene(hash, card, what, None);
    // The card ends a second after its last layer starts, so half a frame is far from the two.
    hash_scene(hash, scene, what, Some(first_move - 0.5 / FPS));
}

/// The picture hash of a chapter: the SHA-256 of its scene and of each of its clips, without the
/// narration and without the times that come from the narration.
fn chapter_picture(chapter: &DrawnChapter, clips: &[ClipHash], card: Option<&[u8]>) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"picture");
    hash_carded(&mut hash, &chapter.scene, card, chapter.first_move, Hashed::Picture);
    hash_clips(&mut hash, clips);
    format!("{:x}", hash.finalize())
}

/// The fingerprint of a chapter: the SHA-256 of its scene, its narration script, and the place and the SHA-256 of each of
/// its clips.
fn chapter_fingerprint(chapter: &DrawnChapter, clips: &[ClipHash], card: Option<&[u8]>) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"chapter");
    hash_carded(&mut hash, &chapter.scene, card, chapter.first_move, Hashed::All);
    hash_script(&mut hash, &chapter.script);
    hash_u32(&mut hash, chapter.clips.len() as u32);
    for clip in &chapter.clips {
        hash_u32(&mut hash, clip.at as u32);
        hash_u32(&mut hash, clip.samples as u32);
    }
    hash_clips(&mut hash, clips);
    format!("{:x}", hash.finalize())
}

/// The head of a video: the SHA-256 of its manifest data (its title, description, narrator,
/// language, notice, captions and music), the scene and the narration script of its title card and
/// the scene of its thumbnail.
fn head_fingerprint(v: &CheckedSnapshot, thumbnail: &[u8]) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"head");
    hash_str(&mut hash, &v.checked.title);
    hash_opt_str(&mut hash, v.description.as_deref());
    hash_str(&mut hash, &v.look.narrator);
    hash_str(&mut hash, v.language.tag());
    hash_opt_str(&mut hash, v.look.notice.as_deref());
    hash_captions(&mut hash, v.look.captions);
    hash_music(&mut hash, v.look.music.as_ref());
    hash_bytes(&mut hash, &v.title_card);
    hash_script(&mut hash, &v.title_script);
    hash_bytes(&mut hash, thumbnail);
    format!("{:x}", hash.finalize())
}

/// The hash of each setting of a video. The title is not one: the hash of the default title card does not have it.
fn settings(v: &CheckedSnapshot, card: Option<&[u8]>) -> SiteSettings {
    let hash_of = |add: &dyn Fn(&mut Sha256)| {
        let mut hash = Sha256::new();
        add(&mut hash);
        format!("{:x}", hash.finalize())
    };
    SiteSettings {
        // The title card has no move.
        title_card: hash_of(&|hash| {
            hash_carded(hash, &v.title_card, card, f64::MAX, Hashed::Picture);
        }),
        music: hash_of(&|hash| hash_music(hash, v.look.music.as_ref())),
        captions: hash_of(&|hash| hash_captions(hash, v.look.captions)),
    }
}

/// One item of a snapshot. It has no source line, no time, no finding and no note.
fn snapshot_item(item: &CheckedItem) -> SnapshotItem {
    SnapshotItem { kind: item.kind, text: item.text.clone() }
}

/// One chapter of a snapshot. Its id is the `name` of the checked chapter.
fn snapshot_chapter(
    c: &ChapterCheck,
    chapter: &DrawnChapter,
    clips: &[ClipHash],
    card: Option<&[u8]>,
) -> SnapshotChapter {
    SnapshotChapter {
        id: c.name.clone(),
        heading: c.heading.clone(),
        fingerprint: chapter_fingerprint(chapter, clips, card),
        picture: chapter_picture(chapter, clips, card),
        items: c.items.iter().map(snapshot_item).collect(),
    }
}

impl CheckedSnapshot {
    /// The clips of each chapter. The caller hashes their files for [`finish`](Self::finish).
    pub fn clips(&self) -> impl Iterator<Item = &[Clip]> {
        self.chapters.iter().map(|chapter| &*chapter.clips)
    }

    /// What the video says and shows, and the hash of each of its settings. `thumbnail` is the scene of its thumbnail, `card`
    /// has the scenes of the default card when the video has no card of its own, and `hashes` has those of [`clips`](Self::clips).
    #[must_use]
    pub fn finish(
        &self,
        thumbnail: &[u8],
        card: Option<&ExampleCard>,
        hashes: &[Vec<ClipHash>],
    ) -> (SnapshotVideo, SiteSettings) {
        let chapters = self.checked.chapters.iter().zip(&self.chapters).zip(hashes);
        let of_chapter = card.map(|card| &*card.chapter);
        let video = SnapshotVideo {
            id: self.checked.local_id.clone(),
            title: self.checked.title.clone(),
            head: head_fingerprint(self, thumbnail),
            chapters: chapters
                .map(|((c, chapter), clips)| snapshot_chapter(c, chapter, clips, of_chapter))
                .collect(),
        };
        (video, settings(self, card.map(|card| &*card.title)))
    }
}
