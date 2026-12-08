//! The scene of a chapter: typed Rust structs that the recording becomes
//! ([`Recording::scene`]), and that [`Scene::to_bytes`] writes as one flat buffer.
//!
//! The scene is in the pixels of the engine's frame (854 × 480, y down). It has:
//!
//! - its length in output frames, and the colour of the frame behind everything;
//! - the camera keys (each eases to the next with the ease of its key), which move each layer
//!   that is not chrome;
//! - the layers, from bottom to top. A layer shows from its frame `start` to the frame before
//!   `stop`. A shape layer has its outlines (cubic paths), each one time, a `morph` track that
//!   gives the outline of each frame ([`Morph`]), its position and scale, and a fill and a stroke
//!   (colour, opacity, width). A picture layer places a picture of the scene with its position,
//!   rotation, scale and opacity;
//! - the pictures: the bytes of each file (PNG, JPEG, WebP, GIF or SVG), one time each.
//!
//! Each property is a track of keys. A key has a time in output frames (not always whole), and a
//! value. A key holds its value until the next key, or goes in a straight line to it (`hold`
//! false). Before the first key a track has the first value, and after the last key the last
//! value. The keys follow the rules of `keys.rs`: the retime of a move, one key for each
//! output frame at most (#565), and no linear key that the line between its neighbours gives
//! within a small error (#560).
//!
//! **Outlines.** A look that only moves or scales the outline before it is a key of the position
//! and the scale. Each other look is a new outline of the layer. A straight morph (each point
//! goes on a line from its start to its end, as `Morph::interpolate` of the engine moves it) is
//! two outlines: the recorder keeps its first and its farthest look, and one number on the line
//! for each frame (`record.rs`). The value `k + w` of the `morph` track draws the outline
//! at share `w` between outline `k` and outline `k + 1`; the sampler makes it for each frame. So
//! the memory of a move grows with its objects and their points, not with its frames (#861). An
//! outline that changes its shape on each frame (a transform with `path_arc`, a `path_func`, an
//! updater that draws new points) is a new outline on each frame.

use std::borrow::Cow;
use std::rc::Rc;

use aula_core::{ImageFile, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};

use crate::keys::{
    COLOR_ERROR, Encoding, Keying, OPACITY_ERROR, POINT_ERROR, Row, SCALE_ERROR, Timing, fit,
    picture_place, r2, r3, r4,
};
use crate::record::{Bez, Recording, Span};

/// One key of a track: its time in output frames, whether it holds, and its value.
#[derive(Clone, Debug, PartialEq)]
pub struct Key<T> {
    /// The time, in output frames.
    pub time: f64,
    /// The value holds until the next key; else it goes in a straight line to it.
    pub hold: bool,
    /// The value.
    pub value: T,
}

/// The keys of one property, in time order. A track has at least one key.
pub type Track<T> = Vec<Key<T>>;

/// One path of an outline, in pixels: the start point, then three points (two handles and the
/// end) for each cubic. A closed path ends with the cubic back to its start.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Path {
    /// Whether the path is closed.
    pub closed: bool,
    /// The start, then the handles and the end of each cubic.
    pub points: Vec<[f32; 2]>,
}

/// The paths of a shape: a fill fills them all with the non-zero rule, and a stroke strokes each.
pub type Outline = Vec<Path>;

/// The colour and the opacity of a fill or a stroke.
#[derive(Clone, Debug, PartialEq)]
pub struct Paint {
    /// Red, green and blue, 0 to 1.
    pub color: Track<[f32; 3]>,
    /// 0 to 1.
    pub opacity: Track<f32>,
}

/// A stroke: its paint and its width, in the pixels of the layer.
#[derive(Clone, Debug, PartialEq)]
pub struct Stroke {
    /// The colour and the opacity.
    pub paint: Paint,
    /// The width, in the pixels of the layer (before its scale).
    pub width: Track<f32>,
}

/// The ends of the lines of a stroke: 1 butt, 2 round, 3 square.
pub type Cap = u8;
/// The joins of the lines of a stroke: 1 miter (limit 10), 2 round, 3 bevel.
pub type Join = u8;

/// Where a shape layer is between its outlines: outline `k`, and the share `w` (0 to 1) of the way
/// to outline `k + 1`. The value `k + w` interpolates as one number.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Morph {
    /// The outline.
    pub k: u32,
    /// The share of the way to the next outline, 0 to 1.
    pub w: f32,
}

impl Morph {
    /// `k + w`.
    pub fn value(self) -> f64 {
        f64::from(self.k) + f64::from(self.w)
    }
}

/// A shape layer: an outline that its transform places (`translate(position) · scale(scale)`),
/// filled and then stroked.
#[derive(Clone, Debug, PartialEq)]
pub struct Shape {
    /// The outlines, in the pixels of the layer, each one time.
    pub outlines: Vec<Outline>,
    /// The outline that the layer draws ([`Morph`]): `k + w` is the outline at share `w`
    /// between outline `k` and outline `k + 1`, point by point. Two outlines interpolate only
    /// when they have the same paths and points; else `k + w` draws outline `k`.
    pub morph: Track<Morph>,
    /// The offset of the layer, in pixels.
    pub position: Track<[f32; 2]>,
    /// The scale of the layer, on each axis.
    pub scale: Track<[f32; 2]>,
    /// The fill, if some key fills.
    pub fill: Option<Paint>,
    /// The stroke, if some key strokes.
    pub stroke: Option<Stroke>,
    /// The ends of the stroke.
    pub cap: Cap,
    /// The joins of the stroke.
    pub join: Join,
}

