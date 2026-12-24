//! The size of the scene of a chapter after gzip, and what each line of the chapter puts in it:
//! `aula check` stops at a scene over [`SCENE_BYTES`], and the rule `heavy-object` of
//! `@beff/aula-method` reads the lines.

use std::collections::BTreeMap;
use std::io::Write;

use aula_mobject::limits::{Breach, grouped};
use aula_stage::Place;
use flate2::{Compression, write::GzEncoder};

use crate::binary::layer_bytes;
use crate::record::Recording;
use crate::scene::{Content, Kind, Layer, Segment};

/// The most bytes of the scene of a chapter after gzip: a viewer downloads it before the chapter
/// plays.
pub const SCENE_BYTES: usize = 1_000_000;

/// `bytes` with gzip: the form of a scene file.
pub fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut out = GzEncoder::new(Vec::new(), Compression::default());
    // A `Vec` takes each write.
    out.write_all(bytes).expect("gzip to memory");
    out.finish().expect("gzip to memory")
}

/// `bytes` as KB, with a space between the groups of three digits.
fn kb(bytes: usize) -> String {
    format!("{} KB", grouped(bytes.div_ceil(1000)))
}

/// `n` of `thing`, with an `s` when `n` is not 1.
fn count(n: usize, thing: &str) -> String {
    format!("{} {thing}{}", grouped(n), if n == 1 { "" } else { "s" })
}

/// The size of a scene (the module doc).
#[derive(Clone, Debug, PartialEq)]
pub struct Weight {
    /// The bytes of the scene after gzip.
    pub bytes: usize,
    /// The lines that show objects, the largest first.
    pub lines: Vec<LineWeight>,
}

/// What the objects that one line of the chapter shows put in the scene.
#[derive(Clone, Debug, PartialEq)]
pub struct LineWeight {
    /// The line of the call that first showed the objects.
    pub place: Place,
    /// Their bytes after gzip.
    pub bytes: usize,
    /// What takes the most of these bytes.
    pub cause: String,
    /// The fix of the cause.
    pub fix: &'static str,
}

impl Weight {
    /// The error of a scene over [`SCENE_BYTES`], at its largest line.
    pub fn over(&self) -> Option<(Option<Place>, Breach)> {
        if self.bytes <= SCENE_BYTES {
            return None;
        }
        let head = format!(
            "the scene of this chapter takes {} after gzip, and the limit is {}",
            kb(self.bytes),
            kb(SCENE_BYTES)
        );
        let line = self.lines.first();
        let breach = Breach {
            message: match line {
                Some(l) => {
                    format!("{head}. The objects of this line take {}: {}", kb(l.bytes), l.cause)
                }
                None => head,
            },
            hint: line.map_or(FEWER_POINTS, |l| l.fix),
            code: "limit-scene",
        };
        Some((line.map(|l| l.place.clone()), breach))
    }
}

const DECLARED_MOVE: &str = "animate it with a move that the engine can describe, as m.Transform(curve, end) or curve.animate: the scene then keeps a start and an end, not each frame";
const FEWER_POINTS: &str =
    "draw fewer points: the frame is 854 pixels wide, and more points than pixels do not show";
const ONE_GROUP: &str = "move the objects with one animation of their group, as group.animate.shift(…): the scene then keeps a start and an end, not each frame";

/// What the objects of one line put in the scene, by its cause.
#[derive(Default)]
struct Line {
    /// The outlines that code drew again on a frame.
    again: Vec<u8>,
    /// The other outlines.
    once: Vec<u8>,
    /// The segments and the keys.
    moves: Vec<u8>,
    objects: usize,
    /// The most frames on which an object was drawn again, and the most curves of its outline.
    frames: usize,
    curves_again: usize,
    /// The objects that show on one frame only: code made them again on each frame.
    flashes: usize,
    curves_once: usize,
}

impl Line {
    fn weight(self, place: Place) -> LineWeight {
        let [again, once, moves] = [&self.again, &self.once, &self.moves]
            .map(|b| if b.is_empty() { 0 } else { gzip(b).len() });
        let (cause, fix) = if again >= once && again >= moves {
            let frames = self.frames.max(self.flashes);
            let cause = format!(
                "the scene keeps an outline of {} on {}",
                count(self.curves_again, "curve"),
                count(frames, "frame")
            );
            (cause, DECLARED_MOVE)
        } else if once >= moves {
            let cause = format!(
                "the outlines of {} have {}",
                count(self.objects, "object"),
                count(self.curves_once, "curve")
            );
            (cause, FEWER_POINTS)
        } else {
            let cause = format!(
                "the scene keeps the moves of {}, each one alone",
                count(self.objects, "object")
            );
            (cause, ONE_GROUP)
        };
        LineWeight { place, bytes: again + once + moves, cause, fix }
    }
}

/// The outlines of segment `s`.
fn outlines(s: &Segment) -> Vec<u32> {
    match &s.kind {
        Kind::Hold { outline, .. }
        | Kind::Partial { outline, .. }
        | Kind::BorderFill { outline, .. } => vec![outline.outline],
        Kind::Transform { outline, .. } => vec![*outline],
        Kind::Morph { ends, .. } => ends.iter().map(|p| p.outline).collect(),
        Kind::Along { outline, route, .. } => vec![outline.outline, route.outline],
        Kind::Raw(raw) => raw.outlines.iter().map(|p| p.outline).collect(),
    }
}

/// Whether code drew the shape of segment `s` of `layer` again: the recorder saw more than one
/// outline, or the object was new on its one frame.
fn drawn_again(layer: &Layer, s: &Segment) -> bool {
    match &s.kind {
        Kind::Raw(raw) => raw.outlines.len() > 1 || layer.stop - layer.start == 1,
        _ => false,
    }
}

impl Recording {
    /// The size of the scene of the recording, with `background` behind everything.
    pub fn weigh(&self, background: [f64; 3]) -> Weight {
        let bytes = gzip(&self.scene_bytes(background)).len();
        let (layers, _, pool) = self.layers();
        let mut lines: BTreeMap<u32, Line> = BTreeMap::new();
        // An outline is in the scene one time: the first object that has it pays for it.
        let mut paid = vec![false; pool.len()];
        for (layer, leaf, ..) in &layers {
            let line = lines.entry(self.place_of[leaf]).or_default();
            line.objects += 1;
            layer_bytes(layer, &mut line.moves);
            let Content::Shape(shape) = &layer.content else { continue };
            for s in &shape.segments {
                let again = drawn_again(layer, s);
                let mut frames = 0;
                for id in outlines(s) {
                    if std::mem::replace(&mut paid[id as usize], true) {
                        continue;
                    }
                    let (words, curves) = pool.words_of(id);
                    let to = if again { &mut line.again } else { &mut line.once };
                    to.extend(words.iter().flat_map(|w| w.to_le_bytes()));
                    if again {
                        frames += 1;
                        line.curves_again = line.curves_again.max(curves);
                    } else {
                        line.curves_once += curves;
                    }
                }
                line.frames = line.frames.max(frames);
                line.flashes += usize::from(again && layer.stop - layer.start == 1);
            }
        }
        let mut lines: Vec<LineWeight> = lines
            .into_iter()
            .map(|(place, line)| line.weight(self.places[place as usize].clone()))
            .collect();
        lines.sort_by_key(|l| std::cmp::Reverse(l.bytes));
        Weight { bytes, lines }
    }
}
