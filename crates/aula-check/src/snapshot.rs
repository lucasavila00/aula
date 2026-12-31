//! The snapshot of a build: the hashes of what each chapter shows and says.

use std::collections::HashMap;

use aula_contract::{SiteSettings, SnapshotChapter, SnapshotItem, SnapshotVideo, ThemeCaptions};
use aula_mobject::rate::TABLE;
use aula_narration::script::Cue;
use aula_scene::binary::{LayerRef, SegmentRef};
use aula_scene::scene::{Paint, RATE_TABLE, View};
use aula_scene::{SceneView, binary};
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
        // `ipa` comes from `words`.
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

/// The words of a paint in the data of a segment.
const PAINT_WORDS: u32 = (size_of::<Paint>() / size_of::<f32>()) as u32;

/// The words of a view of the camera or of the zoomed camera in the data of a segment.
const VIEW_WORDS: u32 = (size_of::<View>() / size_of::<f32>()) as u32;

/// The items of a scene that the hash has seen: each has a number, from 0 in the order of its first use. So an item that only
/// a skipped layer uses does not change the number of another one.
#[derive(Default)]
struct Seen {
    items: Vec<u32>,
    numbers: HashMap<u32, u32>,
}

impl Seen {
    fn number(&mut self, item: u32) -> u32 {
        *self.numbers.entry(item).or_insert_with(|| {
            self.items.push(item);
            self.items.len() as u32 - 1
        })
    }
}

/// What a hash of a scene has.
#[derive(Clone, Copy, PartialEq)]
enum With {
    /// The picture without the times that come from the narration. The number of the keys of a `keys` segment comes from the
    /// length of its play, so only its last shape counts, and only the last place of a view that code moves.
    Picture,
    /// All that the scene has.
    Times,
}

/// The hash of a scene, layer by layer.
struct SceneHash<'a> {
    hash: &'a mut Sha256,
    view: SceneView<'a>,
    with: With,
    outlines: Seen,
    clocks: Seen,
    rates: Seen,
}

impl SceneHash<'_> {
    fn words(&mut self, first: u32, count: u32) {
        for at in first..first + count {
            hash_u32(self.hash, self.view.word(at));
        }
    }

    /// A time, or a length that comes from the narration.
    fn time(&mut self, time: f64) {
        if self.with == With::Times {
            hash_f64(self.hash, time);
        }
    }

    /// The outline and the place of its first point, at word `at`.
    fn placed(&mut self, at: u32) {
        let number = self.outlines.number(self.view.word(at));
        hash_u32(self.hash, number);
        self.words(at + 1, 2);
    }

    fn rate(&mut self, rate: u32) {
        // The number of a table is that of its place in the scene.
        let known =
            if rate & RATE_TABLE == 0 { rate } else { RATE_TABLE | self.rates.number(rate) };
        hash_u32(self.hash, known);
    }

    fn clock(&mut self, clock: u32) {
        let known = if clock == binary::TIME { clock } else { self.clocks.number(clock) };
        hash_u32(self.hash, known);
    }

    /// The clock of an animation.
    fn timing(&mut self, segment: &SegmentRef) {
        self.clock(segment.clock);
        self.rate(segment.rate);
        self.time(segment.a);
        self.time(segment.b);
    }

    fn segment(&mut self, segment: &SegmentRef) {
        use binary::kind;
        let view = self.view;
        hash_u32(self.hash, segment.kind);
        self.time(segment.from);
        if segment.kind != kind::HOLD {
            self.timing(segment);
        }
        let data = segment.data;
        match segment.kind {
            kind::KEYS => {
                let count = self.view.word(data);
                let first = if self.with == With::Times { 0 } else { count - 1 };
                for key in (first..count).map(|at| view.key(data, at)) {
                    self.time(key.at);
                    self.time(f64::from(u8::from(key.step)));
                    self.placed(key.outline);
                    self.words(key.paint, PAINT_WORDS);
                }
            }
            kind::TRANSFORM => {
                let number = self.outlines.number(self.view.word(data));
                hash_u32(self.hash, number);
                self.words(data + 1, 12 + 2 * PAINT_WORDS);
            }
            kind::MORPH => {
                self.placed(data);
                self.placed(data + 3);
                self.words(data + 6, 1 + 2 * PAINT_WORDS);
            }
            kind::ALONG => {
                self.placed(data);
                self.placed(data + 3);
                self.words(data + 6, 2 + PAINT_WORDS);
            }
            kind::PARTIAL => {
                self.placed(data);
                self.words(data + 3, 2 + PAINT_WORDS);
            }
            kind::BORDER_FILL => {
                self.placed(data);
                self.words(data + 3, 2 * PAINT_WORDS);
            }
            _ => {
                self.placed(data);
                self.words(data + 3, PAINT_WORDS);
            }
        }
    }

    fn layer(&mut self, layer: &LayerRef, layers: &mut Seen) {
        hash_u32(self.hash, layer.flags);
        self.time(layer.start);
        self.time(layer.stop);
        if layer.flags & binary::LOOP == 0 {
            hash_u32(self.hash, layer.extra);
        } else {
            self.clock(layer.extra);
            // The length of a round is a number of the video, not a time of the narration.
            hash_f64(self.hash, self.view.clock(layer.extra).a);
        }
        let parent = layer.parent;
        let parent = if parent == binary::NO_LOOP { parent } else { layers.number(parent) };
        hash_u32(self.hash, parent);
        hash_u32(self.hash, layer.segments);
        for at in 0..layer.segments {
            self.segment(&self.view.segment(layer.first + at));
        }
    }

    /// The camera frame and the small frame of the zoomed camera.
    fn views(&mut self) {
        let view = self.view;
        let views = [view.camera_frame(), view.zoomed_frame()];
        views.iter().for_each(|&(_, count)| hash_u32(self.hash, count));
        for at in views.iter().flat_map(|&(first, count)| first..first + count) {
            let segment = self.view.segment(at);
            let data = segment.data;
            hash_u32(self.hash, segment.kind);
            self.time(segment.from);
            if segment.kind != binary::kind::VIEW_HOLD {
                self.timing(&segment);
            }
            match segment.kind {
                binary::kind::VIEW_KEYS => {
                    let count = self.view.word(data);
                    let first = if self.with == With::Times { 0 } else { count - 1 };
                    for (at, words) in (first..count).map(|key| view.view_key(data, key)) {
                        self.time(at);
                        self.words(words, VIEW_WORDS);
                    }
                }
                binary::kind::VIEW_MOVE => self.words(data, 2 * VIEW_WORDS),
                _ => self.words(data, VIEW_WORDS),
            }
        }
    }

    /// The clocks, the rates and the outlines that the layers and the views use.
    fn used(&mut self) {
        let mut at = 0;
        // The parent of a clock can be the next one that the hash sees.
        while let Some(&clock) = self.clocks.items.get(at) {
            let clock = self.view.clock(clock);
            self.clock(clock.parent);
            self.rate(clock.rate);
            self.time(clock.a);
            self.time(clock.b);
            at += 1;
        }
        for rate in std::mem::take(&mut self.rates.items) {
            let first = self.view.rate_table(rate & !RATE_TABLE);
            self.words(first, TABLE as u32);
        }
        for outline in std::mem::take(&mut self.outlines.items) {
            let first = self.view.outline(outline);
            self.words(first, self.view.outline_words(first));
        }
    }
}