/// A picture layer: picture `picture` of the scene, drawn from (0, 0) to its size in pixels, then
/// placed by `translate(position) · rotate(rotation) · scale(scale)`.
#[derive(Clone, Debug, PartialEq)]
pub struct PictureLayer {
    /// The place of the picture in [`Scene::pictures`].
    pub picture: u32,
    /// 0 to 1.
    pub opacity: Track<f32>,
    /// The top left corner, in pixels.
    pub position: Track<[f32; 2]>,
    /// Degrees, clockwise on the screen.
    pub rotation: Track<f32>,
    /// The scale on each axis (negative for a flip).
    pub scale: Track<[f32; 2]>,
}

/// What a layer draws.
#[derive(Clone, Debug, PartialEq)]
pub enum Content {
    /// An outline, filled and stroked.
    Shape(Shape),
    /// A picture.
    Picture(PictureLayer),
}

/// One layer: what it draws, and when.
#[derive(Clone, Debug, PartialEq)]
pub struct Layer {
    /// The first output frame where it shows.
    pub start: u32,
    /// The output frame after the last one where it shows.
    pub stop: u32,
    /// The chrome (the card and the docked heading): the camera does not move it.
    pub chrome: bool,
    /// What it draws.
    pub content: Content,
}

/// The type of a picture file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PictureKind {
    /// `image/png`.
    Png = 1,
    /// `image/jpeg`.
    Jpeg = 2,
    /// `image/webp`.
    Webp = 3,
    /// `image/gif` (its first frame).
    Gif = 4,
    /// `image/svg+xml`.
    Svg = 5,
}

impl PictureKind {
    /// The kind of the media type `mime`; PNG for a type that is not one of these.
    pub fn of(mime: &str) -> PictureKind {
        match mime {
            "image/jpeg" => PictureKind::Jpeg,
            "image/webp" => PictureKind::Webp,
            "image/gif" => PictureKind::Gif,
            "image/svg+xml" => PictureKind::Svg,
            _ => PictureKind::Png,
        }
    }

    /// The media type.
    pub fn mime(self) -> &'static str {
        match self {
            PictureKind::Png => "image/png",
            PictureKind::Jpeg => "image/jpeg",
            PictureKind::Webp => "image/webp",
            PictureKind::Gif => "image/gif",
            PictureKind::Svg => "image/svg+xml",
        }
    }
}

/// A picture file of the scene.
#[derive(Clone, Debug, PartialEq)]
pub struct Picture {
    /// The type of the file.
    pub kind: PictureKind,
    /// The size in pixels (of an SVG: its own size).
    pub width: u32,
    /// The size in pixels.
    pub height: u32,
    /// The file.
    pub bytes: Rc<ImageFile>,
}

/// A key of the camera: at output frame `frame`, the anchor (the centre of the frame) goes to
/// `position` and the content is scaled by `scale`; it eases to the next key on the cubic
/// Bézier `ease` ([`aula_engine::camera::ease`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CameraKey {
    /// The output frame.
    pub frame: f64,
    /// Where the centre of the frame goes, in pixels.
    pub position: [f64; 2],
    /// The scale of the content.
    pub scale: f64,
    /// The ease to the next key: `x1`, `y1`, `x2`, `y2`.
    pub ease: [f64; 4],
}

/// The scene of one chapter ([the module](self)).
#[derive(Clone, Debug, PartialEq)]
pub struct Scene {
    /// The width of the frame in pixels.
    pub width: u32,
    /// The height of the frame in pixels.
    pub height: u32,
    /// Output frames: one more than the last.
    pub frames: u32,
    /// The colour behind everything: red, green, blue, 0 to 1.
    pub background: [f32; 3],
    /// The keys of the camera; none: no camera.
    pub camera: Vec<CameraKey>,
    /// The layers, from bottom to top.
    pub layers: Vec<Layer>,
    /// The picture files.
    pub pictures: Vec<Picture>,
}

/// The outline of `paths` in pixels, each point rounded to 0.001 px (Cairo's chords of an arc are
/// near their limit, #470).
fn outline_of(paths: &[Bez]) -> Outline {
    paths.iter().map(path_of).collect()
}

fn path_of(b: &Bez) -> Path {
    let p = |a: [f64; 2]| [r3(a[0]) as f32, r3(a[1]) as f32];
    let add = |a: [f64; 2], d: [f64; 2]| [a[0] + d[0], a[1] + d[1]];
    let n = b.v.len();
    let mut points = Vec::with_capacity(1 + 3 * n);
    if n == 0 {
        return Path { closed: b.closed, points };
    }
    points.push(p(b.v[0]));
    let segments = if b.closed { n } else { n - 1 };
    for j in 0..segments {
        let next = (j + 1) % n;
        points.push(p(add(b.v[j], b.o[j])));
        points.push(p(add(b.v[next], b.i[next])));
        points.push(p(b.v[next]));
    }
    Path { closed: b.closed, points }
}

/// The numbers of an outline, in order.
fn outline_numbers(o: &Outline, out: &mut Vec<f64>) {
    for path in o {
        for pt in &path.points {
            out.extend([f64::from(pt[0]), f64::from(pt[1])]);
        }
    }
}

