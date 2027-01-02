//! The size of a scene after gzip, and what each line of the chapter puts in it: the end of each
//! chapter gives an error for a scene over [`SCENE_BYTES`], and the rule `heavy-object` of
//! `@beff/aula-method` reads the lines.

use std::collections::BTreeMap;
use std::io::{self, Read, Write};

use aula_diagnostic::{Location, MEGABYTE, file_size, plural};
use aula_mobject::limits::Breach;
use flate2::{Compression, read::GzDecoder, write::GzEncoder};

use crate::binary::layer_bytes;
use crate::record::Recording;
use crate::scene::{Segment, SegmentKind};

/// The most bytes of a scene after gzip: a viewer downloads it before the chapter plays.
const SCENE_BYTES: usize = MEGABYTE as usize;

/// `bytes` with gzip: the form of a scene file.
pub fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut out = GzEncoder::new(Vec::new(), Compression::default());
    // A `Vec` takes each write.
    out.write_all(bytes).expect("gzip to memory");
    out.finish().expect("gzip to memory")
}

/// The bytes of the scene file `file`, before [`gzip`].
///
/// # Errors
///
/// It is not a file of [`gzip`].
pub fn gunzip(file: &[u8]) -> io::Result<Vec<u8>> {
    let mut out = Vec::new();
    GzDecoder::new(file).read_to_end(&mut out)?;
    Ok(out)
}

/// The size of a scene (the module doc).
#[derive(Clone, Debug, PartialEq)]
pub struct Weight {
    /// The bytes of the scene after gzip.
    pub bytes: usize,
    /// The most that a scene can have, for a person: `1.0 MB`.
    pub limit: String,
    /// The lines that show objects, the largest first.
    pub lines: Vec<LineWeight>,
}

/// What the objects that one line of the chapter shows put in the scene.
#[derive(Clone, Debug, PartialEq)]
pub struct LineWeight {
    /// The line of the call that first showed the objects.
    pub place: Location,
    /// Their bytes after gzip.
    pub bytes: usize,
    /// These bytes for a person: `400 KB`.
    pub size: String,
    /// What takes the most of these bytes.
    pub cause: String,
    /// The fix of the cause.
    pub fix: &'static str,
}

impl Weight {
    /// The error of a scene over `SCENE_BYTES`, at its largest line.
    pub fn over(&self) -> Option<(Option<Location>, Breach)> {
        if self.bytes <= SCENE_BYTES {
            return None;
        }
        let head = format!(
            "this scene takes {} after gzip, and the limit is {}",
            file_size(self.bytes as u64),
            self.limit
        );
        let line = self.lines.first();
        let breach = Breach {
            message: match line {
                Some(l) => {
                    format!("{head}. The objects of this line take {}: {}", l.size, l.cause)
                }
                None => head,
            },
            hint: line.map_or(FEWER_POINTS, |l| l.fix),
            code: "limit-scene",
        };
        Some((line.map(|l| l.place.clone()), breach))
    }
}

const DRAWN_AGAIN: &str = "draw a curve with a larger step, as `xRange: [0, 6, 0.05]`, or animate the object with a move that the engine can describe, as m.Transform(curve, end) or curve.animate: the scene then keeps a start and an end";
const FEWER_POINTS: &str = "draw fewer points: the frame is 854 pixels wide, and more points than pixels do not show. For a curve, give a larger step, as `xRange: [0, 6, 0.05]`";
const ONE_GROUP: &str = "move the objects with one animation of their group, as group.animate.shift(…): the scene then keeps a start and an end";

/// What the objects of one line put in the scene, by its cause.
#[derive(Default)]
struct Line {
    /// The outlines of the key shapes of the objects that code draws again.
    again: Vec<u8>,
    /// The other outlines.
    once: Vec<u8>,
    /// The segments and the keys.
    moves: Vec<u8>,
    objects: usize,
    /// The most key shapes of an object, and the most curves of its outline.
    shapes: usize,
    curves_again: usize,
    /// The objects that show on one frame only: code made them again on each frame.
    flashes: usize,
    curves_once: usize,
}

impl Line {
    fn weight(self, place: Location) -> LineWeight {
        let [again, once, moves] = [&self.again, &self.once, &self.moves]
            .map(|b| if b.is_empty() { 0 } else { gzip(b).len() });
        let (cause, fix) = if again >= once && again >= moves {
            let cause = format!(
                "code draws an outline of {} again, and the scene keeps {} of it",
                plural(self.curves_again, "curve", "curves"),
                plural(self.shapes.max(self.flashes), "shape", "shapes")
            );
            (cause, DRAWN_AGAIN)
        } else if once >= moves {
            let cause = format!(
                "the outlines of {} have {}",
                plural(self.objects, "object", "objects"),
                plural(self.curves_once, "curve", "curves")
            );
            (cause, FEWER_POINTS)
        } else {
            let cause = format!(
                "the scene keeps the moves of {}, each one alone",
                plural(self.objects, "object", "objects")
            );
            (cause, ONE_GROUP)
        };
        let bytes = again + once + moves;
        LineWeight { place, bytes, size: file_size(bytes as u64).to_string(), cause, fix }
    }
}

/// Whether code drew the shape of segment `s` again: it has more than one outline, or the object was
/// new on its one frame (`flash`).
fn drawn_again(s: &Segment, flash: bool) -> bool {
    match &s.kind {
        SegmentKind::Keys { keys, .. } => {
            flash || keys.iter().any(|k| k.outline.outline != keys[0].outline.outline)
        }
        _ => false,
    }
}

impl Recording {
    /// The size of the scene of the recording, with `background` behind everything.
    pub fn weigh(&self, background: [f64; 3]) -> Weight {
        let bytes = gzip(&self.scene_without_reach(background).0).len();
        let (mut layers, _, pool) = self.layers();
        let mut lines: BTreeMap<u32, Line> = BTreeMap::new();
        // An outline is in the scene one time: the first object that has it pays for it.
        let mut paid = vec![false; pool.len()];
        for (layer, leaf) in &mut layers {
            let line = lines.entry(self.place_of[leaf]).or_default();
            line.objects += 1;
            layer_bytes(layer, &mut line.moves);
            let flash = layer.stop - layer.start == 1.0;
            for s in layer.content.segments_mut() {
                let again = drawn_again(s, flash);
                let mut shapes = 0;
                for id in s.kind.outlines_mut() {
                    if std::mem::replace(&mut paid[*id as usize], true) {
                        continue;
                    }
                    let (words, curves) = pool.words_of(*id);
                    let to = if again { &mut line.again } else { &mut line.once };
                    to.extend(words.iter().flat_map(|w| w.to_le_bytes()));
                    if again {
                        shapes += 1;
                        line.curves_again = line.curves_again.max(curves);
                    } else {
                        line.curves_once += curves;
                    }
                }
                line.shapes = line.shapes.max(shapes);
                line.flashes += usize::from(again && flash);
            }
        }
        let mut lines: Vec<LineWeight> = lines
            .into_iter()
            .map(|(place, line)| line.weight(self.places[place as usize].clone()))
            .collect();
        lines.sort_by_key(|l| std::cmp::Reverse(l.bytes));
        Weight { bytes, limit: file_size(SCENE_BYTES as u64).to_string(), lines }
    }
}