/// Adds the scene `scene` to `hash`, with only the layers that `has` takes.
fn hash_scene(hash: &mut Sha256, scene: &[u8], with: With, has: impl Fn(&LayerRef) -> bool) {
    let Ok(view) = SceneView::new(scene) else {
        hash_bytes(hash, scene);
        return;
    };
    hash_u32(hash, view.width());
    hash_u32(hash, view.height());
    for channel in view.background() {
        hash.update(channel.to_bits().to_le_bytes());
    }
    let (outlines, clocks, rates) = Default::default();
    let mut of = SceneHash { hash, view, with, outlines, clocks, rates };
    of.time(view.seconds());
    of.time(view.end_fade());
    let shown = (0..view.layers()).filter(|&at| has(&view.layer(at)));
    let shown: Vec<_> = shown.collect();
    hash_u32(of.hash, shown.len() as u32);
    let mut loops = Seen::default();
    for at in shown {
        let layer = view.layer(at);
        if layer.flags & binary::LOOP != 0 {
            loops.number(at as u32);
        }
        of.layer(&layer, &mut loops);
    }
    of.views();
    // The first two keys give the ambient motion: a longer chapter only repeats them.
    let keys = view.ambient_motion_keys();
    for index in 0..if with == With::Times { keys } else { keys.min(2) } {
        let [at, place @ ..] = view.ambient_motion_key(index);
        of.time(at);
        place.iter().for_each(|value| hash_f64(of.hash, *value));
    }
    hash_u32(of.hash, view.pictures() as u32);
    for index in 0..view.pictures() {
        let picture = view.picture(index);
        hash_u32(of.hash, picture.width);
        hash_u32(of.hash, picture.height);
        of.hash.update(picture.hash);
    }
    of.used();
}

/// Adds a scene that starts with the card of the project to `hash`. The first move starts at `first_move` (in seconds).
///
/// The default card has the number and the heading of the chapter, which a build has apart: with `card`, the scene of the
/// default card with the text of an example, that scene takes the place of the layers of the card. They are the ones that
/// start before the first move. The notice also starts there, and it is in screen space.
fn hash_carded(hash: &mut Sha256, scene: &[u8], card: Option<&[u8]>, first_move: f64, with: With) {
    let Some(card) = card else {
        hash_scene(hash, scene, with, |_| true);
        return;
    };
    hash_scene(hash, card, with, |_| true);
    // The card ends a second after its last layer starts, so half a frame is far from the two.
    let first_move = first_move - 0.5 / FPS;
    hash_scene(hash, scene, with, |layer| {
        layer.start >= first_move || layer.flags & binary::FIXED_IN_FRAME != 0
    });
}

/// The picture hash of a chapter: the SHA-256 of its scene and of each of its clips, without the
/// narration and without the times that come from the narration.
fn chapter_picture(chapter: &DrawnChapter, clips: &[ClipHash], card: Option<&[u8]>) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"picture");
    hash_carded(&mut hash, &chapter.scene, card, chapter.first_move, With::Picture);
    hash_clips(&mut hash, clips);
    format!("{:x}", hash.finalize())
}

/// The fingerprint of a chapter: the SHA-256 of its scene, its narration script, and the place and the SHA-256 of each of
/// its clips.
fn chapter_fingerprint(chapter: &DrawnChapter, clips: &[ClipHash], card: Option<&[u8]>) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"chapter");
    hash_carded(&mut hash, &chapter.scene, card, chapter.first_move, With::Times);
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
            hash_carded(hash, &v.title_card, card, f64::MAX, With::Picture);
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