/// Appends a sample unless it is the value of the sample before it.
fn sample<T: PartialEq>(samples: &mut Vec<(usize, T)>, frame: usize, value: T) {
    if samples.last().is_none_or(|last| last.1 != value) {
        samples.push((frame, value));
    }
}

/// The track of `samples` (recorded frames and values): the keys of [`Keying::place`], pruned with
/// `error` when `prune` (`numbers` gives the numbers of a value, in the unit of `error`).
fn track<T: Clone>(
    keying: &mut Keying,
    samples: &[(usize, T)],
    timing: &Timing,
    prune: Option<(f64, &dyn Fn(&T, &mut Vec<f64>))>,
) -> Track<T> {
    if let [(_, only)] = samples {
        return vec![Key { time: 0.0, hold: true, value: only.clone() }];
    }
    keying.place(|k| samples[k].0, samples.len(), timing);
    if let Some((error, numbers)) = prune {
        keying.prune(|k, out| numbers(&samples[k].1, out), error);
    }
    keying
        .written
        .iter()
        .map(|&(time, hold, k)| Key { time, hold, value: samples[k].1.clone() })
        .collect()
}

impl Recording {
    /// The layers of the recording, from bottom to top, each with its chrome flag, and the
    /// pictures that they name. A written layer is borrowed ([`Recording::flush`]); the layer of
    /// a span that is not written is made now. The pictures are in the order of the layers that
    /// name them first.
    fn layers(&self) -> (Vec<(Cow<'_, Layer>, bool)>, Vec<Picture>) {
        let end = self.end.max(1);
        let mut files: Vec<Rc<ImageFile>> = self.files.clone();
        // The place of each file of `files` in `pictures`.
        let mut placed: Vec<Option<u32>> = vec![None; files.len()];
        let mut pictures: Vec<Picture> = Vec::new();
        let mut place = |k: usize, files: &[Rc<ImageFile>], placed: &mut Vec<Option<u32>>| {
            placed.resize(files.len(), None);
            *placed[k].get_or_insert_with(|| {
                pictures.push(Recording::picture(&files[k]));
                pictures.len() as u32 - 1
            })
        };
        let mut layers = Vec::new();
        let mut keying = Keying::default();
        let prune = !self.full;
        for &s in &self.order {
            let span = &self.spans[s];
            let chrome = self.chrome.contains(&span.leaf);
            if span.written {
                let Some(layer) = &span.layer else { continue };
                let layer = match &layer.content {
                    Content::Picture(p) => {
                        let at = place(p.picture as usize, &files, &mut placed);
                        let mut layer = Layer::clone(layer);
                        if let Content::Picture(p) = &mut layer.content {
                            p.picture = at;
                        }
                        Cow::Owned(layer)
                    }
                    Content::Shape(_) => Cow::Borrowed(&**layer),
                };
                layers.push((layer, chrome));
                continue;
            }
            let open = self.open.get(&span.leaf) == Some(&s);
            let (start, stop) =
                (self.shown(span.start), if open { end } else { self.shown(span.end) });
            if stop <= start {
                continue;
            }
            let content = match &span.first().image {
                Some(file) => {
                    let k = files.iter().position(|f| **f == **file).unwrap_or_else(|| {
                        files.push(file.clone());
                        files.len() - 1
                    });
                    let at = place(k, &files, &mut placed);
                    Content::Picture(picture_layer(&mut keying, prune, at, span, &self.times))
                }
                None => Content::Shape(shape_layer(&mut keying, prune, span, &self.times)),
            };
            let layer = Layer { start: start as u32, stop: stop as u32, chrome, content };
            layers.push((Cow::Owned(layer), chrome));
        }
        (layers, pictures)
    }

    /// The keys of the camera, in pixels.
    fn camera_keys(&self) -> Vec<CameraKey> {
        let (cx, cy) = (PIXEL_WIDTH as f64 / 2.0, PIXEL_HEIGHT as f64 / 2.0);
        self.camera
            .iter()
            .map(|k| CameraKey {
                frame: k.frame as f64,
                position: [r4(cx + k.view.shift[0] * SCALE), r4(cy - k.view.shift[1] * SCALE)],
                scale: r4((1.0 + k.view.zoom) * 100.0) / 100.0,
                ease: k.ease,
            })
            .collect()
    }

    /// The scene of the recording, with `background` behind everything.
    pub fn scene(&self, background: [f64; 3]) -> Scene {
        let (layers, pictures) = self.layers();
        Scene {
            width: PIXEL_WIDTH,
            height: PIXEL_HEIGHT,
            frames: self.end.max(1) as u32,
            background: background.map(|c| c as f32),
            camera: self.camera_keys(),
            layers: layers
                .into_iter()
                .map(|(layer, chrome)| Layer { chrome, ..layer.into_owned() })
                .collect(),
            pictures,
        }
    }

    /// The bytes of [`Recording::scene`] ([`Scene::to_bytes`]), with no copy of the layers
    /// that the recording wrote.
    pub fn scene_bytes(&self, background: [f64; 3]) -> Vec<u8> {
        let (layers, pictures) = self.layers();
        crate::binary::bytes_of(
            &crate::binary::Head {
                width: PIXEL_WIDTH,
                height: PIXEL_HEIGHT,
                frames: self.end.max(1) as u32,
                background: background.map(|c| c as f32),
            },
            &self.camera_keys(),
            layers.iter().map(|(layer, chrome)| (&**layer, *chrome)),
            &pictures,
        )
    }
}

/// A base of a shape layer: a look that is not a move or a scale of the base before it. Its
/// points are at place `w` on line `line` of its span.
struct Base {
    frame: usize,
    line: u32,
    w: f64,
}

/// Copies the paths `from` into `to`, with the vectors that `to` has.
fn copy_paths(to: &mut Vec<Bez>, from: &[Bez]) {
    to.resize_with(from.len(), Bez::default);
    for (t, f) in to.iter_mut().zip(from) {
        t.v.clone_from(&f.v);
        t.i.clone_from(&f.i);
        t.o.clone_from(&f.o);
        t.closed = f.closed;
    }
}

/// The outlines of the bases of `span`, and the place of each base between them. Bases in a row
/// on one line of the span, with places that only grow or only shrink, are one piece: the
/// piece stores the outlines of its first and its last base, and each base between them is a
/// share of the way. A base where the places turn back ends one piece and starts the next, so
/// the two pieces share its outline. A base that is not on the line of the base before it starts
/// a piece with its own outline.
fn outlines(span: &Span, bases: &[Base]) -> (Vec<Outline>, Vec<Morph>) {
    let mut outlines: Vec<Outline> = Vec::new();
    let mut places = vec![Morph { k: 0, w: 0.0 }; bases.len()];
    let mut scratch = Vec::new();
    let mut outline_at =
        |b: &Base| outline_of(span.lines[b.line as usize].paths(b.w, &mut scratch));
    // The direction of the step from `a` to `b`, if both are on one line.
    let step = |a: &Base, b: &Base| (a.line == b.line && a.w != b.w).then_some(b.w > a.w);
    let (mut i, mut shared) = (0, false);
    while i < bases.len() {
        if !shared {
            outlines.push(outline_at(&bases[i]));
        }
        let k = (outlines.len() - 1) as u32;
        places[i] = Morph { k, w: 0.0 };
        let Some(up) = bases.get(i + 1).and_then(|next| step(&bases[i], next)) else {
            (i, shared) = (i + 1, false);
            continue;
        };
        let mut j = i + 1;
        while bases.get(j + 1).and_then(|next| step(&bases[j], next)) == Some(up) {
            j += 1;
        }
        outlines.push(outline_at(&bases[j]));
        let (from, to) = (bases[i].w, bases[j].w);
        for m in i + 1..j {
            places[m] = Morph { k, w: ((bases[m].w - from) / (to - from)) as f32 };
        }
        places[j] = Morph { k: k + 1, w: 0.0 };
        // Places that turn back on the same line: the next piece starts at base `j`.
        shared = bases.get(j + 1).is_some_and(|next| next.line == bases[j].line);
        i = if shared { j } else { j + 1 };
    }
    (outlines, places)
}

/// The most that a point moves from an outline to the next one that it interpolates with, in
/// pixels: a change of `d` in `k + w` moves no point more than `d` times this.
fn largest_step(outlines: &[Outline]) -> f64 {
    let (mut a, mut b) = (Vec::new(), Vec::new());
    let mut most: f64 = 0.0;
    for pair in outlines.windows(2) {
        let same = pair[0].len() == pair[1].len()
            && pair[0]
                .iter()
                .zip(&pair[1])
                .all(|(p, q)| p.points.len() == q.points.len() && p.closed == q.closed);
        if !same {
            continue;
        }
        a.clear();
        b.clear();
        outline_numbers(&pair[0], &mut a);
        outline_numbers(&pair[1], &mut b);
        most = a.iter().zip(&b).map(|(x, y)| (x - y).abs()).fold(most, f64::max);
    }
    most
}

/// The shape layer of `span`: each look is a base outline and a transform of it.
pub(crate) fn shape_layer(keying: &mut Keying, prune: bool, span: &Span, times: &[f64]) -> Shape {
    const IDENTITY: [f64; 4] = [1.0, 1.0, 0.0, 0.0];
    let mut bases: Vec<Base> = Vec::new();
    // The paths of the last base, and the paths of a change between the ends of its line.
    let (mut base, mut scratch): (Vec<Bez>, Vec<Bez>) = (Vec::new(), Vec::new());
    let mut rows: Vec<Row> = Vec::new();
    let mut last: Option<Encoding> = None;
    for change in &span.changes {
        let paths = span.paths(change, &mut scratch);
        let (fill, stroke) = span.paint(change);
        let stroked = stroke[3] > 0.0;
        let moved = if bases.is_empty() { None } else { fit(&base, paths) }
            .filter(|m| !stroked || ((m[0] - m[1]).abs() < 1e-6 && m[0] > 1e-3));
        let moved = moved.unwrap_or_else(|| {
            bases.push(Base { frame: change.frame as usize, line: change.line, w: change.w });
            copy_paths(&mut base, paths);
            IDENTITY
        });
        let encoding = Encoding { base: bases.len() - 1, identity: moved == IDENTITY };
        let joined = last.is_some_and(|prev| {
            prev.joins(&encoding, |b| &span.lines[bases[b].line as usize].first)
        });
        last = Some(encoding);
        let mut stroke = stroke;
        stroke[4] /= moved[0];
        rows.push(Row {
            frame: change.frame as usize,
            before: change.before.map(|b| b as usize),
            joined,
            moved,
            fill,
            stroke,
        });
    }
    let timing = Timing { times, rows: &rows };
    let error = |e: f64| prune.then_some(e);
    let of_rows = |get: &dyn Fn(&Row) -> [f64; 4]| -> Vec<(usize, [f64; 4])> {
        let mut samples = Vec::new();
        for row in &rows {
            sample(&mut samples, row.frame, get(row));
        }
        samples
    };
    // A track of `n` numbers from the rows, in the units that the error counts, stored in the
    // scene's units (`unit` divides).
    let mut numbers = |get: &dyn Fn(&Row) -> [f64; 4], e: f64, unit: f64| -> Track<[f32; 4]> {
        let samples = of_rows(get);
        let samples: Vec<(usize, [f32; 4])> =
            samples.iter().map(|(f, v)| (*f, v.map(|x| (x / unit) as f32))).collect();
        let count = |x: &[f32; 4], out: &mut Vec<f64>| out.extend(x.map(|x| f64::from(x) * unit));
        track(keying, &samples, &timing, error(e).map(|e| (e, &count as &dyn Fn(&_, &mut _))))
    };
    let two = |t: Track<[f32; 4]>| -> Track<[f32; 2]> {
        t.into_iter()
            .map(|k| Key { time: k.time, hold: k.hold, value: [k.value[0], k.value[1]] })
            .collect()
    };
    let three = |t: Track<[f32; 4]>| -> Track<[f32; 3]> {
        t.into_iter()
            .map(|k| Key {
                time: k.time,
                hold: k.hold,
                value: [k.value[0], k.value[1], k.value[2]],
            })
            .collect()
    };
    let one = |t: Track<[f32; 4]>| -> Track<f32> {
        t.into_iter().map(|k| Key { time: k.time, hold: k.hold, value: k.value[0] }).collect()
    };
    let position = two(numbers(&|r| [r2(r.moved[2]), r2(r.moved[3]), 0.0, 0.0], POINT_ERROR, 1.0));
    let scale = two(numbers(
        &|r| [r4(r.moved[0] * 100.0), r4(r.moved[1] * 100.0), 0.0, 0.0],
        SCALE_ERROR,
        100.0,
    ));
    let any_stroke = rows.iter().any(|r| r.stroke[3] > 0.0);
    let any_fill = rows.iter().any(|r| r.fill[3] > 0.0);
    let stroke = any_stroke.then(|| Stroke {
        paint: Paint {
            color: three(numbers(
                &|r| [r4(r.stroke[0]), r4(r.stroke[1]), r4(r.stroke[2]), 1.0],
                COLOR_ERROR,
                1.0,
            )),
            opacity: one(numbers(
                &|r| [r2(r.stroke[3] * 100.0), 0.0, 0.0, 0.0],
                OPACITY_ERROR,
                100.0,
            )),
        },
        width: one(numbers(&|r| [r2(r.stroke[4]), 0.0, 0.0, 0.0], POINT_ERROR, 1.0)),
    });
    let fill = any_fill.then(|| Paint {
        color: three(numbers(
            &|r| [r4(r.fill[0]), r4(r.fill[1]), r4(r.fill[2]), 1.0],
            COLOR_ERROR,
            1.0,
        )),
        opacity: one(numbers(&|r| [r2(r.fill[3] * 100.0), 0.0, 0.0, 0.0], OPACITY_ERROR, 100.0)),
    });
    let (outlines, places) = outlines(span, &bases);
    let mut samples: Vec<(usize, Morph)> = Vec::new();
    for (b, place) in bases.iter().zip(places) {
        sample(&mut samples, b.frame, place);
    }
    // The error of `k + w` in pixels: a change of `d` moves no point more than `d × step`. The
    // morph keeps half of the error of a point: a point between two outlines of the scene is up
    // to 0.001 px from the same point of its own look, rounded (`outline_of`).
    let step = 2.0 * largest_step(&outlines).max(0.5);
    let count = |m: &Morph, out: &mut Vec<f64>| out.push(m.value() * step);
    let morph = track(
        keying,
        &samples,
        &timing,
        error(POINT_ERROR).map(|e| (e, &count as &dyn Fn(&_, &mut _))),
    );
    let ends = span.first().ends;
    Shape { outlines, morph, position, scale, fill, stroke, cap: ends[0], join: ends[1] }
}

/// The picture layer of `span` (picture `picture`): its transform follows the corners of the
/// picture's path.
pub(crate) fn picture_layer(
    keying: &mut Keying,
    prune: bool,
    picture: u32,
    span: &Span,
    times: &[f64],
) -> PictureLayer {
    let file = span.first().image.as_ref().expect("a picture span");
    let size = [f64::from(file.width), f64::from(file.height)];
    let mut rows: Vec<Row> = Vec::new();
    let mut places: Vec<([f64; 2], f64, [f64; 2], f64)> = Vec::new();
    let mut scratch = Vec::new();
    for change in &span.changes {
        let paths = span.paths(change, &mut scratch);
        let after = places.last().map_or(0.0, |p| p.1);
        let (fill, stroke) = span.paint(change);
        let place = picture_place(paths, fill[3], size, after)
            .or_else(|| places.last().copied())
            .unwrap_or(([0.0, 0.0], 0.0, [0.0, 0.0], 0.0));
        let place = (place.0, place.1, place.2, if paths.is_empty() { 0.0 } else { place.3 });
        rows.push(Row {
            frame: change.frame as usize,
            before: change.before.map(|b| b as usize),
            joined: !places.is_empty(),
            moved: [1.0, 1.0, 0.0, 0.0],
            fill,
            stroke,
        });
        places.push(place);
    }
    let timing = Timing { times, rows: &rows };
    let error = |e: f64| prune.then_some(e);
    let mut numbers = |get: &dyn Fn(&([f64; 2], f64, [f64; 2], f64)) -> [f64; 2],
                       e: f64,
                       unit: f64| {
        let mut samples: Vec<(usize, [f32; 2])> = Vec::new();
        for (row, place) in rows.iter().zip(&places) {
            sample(&mut samples, row.frame, get(place).map(|x| (x / unit) as f32));
        }
        let count = |x: &[f32; 2], out: &mut Vec<f64>| out.extend(x.map(|x| f64::from(x) * unit));
        track(keying, &samples, &timing, error(e).map(|e| (e, &count as &dyn Fn(&_, &mut _))))
    };
    let one = |t: Track<[f32; 2]>| -> Track<f32> {
        t.into_iter().map(|k| Key { time: k.time, hold: k.hold, value: k.value[0] }).collect()
    };
    PictureLayer {
        picture,
        opacity: one(numbers(&|p| [r2(p.3 * 100.0), 0.0], OPACITY_ERROR, 100.0)),
        position: numbers(&|p| [r2(p.0[0]), r2(p.0[1])], POINT_ERROR, 1.0),
        rotation: one(numbers(&|p| [r4(p.1), 0.0], SCALE_ERROR, 1.0)),
        scale: numbers(&|p| [r4(p.2[0] * 100.0), r4(p.2[1] * 100.0)], SCALE_ERROR, 100.0),
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use aula_core::shapes::rectangle;
    use aula_core::{Color, Mob};

    use super::*;

    fn scene(r: &Recording) -> Scene {
        r.scene([0.0, 0.0, 0.0])
    }

    fn shape(layer: &Layer) -> &Shape {
        match &layer.content {
            Content::Shape(s) => s,
            Content::Picture(_) => panic!("a picture layer"),
        }
    }

    /// The intervals of output time where `track` goes in a line between two other values.
    fn segments<T: PartialEq>(track: &Track<T>) -> Vec<(f64, f64)> {
        track
            .windows(2)
            .filter(|w| !w[0].hold && w[0].value != w[1].value)
            .map(|w| (w[0].time, w[1].time))
            .collect()
    }

    fn cup(w: f64) -> Mob {
        aula_core::shapes::polyline(&[
            [-w / 2.0, 1.1],
            [-w / 2.0, 0.0],
            [w / 2.0, 0.0],
            [w / 2.0, 1.1],
        ])
        .set_stroke(Color::hex("#EBB24C"), 4.0, 1.0)
    }

    /// #338: `GrowFromCenter` is a pure scale, which the layer keeps as a transform of a small
    /// path. A later morph into another shape goes back to keys of the path at scale 1. A segment
    /// where both change draws a picture that neither frame has, so no segment of a layer may go
    /// in a line in its path and its transform together.
    #[test]
    fn a_layer_never_interpolates_its_path_and_its_transform_together() {
        use aula_core::anim::{Stage, grow_from_center, replacement_transform};
        let big = cup(1.3).move_to([-1.0, 0.0]);
        let small = cup(2.0).scale(0.25).move_to([2.0, 1.0]);
        let mut stage = Stage { mobjects: vec![], foreground: vec![] };
        let mut r = Recording::default();
        let play = |mut anim: aula_core::anim::Anim, stage: &mut Stage, r: &mut Recording| {
            anim.0.begin(stage);
            for k in 1..=8 {
                anim.0.interpolate(k as f64 / 8.0, stage);
                r.frame(&stage.mobjects);
            }
            anim.0.finish(stage);
            for _ in 0..4 {
                r.frame(&stage.mobjects);
            }
        };
        play(grow_from_center(&big, None), &mut stage, &mut r);
        play(replacement_transform(&big, &small), &mut stage, &mut r);
        assert_no_overlap(&scene(&r));
    }

    /// The layer whose scale has keys: no interval of its path overlaps one of its transform.
    fn assert_no_overlap(scene: &Scene) {
        let cup = scene.layers.iter().map(shape).find(|s| s.scale.len() > 1).unwrap();
        let path = segments(&cup.morph);
        let transform = [segments(&cup.position), segments(&cup.scale)].concat();
        assert!(!path.is_empty() && !transform.is_empty());
        for &(a, b) in &path {
            for &(c, d) in &transform {
                assert!(b.min(d) - a.max(c) <= 1e-9, "path {a}..{b} and transform {c}..{d}");
            }
        }
    }

    /// #340 on a compressed tape: the growth and the morph above, each frame at half an output
    /// frame.
    #[test]
    fn a_compressed_layer_never_interpolates_its_path_and_its_transform_together() {
        use aula_core::anim::{Stage, grow_from_center, replacement_transform};
        let none = HashSet::new();
        let big = cup(1.3).move_to([-1.0, 0.0]);
        let small = cup(2.0).scale(0.25).move_to([2.0, 1.0]);
        let mut stage = Stage { mobjects: vec![], foreground: vec![] };
        let mut r = Recording::default();
        let mut frames = 0;
        let mut play = |mut anim: aula_core::anim::Anim, stage: &mut Stage, r: &mut Recording| {
            anim.0.begin(stage);
            for k in 1..=8 {
                anim.0.interpolate(f64::from(k) / 8.0, stage);
                r.record(&stage.mobjects, None, &none);
                frames += 1;
            }
            anim.0.finish(stage);
        };
        play(grow_from_center(&big, None), &mut stage, &mut r);
        play(replacement_transform(&big, &small), &mut stage, &mut r);
        let times: Vec<f64> = (0..frames).map(|k| f64::from(k + 1) * 0.5).collect();
        r.retime(&times);
        for at in 9..12 {
            r.record(&stage.mobjects, Some(at), &none);
        }
        assert_no_overlap(&scene(&r));
    }

    /// A part of a move: 17 frames on the tape, compressed to the output frames 2 to 6 after the
    /// whole frames 0 and 1. A rectangle moves on each tape frame.
    #[test]
    fn a_compressed_part_keeps_its_keys_between_whole_frames() {
        let none = HashSet::new();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let mut r = Recording::new(false);
        r.record(std::slice::from_ref(&rect), Some(0), &none);
        r.record(std::slice::from_ref(&rect), Some(1), &none);
        for _ in 0..17 {
            rect.shift([2.0 / 17.0, 0.0]);
            r.record(std::slice::from_ref(&rect), None, &none);
        }
        let times: Vec<f64> = (0..17).map(|k| 1.0 + f64::from(k + 1) * 5.0 / 17.0).collect();
        r.retime(&times);
        r.record(std::slice::from_ref(&rect), Some(7), &none);
        let s = scene(&r);
        assert_eq!(s.frames, 8);
        assert_eq!((s.layers[0].start, s.layers[0].stop), (0, 8));
        let keys = &shape(&s.layers[0]).position;
        let t: Vec<f64> = keys.iter().map(|k| k.time).collect();
        // A hold at 0, the start of the motion at frame 1, the samples of the tape between whole
        // frames, and the last sample of the part on frame 6.
        assert_eq!(&t[..2], [0.0, 1.0]);
        assert!(t.iter().any(|t| t.fract() != 0.0), "{t:?}");
        assert!(t.windows(2).all(|w| w[0] < w[1]), "{t:?}");
        assert_eq!(keys.last().unwrap().time, 6.0);
        // Two units to the right (60 pixels a unit), on the last frame of the part.
        let x = keys.last().unwrap().value[0];
        assert!((x - 120.1).abs() < 0.02, "{x}");
        // One key for each output frame, not four.
        for frame in 1..6 {
            let inside = t.iter().filter(|&&t| t > f64::from(frame) && t <= f64::from(frame + 1));
            assert!(inside.count() <= 1, "frame {frame}: {t:?}");
        }
    }

    #[test]
    fn a_pruned_move_has_a_few_keys_and_the_full_one_has_each() {
        let none = HashSet::new();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let make = |prune: bool| {
            let mut r = Recording::new(prune);
            r.record(std::slice::from_ref(&rect), Some(0), &none);
            for _ in 0..20 {
                rect.shift([0.1, 0.0]);
                r.record(std::slice::from_ref(&rect), None, &none);
            }
            let times: Vec<f64> = (0..20).map(|k| f64::from(k + 1) * 5.0 / 20.0).collect();
            r.retime(&times);
            r.record(std::slice::from_ref(&rect), Some(6), &none);
            shape(&scene(&r).layers[0]).position.clone()
        };
        let (full, pruned) = (make(false), make(true));
        assert!(full.len() >= 5, "{}", full.len());
        assert!(pruned.len() <= 3, "{}", pruned.len());
        assert_eq!(full.last(), pruned.last());
    }

    /// #565: many layers move on a part whose tape frames are half an output frame apart. Each
    /// property has one key for each output frame, so the scene grows with the frame count, not
    /// with the tape.
    #[test]
    fn a_move_with_many_layers_has_one_key_for_each_output_frame() {
        let none = HashSet::new();
        let layers = 40;
        let rects: Vec<Mob> = (0..layers)
            .map(|k| {
                rectangle(0.5, 0.5)
                    .set_fill(Color::hex("#00FF00"), 1.0)
                    .move_to([f64::from(k) * 0.1 - 2.0, 0.0])
            })
            .collect();
        let frames = 30;
        let keys = |step: f64| {
            let mut r = Recording::new(false);
            r.record(&rects, Some(0), &none);
            let tape = (f64::from(frames) / step) as i64;
            for _ in 0..tape {
                for rect in &rects {
                    rect.shift([0.01, 0.0]);
                }
                r.record(&rects, None, &none);
            }
            let times: Vec<f64> = (0..tape).map(|k| (k + 1) as f64 * step).collect();
            r.retime(&times);
            r.record(&rects, Some(frames as usize + 1), &none);
            let mut counts = Vec::new();
            for layer in &scene(&r).layers {
                let position = &shape(layer).position;
                let t: Vec<f64> = position.iter().map(|k| k.time).collect();
                for frame in 0..frames {
                    let inside =
                        t.iter().filter(|&&t| t > f64::from(frame) && t <= f64::from(frame + 1));
                    assert!(inside.count() <= 1, "step {step}, frame {frame}: {t:?}");
                }
                counts.push(position.len());
            }
            counts
        };
        let whole = keys(1.0);
        assert_eq!(whole.len(), layers as usize);
        assert_eq!(keys(0.5), whole);
        assert_eq!(keys(0.25), whole);
    }

    fn picture(width: u32, height: u32) -> Mob {
        aula_core::shapes::image(aula_core::ImageFile {
            path: "a.png".into(),
            mime: "image/png".into(),
            width,
            height,
            bytes: vec![1, 2, 3],
        })
    }

    #[test]
    fn a_picture_is_a_picture_layer_with_its_file_and_a_picture_that_moves_is_keys() {
        let mut r = Recording::default();
        let pic = picture(200, 100);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&pic));
        }
        pic.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&pic));
        let s = scene(&r);
        assert_eq!(s.pictures.len(), 1);
        assert_eq!((s.pictures[0].width, s.pictures[0].height), (200, 100));
        assert_eq!(s.pictures[0].bytes.bytes, [1, 2, 3]);
        let Content::Picture(p) = &s.layers[0].content else { panic!("a picture layer") };
        assert_eq!(p.picture, 0);
        assert_eq!(p.position.len(), 3);
    }

    #[test]
    fn two_pictures_of_one_file_share_it() {
        let mut r = Recording::default();
        let (a, b) = (picture(2, 2), picture(2, 2));
        b.shift([2.0, 0.0]);
        r.frame(&[a, b]);
        let s = scene(&r);
        assert_eq!(s.pictures.len(), 1);
        assert_eq!(s.layers.len(), 2);
    }

    /// The (start, stop) of each layer that fills.
    fn fills(s: &Scene) -> Vec<(u32, u32)> {
        s.layers
            .iter()
            .filter(|l| matches!(&l.content, Content::Shape(s) if s.fill.is_some()))
            .map(|l| (l.start, l.stop))
            .collect()
    }

    #[test]
    fn real_clock_replaced_children_are_recorded_during_a_move() {
        use aula_core::shapes::circle;
        let holder = Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0)]);
        let mut r = Recording::default();
        r.frame(std::slice::from_ref(&holder));
        // Tape of a 2-frame move (frames 1 and 2) while `holder` is on the real clock.
        let held: HashSet<usize> = holder.family().iter().map(Mob::id).collect();
        r.record(std::slice::from_ref(&holder), None, &held);
        r.record(std::slice::from_ref(&holder), None, &held);
        r.retime(&[1.0, 2.0]);
        // On each move frame, the real-clock updater replaces `holder`'s child via `become`.
        for at in 1..=2 {
            let fresh = Mob::group([circle(0.2)
                .set_fill(Color::hex("#FFFF00"), 1.0)
                .shift([at as f64, 0.0])]);
            holder.become_copy_of(&fresh);
            r.real(at, &holder.family());
        }
        r.frame(std::slice::from_ref(&holder));
        // One layer for each dot: the first [0, 1), the child of frame 1 [1, 2), of frame 2 [2, 4).
        let dots = fills(&scene(&r));
        assert_eq!(dots.len(), 3, "{dots:?}");
        for span in [(0, 1), (1, 2), (2, 4)] {
            assert!(dots.contains(&span), "{span:?} in {dots:?}");
        }
    }

    #[test]
    fn real_clock_replaced_children_close_when_parent_leaves_mid_move() {
        use aula_core::shapes::circle;
        let holder = Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0)]);
        let mut r = Recording::default();
        r.frame(std::slice::from_ref(&holder));
        // Part 0 (frame 1): the holder is on stage. Part 1 (frame 2): it was removed.
        let held: HashSet<usize> = holder.family().iter().map(Mob::id).collect();
        r.record(std::slice::from_ref(&holder), None, &held);
        r.record(&[], None, &HashSet::new());
        r.retime(&[1.0, 2.0]);
        let fresh =
            Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0).shift([1.0, 0.0])]);
        holder.become_copy_of(&fresh);
        r.real(1, &holder.family());
        r.real(2, &[]);
        r.frame(&[]);
        let dots = fills(&scene(&r));
        assert_eq!(dots.len(), 2, "{dots:?}");
        assert!(dots.contains(&(0, 1)) && dots.contains(&(1, 2)), "{dots:?}");
    }

    /// The bytes of a scene: a moving, stroked and filled rectangle that morphs into a circle on a
    /// compressed tape. A change of these bytes is a change of the format: change [`FORMAT`] too.
    ///
    /// [`FORMAT`]: crate::binary::FORMAT
    #[test]
    fn the_scene_has_these_exact_bytes() {
        use aula_core::anim::{Stage, replacement_transform};
        use aula_core::shapes::circle;
        let none = HashSet::new();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 0.5).set_stroke(
            Color::hex("#EBB24C"),
            4.0,
            1.0,
        );
        let round = circle(0.5).set_fill(Color::hex("#00FF00"), 1.0).shift([1.0, 0.5]);
        let mut stage = Stage { mobjects: vec![rect.clone()], foreground: vec![] };
        let mut r = Recording::default();
        r.record(&stage.mobjects, Some(0), &none);
        let mut anim = replacement_transform(&rect, &round);
        anim.0.begin(&mut stage);
        for k in 1..=4 {
            anim.0.interpolate(f64::from(k) / 4.0, &mut stage);
            r.record(&stage.mobjects, None, &none);
        }
        anim.0.finish(&mut stage);
        let times: Vec<f64> = (1..=4).map(|k| 1.0 + f64::from(k) * 0.75).collect();
        r.retime(&times);
        r.record(&stage.mobjects, Some(4), &none);
        let bytes = r.scene([0.1, 0.2, 0.3]).to_bytes();
        let fixture = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/morph.scene");
        if std::env::var_os("UPDATE_SNAPSHOTS").is_some() {
            std::fs::write(fixture, &bytes).unwrap();
        }
        assert!(bytes == include_bytes!("../fixtures/morph.scene"), "the bytes changed");
    }
}
