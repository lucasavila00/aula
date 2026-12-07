//! The scene of a chapter: typed Rust structs that the recording becomes
//! ([`Recording::scene`]), and that [`Scene::to_bytes`] writes as one flat buffer.
//!
//! The scene is in the pixels of the engine's frame (854 × 480, y down). It has:
//!
//! - its length in output frames, and the colour of the frame behind everything;
//! - the camera keys (each eases to the next with the ease of its key), which move each layer
//!   that is not chrome;
//! - the layers, from bottom to top. A layer shows from its frame `start` to the frame before
//!   `stop`. A shape layer has the outline (cubic paths), its position and scale, and a fill and a
//!   stroke (colour, opacity, width). A picture layer places a picture of the scene with its
//!   position, rotation, scale and opacity;
//! - the pictures: the bytes of each file (PNG, JPEG, WebP, GIF or SVG), one time each.
//!
//! Each property is a track of keys. A key has a time in output frames (not always whole), and a
//! value. A key holds its value until the next key, or goes in a straight line to it (`hold`
//! false). Before the first key a track has the first value, and after the last key the last
//! value. The keys follow the rules of [`crate::keys`]: the retime of a move, one key for each
//! output frame at most (#565), and no linear key that the line between its neighbours gives
//! within a small error (#560).

use std::collections::HashSet;
use std::rc::Rc;

use aula_core::{ImageFile, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};

use crate::keys::{
    COLOR_ERROR, Encoding, Keying, OPACITY_ERROR, POINT_ERROR, Row, SCALE_ERROR, Timing, fit,
    picture_place, r2, r3, r4,
};
use crate::record::{Bez, Change, Look, Recording, Span};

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

/// A shape layer: an outline that its transform places (`translate(position) · scale(scale)`),
/// filled and then stroked.
#[derive(Clone, Debug, PartialEq)]
pub struct Shape {
    /// The outline, in the pixels of the layer.
    pub outline: Track<Outline>,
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

/// The outline of `look` in pixels, each point rounded to 0.001 px (as the Lottie file was:
/// Cairo's chords of an arc are near their limit, #470).
fn outline_of(look: &Look) -> Outline {
    look.paths.iter().map(path_of).collect()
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
    /// The scene of the recording, with `background` behind everything.
    pub fn scene(&self, background: [f64; 3]) -> Scene {
        let end = self.end.max(1);
        let open: HashSet<usize> = self.open.values().copied().collect();
        let stop_of =
            |s: usize| if open.contains(&s) { end } else { self.shown(self.spans[s].end) };
        let chrome: HashSet<usize> =
            self.chrome.iter().filter_map(|id| self.of_leaf.get(id)).flatten().copied().collect();
        let mut pictures: Vec<Picture> = Vec::new();
        let mut layers = Vec::new();
        let mut keying = Keying::default();
        let prune = !self.full;
        for &s in &self.order {
            let span = &self.spans[s];
            let (start, stop) = (self.shown(span.start), stop_of(s));
            if stop <= start {
                continue;
            }
            let content = match &span.changes[0].look.image {
                Some(file) => {
                    let at = match pictures.iter().position(|p| *p.bytes == **file) {
                        Some(at) => at,
                        None => {
                            pictures.push(Picture {
                                kind: PictureKind::of(&file.mime),
                                width: file.width,
                                height: file.height,
                                bytes: file.clone(),
                            });
                            pictures.len() - 1
                        }
                    };
                    Content::Picture(picture_layer(
                        &mut keying,
                        prune,
                        at as u32,
                        span,
                        &self.times,
                    ))
                }
                None => Content::Shape(shape_layer(&mut keying, prune, span, &self.times)),
            };
            layers.push(Layer {
                start: start as u32,
                stop: stop as u32,
                chrome: chrome.contains(&s),
                content,
            });
        }
        let (cx, cy) = (PIXEL_WIDTH as f64 / 2.0, PIXEL_HEIGHT as f64 / 2.0);
        let camera = self
            .camera
            .iter()
            .map(|k| CameraKey {
                frame: k.frame as f64,
                position: [r4(cx + k.view.shift[0] * SCALE), r4(cy - k.view.shift[1] * SCALE)],
                scale: r4((1.0 + k.view.zoom) * 100.0) / 100.0,
                ease: k.ease,
            })
            .collect();
        Scene {
            width: PIXEL_WIDTH,
            height: PIXEL_HEIGHT,
            frames: end as u32,
            background: background.map(|c| c as f32),
            camera,
            layers,
            pictures,
        }
    }
}

/// The shape layer of `span`: each look is a base outline and a transform of it.
fn shape_layer(keying: &mut Keying, prune: bool, span: &Span, times: &[f64]) -> Shape {
    const IDENTITY: [f64; 4] = [1.0, 1.0, 0.0, 0.0];
    let mut bases: Vec<(usize, Rc<Look>)> = Vec::new();
    let mut rows: Vec<Row> = Vec::new();
    let mut last: Option<Encoding> = None;
    for Change { frame, before, look } in &span.changes {
        let stroked = look.stroke[3] > 0.0;
        let moved = bases
            .last()
            .and_then(|(_, base)| fit(&base.paths, &look.paths))
            .filter(|m| !stroked || ((m[0] - m[1]).abs() < 1e-6 && m[0] > 1e-3));
        let moved = moved.unwrap_or_else(|| {
            bases.push((*frame, look.clone()));
            IDENTITY
        });
        let encoding = Encoding { base: bases.len() - 1, identity: moved == IDENTITY };
        let joined = last.is_some_and(|prev| prev.joins(&encoding, &bases));
        last = Some(encoding);
        let mut stroke = look.stroke;
        stroke[4] /= moved[0];
        rows.push(Row { frame: *frame, before: *before, joined, moved, fill: look.fill, stroke });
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
    let mut samples: Vec<(usize, Outline)> = Vec::new();
    for (frame, look) in &bases {
        sample(&mut samples, *frame, outline_of(look));
    }
    let outline = track(
        keying,
        &samples,
        &timing,
        error(POINT_ERROR).map(|e| (e, &outline_numbers as &dyn Fn(&_, &mut _))),
    );
    let ends = span.changes[0].look.ends;
    Shape { outline, position, scale, fill, stroke, cap: ends[0], join: ends[1] }
}

/// The picture layer of `span` (picture `picture`): its transform follows the corners of the
/// picture's path.
fn picture_layer(
    keying: &mut Keying,
    prune: bool,
    picture: u32,
    span: &Span,
    times: &[f64],
) -> PictureLayer {
    let file = span.changes[0].look.image.as_ref().expect("a picture span");
    let size = [f64::from(file.width), f64::from(file.height)];
    let mut rows: Vec<Row> = Vec::new();
    let mut places: Vec<([f64; 2], f64, [f64; 2], f64)> = Vec::new();
    for Change { frame, before, look } in &span.changes {
        let after = places.last().map_or(0.0, |p| p.1);
        let place = picture_place(look, size, after)
            .or_else(|| places.last().copied())
            .unwrap_or(([0.0, 0.0], 0.0, [0.0, 0.0], 0.0));
        let place = (place.0, place.1, place.2, if look.paths.is_empty() { 0.0 } else { place.3 });
        rows.push(Row {
            frame: *frame,
            before: *before,
            joined: !places.is_empty(),
            moved: [1.0, 1.0, 0.0, 0.0],
            fill: look.fill,
            stroke: look.stroke,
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
