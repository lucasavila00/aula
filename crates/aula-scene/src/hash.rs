//! The hash of a scene: two scenes that show the same have the same hash, also when the numbers of their outlines, clocks and
//! rate tables are not the same.

use std::collections::HashMap;

use aula_mobject::rate::TABLE;
use sha2::{Digest, Sha256};

use crate::binary::{self, LayerRef, SceneView, SegmentRef};
use crate::scene::{Paint, RATE_TABLE, View};

/// What the hash of a scene has.
#[derive(Clone, Copy, PartialEq)]
pub enum Hashed {
    /// The picture without the times that come from the narration. The number of the keys of a `keys` segment comes from the
    /// length of its play, so only its last shape counts, and only the last place of a view that code moves.
    Picture,
    /// All that the scene has.
    All,
}

/// Adds the scene file `scene` to `hash`. With `from`, only the layers that start at this second or later, and those in
/// screen space. Bytes that are no scene of this build are hashed as they are, with their length.
pub fn hash_scene(hash: &mut Sha256, scene: &[u8], what: Hashed, from: Option<f64>) {
    let Ok(view) = SceneView::new(scene) else {
        hash.update((scene.len() as u64).to_le_bytes());
        hash.update(scene);
        return;
    };
    hash_u32(hash, view.width());
    hash_u32(hash, view.height());
    for channel in view.background() {
        hash.update(channel.to_bits().to_le_bytes());
    }
    let (outlines, clocks, rates) = Default::default();
    let mut of = SceneHash { hash, view, what, outlines, clocks, rates };
    of.time(view.seconds());
    of.time(view.end_fade());
    let shown = (0..view.layers()).filter(|&at| {
        let layer = view.layer(at);
        from.is_none_or(|from| layer.start >= from) || layer.flags & binary::FIXED_IN_FRAME != 0
    });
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
    for index in 0..if what == Hashed::All { keys } else { keys.min(2) } {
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

/// Adds `n` to `hash`.
pub fn hash_u32(hash: &mut Sha256, n: u32) {
    hash.update(n.to_le_bytes());
}

/// Adds the bits of `x` to `hash`.
pub fn hash_f64(hash: &mut Sha256, x: f64) {
    hash.update(x.to_bits().to_le_bytes());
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

/// The hash of a scene, layer by layer.
struct SceneHash<'a> {
    hash: &'a mut Sha256,
    view: SceneView<'a>,
    what: Hashed,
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
        if self.what == Hashed::All {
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
                let first = if self.what == Hashed::All { 0 } else { count - 1 };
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
            kind::HOLD => {
                self.placed(data);
                self.words(data + 3, PAINT_WORDS);
            }
            other => panic!("the hash of a scene has no code for a segment of kind {other}"),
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
                    let first = if self.what == Hashed::All { 0 } else { count - 1 };
                    for (at, words) in (first..count).map(|key| view.view_key(data, key)) {
                        self.time(at);
                        self.words(words, VIEW_WORDS);
                    }
                }
                binary::kind::VIEW_MOVE => self.words(data, 2 * VIEW_WORDS),
                binary::kind::VIEW_HOLD => self.words(data, VIEW_WORDS),
                other => panic!("the hash of a scene has no code for a view of kind {other}"),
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
