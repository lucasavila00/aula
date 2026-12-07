//! A recording written as Lottie JSON, for lottie-web and velato. It goes when the web app and
//! the export draw the scene ([`crate::scene`]) (lucasavila00/aula#826).
//!
//! [`Recording::lottie`] writes one shape layer per span: the outline as bezier paths (`sh`),
//! the fill (`fl`) and stroke (`st`) colours and opacities, and the layer transform (position,
//! scale). A picture is an image layer with the file embedded as a data URL in the document's
//! assets.
//!
//! **The camera.** With keys of the camera, the first layer of the file is a null layer (`ty` 3)
//! with its anchor at the centre of the frame: its position and scale follow the keys, each
//! eased to the next with the ease of its key. Each layer that is not chrome has it as its
//! `parent`, so velato and lottie-web draw the same camera. With no keys (the mode `off`), the
//! file has no camera layer and no `parent`.

use std::collections::HashSet;
use std::rc::Rc;

use aula_core::{ImageFile, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_engine::camera::Key;
use aula_engine::chapter::FPS;
use base64::Engine as _;

use crate::keys::*;
use crate::record::*;

impl Recording {
    /// The Lottie document at the engine's [`FPS`], `background` behind everything, as JSON
    /// text. The text is written straight from the recording, with no tree of values in
    /// between: the keys are in the order of their bytes, and a number is written as
    /// `serde_json` writes it.
    pub fn lottie(&self, name: &str, background: [f64; 3]) -> String {
        let end = self.end.max(1);
        let mut w = Writer { prune: !self.full, ..Writer::default() };
        let open_spans: HashSet<usize> = self.open.values().copied().collect();
        let stop_of =
            |s: usize| if open_spans.contains(&s) { end } else { self.shown(self.spans[s].end) };
        let mut files: Vec<Rc<ImageFile>> = Vec::new();
        for &s in self.order.iter().rev() {
            let span = &self.spans[s];
            if stop_of(s) > self.shown(span.start)
                && let Some(file) = &span.changes[0].look.image
                && !files.contains(file)
            {
                files.push(file.clone());
            }
        }
        w.raw(r#"{"assets":["#);
        for (i, file) in files.iter().enumerate() {
            if i > 0 {
                w.raw(",");
            }
            w.raw(&format!(
                r#"{{"e":1,"h":{},"id":"image_{i}","p":"data:{};base64,"#,
                file.height, file.mime
            ));
            w.raw(&base64::engine::general_purpose::STANDARD.encode(&file.bytes));
            w.raw(&format!(r#"","u":"","w":{}}}"#, file.width));
        }
        w.raw(r#"],"ddd":0,"fr":"#);
        w.num(FPS);
        w.raw(&format!(r#","h":{PIXEL_HEIGHT},"ip":0,"layers":["#));
        // The camera layer is the first layer: each layer that is not chrome is its child.
        let camera = (!self.camera.is_empty()).then_some(1);
        let chrome: HashSet<usize> =
            self.chrome.iter().filter_map(|id| self.of_leaf.get(id)).flatten().copied().collect();
        let mut layers = 0;
        if let Some(index) = camera {
            camera_layer(&mut w, index, &self.camera, end);
            w.raw(",");
            layers += 1;
        }
        for &s in self.order.iter().rev() {
            let span = &self.spans[s];
            let start = self.shown(span.start);
            let stop = stop_of(s);
            if stop > start {
                layers += 1;
                let parent = camera.filter(|_| !chrome.contains(&s));
                let at = Place { index: layers, start, stop, parent };
                match &span.changes[0].look.image {
                    Some(file) => {
                        let id = files.iter().position(|f| f == file).expect("collected above");
                        image_layer(&mut w, at, id, span, &self.times);
                    }
                    None => layer(&mut w, at, span, &self.times),
                }
                w.raw(",");
            }
        }
        let (width, height) = (PIXEL_WIDTH as f64, PIXEL_HEIGHT as f64);
        let rect = Bez {
            v: vec![[0.0, 0.0], [width, 0.0], [width, height], [0.0, height]],
            i: vec![[0.0, 0.0]; 4],
            o: vec![[0.0, 0.0]; 4],
            closed: true,
        };
        w.raw(&format!(r#"{{"ao":0,"bm":0,"ddd":0,"ind":{},"ip":0,"ks":"#, layers + 1));
        w.raw(TRANSFORM_START);
        w.raw(r#"{"a":0,"k":[0.0,0.0]}"#);
        w.raw(TRANSFORM_MIDDLE);
        w.raw(r#"{"a":0,"k":[100.0,100.0]}}"#);
        w.raw(&format!(r#","nm":"background","op":{end},"shapes":[{{"it":["#));
        w.raw(r#"{"ks":{"a":0,"k":"#);
        w.path(&Uniform::of(std::iter::once(&rect)).view(&rect));
        w.raw(r#"},"ty":"sh"},{"c":{"a":0,"k":"#);
        w.floats(&[background[0], background[1], background[2], 1.0]);
        w.raw(r#"},"o":{"a":0,"k":100.0},"r":1,"ty":"fl"},"#);
        w.group_transform();
        w.raw(r#"],"nm":"background","ty":"gr"}],"sr":1,"st":0,"ty":4}],"nm":"#);
        w.string(name);
        w.raw(&format!(r#","op":{end},"v":"5.7.0","w":{PIXEL_WIDTH}}}"#));
        String::from_utf8(w.out).expect("the JSON is UTF-8")
    }
}

/// Where a layer is in the file: its index, its first output frame and the frame after its last,
/// and its parent (the camera layer), if any.
#[derive(Clone, Copy)]
struct Place {
    index: usize,
    start: usize,
    stop: usize,
    parent: Option<usize>,
}

impl Place {
    /// The parent of the layer, as the key after `op`.
    fn parent(&self) -> String {
        self.parent.map_or(String::new(), |p| format!(r#","parent":{p}"#))
    }
}

/// Writes the camera layer: a null layer (`ty` 3) with its anchor at the centre of the frame,
/// whose position and scale follow `keys`, from output frame 0 to `end`. Each key eases to the
/// next on the ease of its key, and the last key holds.
fn camera_layer(w: &mut Writer, index: usize, keys: &[Key], end: usize) {
    let (cx, cy) = (PIXEL_WIDTH as f64 / 2.0, PIXEL_HEIGHT as f64 / 2.0);
    let property = |w: &mut Writer, value: &dyn Fn(&Key) -> [f64; 2]| {
        w.raw(r#"{"a":1,"k":["#);
        for (k, key) in keys.iter().enumerate() {
            if k > 0 {
                w.raw(",");
            }
            if k + 1 == keys.len() {
                w.raw(r#"{"h":1,"s":"#);
            } else {
                w.raw(r#"{"i":{"x":"#);
                w.num(key.ease[2]);
                w.raw(r#","y":"#);
                w.num(key.ease[3]);
                w.raw(r#"},"o":{"x":"#);
                w.num(key.ease[0]);
                w.raw(r#","y":"#);
                w.num(key.ease[1]);
                w.raw(r#"},"s":"#);
            }
            w.floats(&value(key));
            w.raw(r#","t":"#);
            w.key_time(key.frame as f64);
            w.raw("}");
        }
        w.raw("]}");
    };
    w.raw(&format!(r#"{{"ao":0,"bm":0,"ddd":0,"ind":{index},"ip":0,"ks":{{"a":{{"a":0,"k":"#));
    w.floats(&[cx, cy]);
    w.raw(r#"},"o":{"a":0,"k":100.0},"p":"#);
    property(w, &|k| [r4(cx + k.view.shift[0] * SCALE), r4(cy - k.view.shift[1] * SCALE)]);
    w.raw(r#","r":{"a":0,"k":0.0},"s":"#);
    property(w, &|k| [r4((1.0 + k.view.zoom) * 100.0); 2]);
    w.raw(&format!(r#"}},"nm":"camera","op":{end},"sr":1,"st":0,"ty":3}}"#));
}

/// The path that a path property holds when it has no path: a point.
static NOTHING: Bez = Bez { v: Vec::new(), i: Vec::new(), o: Vec::new(), closed: false };

/// The paths of one property, as one vertex count and one closed flag.
///
/// lottie-web sizes a path from its first keyframe and never reads the vertex count or
/// closed flag of later ones: a contour that grows from nothing stays empty, and one
/// that gains or loses a vertex is cut or filled with stale points (broken glyphs after
/// a `transform` of text). So every keyframe is padded to the largest count with
/// zero-length curves at its last vertex, an empty one becomes a point, and when the
/// keyframes mix open and closed paths the closed ones are written open with an
/// explicit closing curve. The drawn outline does not change.
///
/// This is the rule; [`Uniform::view`] gives each path as it is written, with no copy.
#[derive(Clone, Copy)]
struct Uniform {
    /// Some path is open: the closed ones are open with a closing curve.
    open: bool,
    /// The vertex count.
    n: usize,
    /// The vertex of an empty path.
    point: Pt,
}

impl Uniform {
    fn of<'a>(paths: impl Iterator<Item = &'a Bez> + Clone) -> Uniform {
        let open = paths.clone().any(|p| !p.closed && !p.v.is_empty());
        let n = paths
            .clone()
            .map(|p| p.v.len() + usize::from(open && p.closed && !p.v.is_empty()))
            .max()
            .unwrap_or(0);
        let point = paths.into_iter().find_map(|p| p.v.first().copied()).unwrap_or([0.0, 0.0]);
        Uniform { open, n, point }
    }

    fn view<'a>(&self, path: &'a Bez) -> Padded<'a> {
        Padded { rule: *self, path, closing: self.open && path.closed && !path.v.is_empty() }
    }
}

/// One path as [`Uniform`] writes it.
#[derive(Clone, Copy)]
struct Padded<'a> {
    rule: Uniform,
    path: &'a Bez,
    /// The closing curve is written: the path is closed and the others are open.
    closing: bool,
}

impl Padded<'_> {
    fn closed(&self) -> bool {
        !self.rule.open
    }

    /// The vertices written before the padding.
    fn own(&self) -> usize {
        self.path.v.len() + usize::from(self.closing)
    }

    fn v(&self, j: usize) -> Pt {
        let p = self.path;
        if p.v.is_empty() {
            self.rule.point
        } else if j < p.v.len() {
            p.v[j]
        } else if self.closing {
            p.v[0]
        } else {
            p.v[p.v.len() - 1]
        }
    }

    fn i(&self, j: usize) -> Pt {
        let p = self.path;
        match j {
            0 if self.closing => [0.0, 0.0],
            _ if j < p.i.len() => p.i[j],
            _ if self.closing && j == p.i.len() => p.i[0],
            _ => [0.0, 0.0],
        }
    }

    fn o(&self, j: usize) -> Pt {
        let p = self.path;
        let own = self.own();
        // The tangent out of the last written vertex moves to the end of the padding.
        let last = if own > 0 && !self.closing { p.o[own - 1] } else { [0.0, 0.0] };
        if j + 1 == self.rule.n {
            last
        } else if j + 1 < own {
            p.o[j]
        } else {
            [0.0, 0.0]
        }
    }

    /// The same outline, to 0.001.
    fn same(&self, other: &Padded) -> bool {
        let close = |a: Pt, b: Pt| same(r3(a[0]), r3(b[0])) && same(r3(a[1]), r3(b[1]));
        self.rule.n == other.rule.n
            && self.closed() == other.closed()
            && (0..self.rule.n).all(|j| {
                close(self.v(j), other.v(j))
                    && close(self.i(j), other.i(j))
                    && close(self.o(j), other.o(j))
            })
    }
}

/// What a property holds at a keyframe.
#[derive(Clone, Copy)]
enum Value<'a> {
    /// A number, which a keyframe writes in an array.
    One(f64),
    /// Two numbers.
    Two([f64; 2]),
    /// Four numbers.
    Four([f64; 4]),
    /// A path, which a keyframe writes in an array.
    Path(Padded<'a>),
}

impl PartialEq for Value<'_> {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Value::One(a), Value::One(b)) => same(*a, *b),
            (Value::Two(a), Value::Two(b)) => a.iter().zip(b).all(|(a, b)| same(*a, *b)),
            (Value::Four(a), Value::Four(b)) => a.iter().zip(b).all(|(a, b)| same(*a, *b)),
            (Value::Path(a), Value::Path(b)) => a.same(b),
            _ => false,
        }
    }
}

/// The JSON text of the file.
#[derive(Default)]
struct Writer {
    out: Vec<u8>,
    /// The keyframes of the property that is written.
    keying: Keying,
    /// Whether a property leaves out the linear keyframes that a player interpolates.
    prune: bool,
}

impl Writer {
    fn raw(&mut self, text: &str) {
        self.out.extend_from_slice(text.as_bytes());
    }

    fn num(&mut self, x: f64) {
        serde_json::to_writer(&mut self.out, &x).expect("a Vec takes any bytes");
    }

    fn string(&mut self, text: &str) {
        serde_json::to_writer(&mut self.out, text).expect("a Vec takes any bytes");
    }

    fn floats(&mut self, xs: &[f64]) {
        self.raw("[");
        for (k, &x) in xs.iter().enumerate() {
            if k > 0 {
                self.raw(",");
            }
            self.num(x);
        }
        self.raw("]");
    }

    fn pt(&mut self, p: Pt) {
        self.raw("[");
        self.num(r3(p[0]));
        self.raw(",");
        self.num(r3(p[1]));
        self.raw("]");
    }

    /// A path, in the keys' order: `c`, `i`, `o`, `v`.
    fn path(&mut self, p: &Padded) {
        self.raw(r#"{"c":"#);
        self.raw(if p.closed() { "true" } else { "false" });
        for (head, which) in [(r#","i":["#, 0), (r#","o":["#, 1), (r#","v":["#, 2)] {
            self.raw(head);
            for j in 0..p.rule.n {
                if j > 0 {
                    self.raw(",");
                }
                self.pt(match which {
                    0 => p.i(j),
                    1 => p.o(j),
                    _ => p.v(j),
                });
            }
            self.raw("]");
        }
        self.raw("}");
    }

    /// A value, in an array when `wrap` and it is a number or a path.
    fn value(&mut self, v: &Value, wrap: bool) {
        match v {
            Value::One(x) if wrap => self.floats(&[*x]),
            Value::One(x) => self.num(*x),
            Value::Two(xs) => self.floats(xs),
            Value::Four(xs) => self.floats(xs),
            Value::Path(p) if wrap => {
                self.raw("[");
                self.path(p);
                self.raw("]");
            }
            Value::Path(p) => self.path(p),
        }
    }

    fn fixed(&mut self, v: &Value) {
        self.raw(r#"{"a":0,"k":"#);
        self.value(v, false);
        self.raw("}");
    }

    /// A keyframe time: a whole frame as an integer, else rounded to 1/10000 of a frame.
    fn key_time(&mut self, t: f64) {
        if t.fract() == 0.0 {
            use std::io::Write;
            write!(self.out, "{}", t as i64).expect("a Vec takes any bytes");
        } else {
            self.num(r4(t));
        }
    }

    fn group_transform(&mut self) {
        self.raw(r#"{"a":{"a":0,"k":[0.0,0.0]},"o":{"a":0,"k":100.0},"p":{"a":0,"k":[0.0,0.0]},"r":{"a":0,"k":0.0},"s":{"a":0,"k":[100.0,100.0]},"ty":"tr"}"#);
    }
}

impl Writer {
    /// An animated property from `(frame, value)` samples (recorded frames), written as JSON: the
    /// keyframes of [`Keying::place`], then, when the file is pruned, with the linear keyframes
    /// within `error` of the line between their neighbours left out ([`Keying::prune`]).
    fn property(&mut self, samples: &[(usize, Value)], timing: &Timing, error: f64) {
        if let [(_, only)] = samples {
            return self.fixed(only);
        }
        self.keying.place(|k| samples[k].0, samples.len(), timing);
        if self.prune {
            self.keying.prune(|k, out| samples[k].1.numbers(out), error);
        }
        self.raw(r#"{"a":1,"k":["#);
        for i in 0..self.keying.written.len() {
            let (t, hold, sample) = self.keying.written[i];
            if i > 0 {
                self.raw(",");
            }
            self.raw(if hold {
                r#"{"h":1,"s":"#
            } else {
                r#"{"i":{"x":1.0,"y":1.0},"o":{"x":0.0,"y":0.0},"s":"#
            });
            self.value(&samples[sample].1, true);
            self.raw(r#","t":"#);
            self.key_time(t);
            self.raw("}");
        }
        self.raw("]}");
    }
}

/// The start of the transform of a layer, up to its position.
const TRANSFORM_START: &str = r#"{"a":{"a":0,"k":[0.0,0.0]},"o":{"a":0,"k":100.0},"p":"#;
/// The part of the transform of a layer between its position and its scale.
const TRANSFORM_MIDDLE: &str = r#","r":{"a":0,"k":0.0},"s":"#;

impl Value<'_> {
    /// Every number that the value writes, in the order it writes them.
    fn numbers(&self, out: &mut Vec<f64>) {
        match self {
            Value::One(x) => out.push(*x),
            Value::Two(xs) => out.extend_from_slice(xs),
            Value::Four(xs) => out.extend_from_slice(xs),
            Value::Path(p) => {
                for j in 0..p.rule.n {
                    for pt in [p.i(j), p.o(j), p.v(j)] {
                        out.extend([r3(pt[0]), r3(pt[1])]);
                    }
                }
            }
        }
    }
}

/// Appends a sample, unless it holds the value of the sample before it.
fn sample<'a>(samples: &mut Vec<(usize, Value<'a>)>, frame: usize, value: Value<'a>) {
    if samples.last().is_none_or(|last| last.1 != value) {
        samples.push((frame, value));
    }
}

/// Writes the layer of `span` at `at` (shown from output frame `at.start` to `at.stop`); `times`
/// gives the output time of each recorded frame.
fn layer(w: &mut Writer, at: Place, span: &Span, times: &[f64]) {
    let Place { index, start, stop, .. } = at;
    // Split each look into a base path and a transform of it.
    const IDENTITY: [f64; 4] = [1.0, 1.0, 0.0, 0.0];
    let mut paths: Vec<(usize, Rc<Look>)> = Vec::new();
    let mut rows: Vec<Row> = Vec::new();
    let mut last: Option<Encoding> = None;
    for Change { frame, before, look } in &span.changes {
        let stroked = look.stroke[3] > 0.0;
        let moved = paths
            .last()
            .and_then(|(_, base)| fit(&base.paths, &look.paths))
            .filter(|m| !stroked || ((m[0] - m[1]).abs() < 1e-6 && m[0] > 1e-3));
        let moved = moved.unwrap_or_else(|| {
            paths.push((*frame, look.clone()));
            IDENTITY
        });
        let encoding = Encoding { base: paths.len() - 1, identity: moved == IDENTITY };
        let joined = last.is_some_and(|prev| prev.joins(&encoding, &paths));
        last = Some(encoding);
        let mut stroke = look.stroke;
        stroke[4] /= moved[0];
        rows.push(Row { frame: *frame, before: *before, joined, moved, fill: look.fill, stroke });
    }
    let timing = Timing { times, rows: &rows };
    let mut samples: Vec<(usize, Value)> = Vec::new();
    w.raw(&format!(r#"{{"ao":0,"bm":0,"ddd":0,"ind":{index},"ip":{start},"ks":"#));
    w.raw(TRANSFORM_START);
    for row in &rows {
        sample(&mut samples, row.frame, Value::Two([r2(row.moved[2]), r2(row.moved[3])]));
    }
    w.property(&samples, &timing, POINT_ERROR);
    w.raw(TRANSFORM_MIDDLE);
    samples.clear();
    for row in &rows {
        let scale = [r4(row.moved[0] * 100.0), r4(row.moved[1] * 100.0)];
        sample(&mut samples, row.frame, Value::Two(scale));
    }
    w.property(&samples, &timing, SCALE_ERROR);
    w.raw(&format!(r#"}},"nm":"leaf {index}","op":{stop}{},"shapes":[{{"it":["#, at.parent()));

    let count = paths.iter().map(|p| p.1.paths.len()).max().unwrap_or(0);
    for k in 0..count {
        let rule = Uniform::of(paths.iter().map(|p| path_of(&p.1, k)));
        samples.clear();
        for (frame, look) in &paths {
            sample(&mut samples, *frame, Value::Path(rule.view(path_of(look, k))));
        }
        w.raw(r#"{"ks":"#);
        w.property(&samples, &timing, POINT_ERROR);
        w.raw(r#","ty":"sh"},"#);
    }
    let any_stroke = rows.iter().any(|r| r.stroke[3] > 0.0);
    let any_fill = rows.iter().any(|r| r.fill[3] > 0.0);
    // Lottie draws earlier items on top: stroke above fill, as the engine draws. The miter
    // limit is Cairo's default (Manim sets none).
    let mut track = |w: &mut Writer, get: &dyn Fn(&Row) -> Value<'static>, error: f64| {
        samples.clear();
        for row in &rows {
            sample(&mut samples, row.frame, get(row));
        }
        w.property(&samples, &timing, error);
    };
    if any_stroke {
        let ends = span.changes[0].look.ends;
        w.raw(r#"{"c":"#);
        track(
            w,
            &|r| Value::Four([r4(r.stroke[0]), r4(r.stroke[1]), r4(r.stroke[2]), 1.0]),
            COLOR_ERROR,
        );
        w.raw(&format!(r#","lc":{},"lj":{},"ml":10,"o":"#, ends[0], ends[1]));
        track(w, &|r| Value::One(r2(r.stroke[3] * 100.0)), OPACITY_ERROR);
        w.raw(r#","ty":"st","w":"#);
        track(w, &|r| Value::One(r2(r.stroke[4])), POINT_ERROR);
        w.raw("},");
    }
    if any_fill {
        w.raw(r#"{"c":"#);
        track(w, &|r| Value::Four([r4(r.fill[0]), r4(r.fill[1]), r4(r.fill[2]), 1.0]), COLOR_ERROR);
        w.raw(r#","o":"#);
        track(w, &|r| Value::One(r2(r.fill[3] * 100.0)), OPACITY_ERROR);
        w.raw(r#","r":1,"ty":"fl"},"#);
    }
    w.group_transform();
    w.raw(r#"],"nm":"leaf","ty":"gr"}],"sr":1,"st":0,"ty":4}"#);
}

/// Writes the image layer of `span` (a picture of asset `image_{asset}`) at `at`: the layer
/// transform follows the corners of the picture's path.
fn image_layer(w: &mut Writer, at: Place, asset: usize, span: &Span, times: &[f64]) {
    let Place { index, start, stop, .. } = at;
    let file = span.changes[0].look.image.as_ref().expect("an image span");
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
    let mut samples: Vec<(usize, Value)> = Vec::new();
    w.raw(&format!(r#"{{"ao":0,"bm":0,"ddd":0,"ind":{index},"ip":{start},"ks":{{"a":{{"a":0,"k":[0.0,0.0]}},"o":"#));
    let mut track = |w: &mut Writer,
                     get: &dyn Fn(&([f64; 2], f64, [f64; 2], f64)) -> Value<'static>,
                     error: f64| {
        samples.clear();
        for (row, place) in rows.iter().zip(&places) {
            sample(&mut samples, row.frame, get(place));
        }
        w.property(&samples, &timing, error);
    };
    track(w, &|p| Value::One(r2(p.3 * 100.0)), OPACITY_ERROR);
    w.raw(r#","p":"#);
    track(w, &|p| Value::Two([r2(p.0[0]), r2(p.0[1])]), POINT_ERROR);
    w.raw(r#","r":"#);
    track(w, &|p| Value::One(r4(p.1)), SCALE_ERROR);
    w.raw(r#","s":"#);
    track(w, &|p| Value::Two([r4(p.2[0] * 100.0), r4(p.2[1] * 100.0)]), SCALE_ERROR);
    w.raw(&format!(
        r#"}},"nm":"image {index}","op":{stop}{},"refId":"image_{asset}","sr":1,"st":0,"ty":2}}"#,
        at.parent()
    ));
}

/// Path `k` of `look`, or a point when it has fewer.
fn path_of(look: &Look, k: usize) -> &Bez {
    look.paths.get(k).unwrap_or(&NOTHING)
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_core::shapes::rectangle;
    use aula_core::{Color, Mob};
    use serde_json::{Value as Json, json};

    /// The file of `r`, parsed.
    fn document(r: &Recording) -> Json {
        serde_json::from_str(&r.lottie("t", [0.0, 0.0, 0.0])).unwrap()
    }

    #[test]
    fn a_moving_rectangle_is_one_path_and_position_keyframes() {
        let mut r = Recording::default();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&rect));
        }
        rect.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&rect));
        let doc = document(&r);
        let leaf = &doc["layers"][0];
        assert_eq!(leaf["op"], 4);
        let shapes = &leaf["shapes"][0]["it"];
        assert_eq!(shapes[0]["ks"]["a"], 0, "the path stays fixed");
        let keys = leaf["ks"]["p"]["k"].as_array().unwrap();
        // Hold at 0, start moving at 2, arrive at 3 (about 60 px per unit).
        assert_eq!(keys.len(), 3);
        assert_eq!(keys[2]["t"], 3);
        assert_eq!(keys[2]["s"], json!([60.05, 0.0]));
    }

    #[test]
    fn bring_to_back_changes_the_layer_on_top() {
        use aula_core::anim::Stage;
        let red = rectangle(1.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let blue = rectangle(1.0, 1.0).set_fill(Color::hex("#0000FF"), 1.0);
        let mut stage = Stage { mobjects: vec![red.clone(), blue.clone()], foreground: vec![] };
        let mut r = Recording::default();
        r.frame(&stage.mobjects);
        r.frame(&stage.mobjects);
        stage.bring_to_back(std::slice::from_ref(&blue));
        r.frame(&stage.mobjects);
        r.frame(&stage.mobjects);
        let doc = document(&r);
        // The fill colour of the first layer (the top one) drawn at frame `f`.
        let top = |f: u64| {
            let layer = doc["layers"]
                .as_array()
                .unwrap()
                .iter()
                .find(|l| l["ip"].as_u64().unwrap() <= f && f < l["op"].as_u64().unwrap())
                .unwrap();
            let items = layer["shapes"][0]["it"].as_array().unwrap();
            items.iter().find(|i| i["ty"] == "fl").unwrap()["c"]["k"].clone()
        };
        assert_eq!(top(1), json!([0.0, 0.0, 1.0, 1.0]), "blue is on top before");
        assert_eq!(top(2), json!([1.0, 0.0, 0.0, 1.0]), "red is on top after");
    }

    #[test]
    fn longest_increasing_keeps_the_most_in_order() {
        assert_eq!(longest_increasing(&[1, 0, 2, 3]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[3, 0, 1, 2]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[]), Vec::<bool>::new());
    }

    /// lottie-web keeps the vertex count and closed flag of a path's first keyframe, so
    /// every keyframe of a path must share them (a text `transform` changes the glyph
    /// contours: "other" into "not compressed" drew broken letters).
    #[test]
    fn text_transform_path_keyframes_share_vertex_count_and_closed_flag() {
        use aula_core::anim::{Stage, transform};
        use aula_core::text::text;
        let white = Color::hex("#FFFFFF");
        let from = text("other", 18.0, white, false);
        let to = text("not compressed", 18.0, white, false).shift([0.5, -0.3]);
        let mut stage = Stage { mobjects: vec![from.clone()], foreground: vec![] };
        let mut r = Recording::default();
        r.frame(&stage.mobjects);
        let mut anim = transform(&from, &to);
        anim.0.begin(&mut stage);
        for k in 1..=8 {
            anim.0.interpolate(k as f64 / 8.0, &mut stage);
            r.frame(&stage.mobjects);
        }
        anim.0.finish(&mut stage);
        r.frame(&stage.mobjects);
        r.frame(&stage.mobjects);
        let doc = document(&r);
        let mut animated_paths = 0;
        for layer in doc["layers"].as_array().unwrap() {
            for item in layer["shapes"][0]["it"].as_array().unwrap() {
                if item["ty"] == "fl" {
                    assert_eq!(item["r"], 1, "nonzero, as the engine fills");
                }
                if item["ty"] != "sh" || item["ks"]["a"] != 1 {
                    continue;
                }
                animated_paths += 1;
                let keys = item["ks"]["k"].as_array().unwrap();
                let first = &keys[0]["s"][0];
                for key in keys {
                    let s = &key["s"][0];
                    for field in ["v", "i", "o"] {
                        assert_eq!(
                            s[field].as_array().unwrap().len(),
                            first["v"].as_array().unwrap().len(),
                            "vertex count of {field} at frame {}",
                            key["t"]
                        );
                    }
                    assert_eq!(s["c"], first["c"], "closed flag at frame {}", key["t"]);
                }
            }
        }
        assert!(animated_paths > 0, "the transform keyframes glyph paths");
    }

    /// #338: `GrowFromCenter` is a pure scale, which the layer writes as a transform of a small
    /// path. A later morph into another shape goes back to path keyframes at scale 1. A player
    /// interpolates the path and the transform alone, so a segment where both change draws a
    /// picture that neither frame has (a large, shifted cup between two frames). No segment of
    /// a layer may interpolate the path and the transform together.
    #[test]
    fn a_layer_never_interpolates_its_path_and_its_transform_together() {
        use aula_core::anim::{Stage, grow_from_center, replacement_transform};
        use aula_core::shapes::polyline;
        let gold = Color::hex("#EBB24C");
        let cup = |w: f64| {
            polyline(&[[-w / 2.0, 1.1], [-w / 2.0, 0.0], [w / 2.0, 0.0], [w / 2.0, 1.1]])
                .set_stroke(gold, 4.0, 1.0)
        };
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
        let doc = document(&r);
        // Whether `prop` changes between frame `t` and `t + 1` by interpolation.
        let moves = |prop: &Json, t: u64| {
            if prop["a"] != 1 {
                return false;
            }
            let keys = prop["k"].as_array().unwrap();
            keys.windows(2).any(|w| {
                w[0]["t"].as_u64().unwrap() <= t
                    && t < w[1]["t"].as_u64().unwrap()
                    && w[0]["h"] != 1
                    && w[0]["s"] != w[1]["s"]
            })
        };
        let layers = doc["layers"].as_array().unwrap();
        // The layer of `big`, which grows and then morphs (`small` replaces it at the end).
        let cup_layer = layers.iter().find(|l| l["ks"]["s"]["a"] == 1).unwrap();
        let path = &cup_layer["shapes"][0]["it"][0]["ks"];
        let (p, s) = (&cup_layer["ks"]["p"], &cup_layer["ks"]["s"]);
        assert_eq!(path["a"], 1, "the morph keyframes the path");
        assert_eq!(s["a"], 1, "the growth keyframes the scale");
        for t in 0..r.frames() as u64 {
            assert!(
                !(moves(path, t) && (moves(p, t) || moves(s, t))),
                "frame {t}: the path and the transform interpolate together"
            );
        }
    }

    /// The intervals of output time where `prop` interpolates between two different values.
    fn segments(prop: &Json) -> Vec<(f64, f64)> {
        if prop["a"] != 1 {
            return vec![];
        }
        let keys = prop["k"].as_array().unwrap();
        keys.windows(2)
            .filter(|w| w[0]["h"] != 1 && w[0]["s"] != w[1]["s"])
            .map(|w| (w[0]["t"].as_f64().unwrap(), w[1]["t"].as_f64().unwrap()))
            .collect()
    }

    /// A part of a move: 17 frames on the tape, compressed to the output frames 2 to 6 after
    /// the whole frames 0 and 1. A rectangle moves on each tape frame.
    #[test]
    fn a_compressed_part_keeps_its_keyframes_between_whole_frames() {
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
        assert_eq!(r.frames(), 8);
        let doc = document(&r);
        let layer = &doc["layers"][0];
        assert_eq!((layer["ip"].as_u64(), layer["op"].as_u64()), (Some(0), Some(8)));
        let keys = layer["ks"]["p"]["k"].as_array().unwrap();
        let t: Vec<f64> = keys.iter().map(|k| k["t"].as_f64().unwrap()).collect();
        // A hold at 0, the start of the motion at frame 1, the samples of the tape between
        // whole frames, and the last sample of the part on frame 6.
        assert_eq!(&t[..2], [0.0, 1.0]);
        assert!(t.iter().any(|t| t.fract() != 0.0), "{t:?}");
        assert!(t.windows(2).all(|w| w[0] < w[1]), "{t:?}");
        assert_eq!(keys.last().unwrap()["t"], 6);
        // Two units to the right (60 pixels a unit), on the last frame of the part.
        let x = keys.last().unwrap()["s"][0].as_f64().unwrap();
        assert!((x - 120.1).abs() < 0.02, "{x}");
        // One keyframe for each output frame, not four.
        for frame in 1..6 {
            let inside = t.iter().filter(|&&t| t > f64::from(frame) && t <= f64::from(frame + 1));
            assert!(inside.count() <= 1, "frame {frame}: {t:?}");
        }
    }

    /// The keyframes `(time, value, hold)` of a property of numbers, after [`prune`].
    fn pruned(keys: &[(f64, f64, bool)], error: f64) -> Vec<(f64, f64, bool)> {
        let mut written: Vec<(f64, bool, usize)> =
            keys.iter().enumerate().map(|(k, key)| (key.0, key.2, k)).collect();
        prune(&mut written, |k, out| out.push(keys[k].1), error, &mut Pruning::default());
        written.iter().map(|&(t, hold, k)| (t, keys[k].1, hold)).collect()
    }

    fn times_of(keys: &[(f64, f64, bool)]) -> Vec<f64> {
        keys.iter().map(|k| k.0).collect()
    }

    #[test]
    fn prune_leaves_out_the_keyframes_on_the_line() {
        let keys: Vec<_> = (0..10).map(|k| (f64::from(k), f64::from(k) * 3.0, k == 9)).collect();
        let out = pruned(&keys, 0.01);
        assert_eq!(times_of(&out), [0.0, 9.0]);
        assert!(out[1].2);
    }

    #[test]
    fn prune_follows_the_time_of_the_keyframes_not_their_count() {
        // Even steps in value at uneven times are not a line.
        let times = [0.0, 1.0, 2.0, 6.0, 7.0];
        let keys: Vec<_> = times.iter().enumerate().map(|(k, &t)| (t, k as f64, k == 4)).collect();
        // The keyframe at 1 is on the line of its neighbours at 0 and 2, but not of the end.
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 2.0, 6.0, 7.0]);
    }

    #[test]
    fn prune_keeps_a_curve_and_its_corner() {
        let xs = [0.0, 1.0, 4.0, 9.0, 16.0, 17.0, 18.0, 19.0, 20.0];
        let keys: Vec<_> = xs.iter().enumerate().map(|(k, &x)| (k as f64, x, k == 8)).collect();
        // The squares are a curve (no keyframe is on the line of its neighbours) and the
        // corner at 16 stays. The straight stretch after it goes.
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 1.0, 2.0, 3.0, 4.0, 8.0]);
    }

    #[test]
    fn prune_keeps_every_hold_and_the_keyframe_after_it() {
        let keys = [
            (0.0, 0.0, false),
            (1.0, 1.0, false),
            (2.0, 2.0, true),
            (3.0, 2.0, false),
            (4.0, 2.0, false),
            (5.0, 2.0, true),
            (6.0, 7.0, true),
        ];
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 2.0, 3.0, 5.0, 6.0]);
    }

    #[test]
    fn prune_does_not_add_the_error_of_each_drop() {
        // A slow ramp: each keyframe is 0.004 from the line of its neighbours, but the
        // keyframes of a long stretch drift 0.04 from the line of the ends.
        let before: Vec<_> =
            (0..21).map(|k| (f64::from(k), f64::from(k * k) * 0.0002, k == 20)).collect();
        let out = pruned(&before, 0.01);
        assert!(out.len() > 2);
        let at = |keys: &[(f64, f64, bool)], t: f64| {
            let k = keys.iter().rposition(|k| k.0 <= t).unwrap();
            let next = (k + 1).min(keys.len() - 1);
            let ((t0, x0, _), (t1, x1, _)) = (keys[k], keys[next]);
            if t1 > t0 { x0 + (x1 - x0) * (t - t0) / (t1 - t0) } else { x0 }
        };
        for k in &before {
            assert!((at(&out, k.0) - at(&before, k.0)).abs() <= 0.01 + 1e-9, "t={}", k.0);
        }
    }

    #[test]
    fn a_pruned_move_has_a_few_keyframes_and_the_full_one_has_each() {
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
            document(&r)
        };
        let (full, pruned) = (make(false), make(true));
        let count = |doc: &Json| doc["layers"][0]["ks"]["p"]["k"].as_array().unwrap().len();
        assert!(count(&full) >= 5, "{}", count(&full));
        assert!(count(&pruned) <= 3, "{}", count(&pruned));
        let end = |doc: &Json| {
            doc["layers"][0]["ks"]["p"]["k"].as_array().unwrap().last().unwrap().clone()
        };
        assert_eq!(end(&full), end(&pruned));
    }

    /// #565: many layers move on a part whose tape frames are half an output frame apart (the
    /// compression of the first of two equal parts of a move). Each property has one keyframe for
    /// each output frame, so the file grows with the frame count, not with the tape.
    #[test]
    fn a_move_with_many_layers_has_one_keyframe_for_each_output_frame() {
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
        let keyframes = |step: f64| {
            let mut r = Recording::new(false);
            r.record(&rects, Some(0), &none);
            let tape = (f64::from(frames) / step) as i64;
            for _ in 0..tape {
                for rect in &rects {
                    rect.shift([0.01, 0.0]);
                }
                r.record(&rects, None, &none);
            }
            let times: Vec<f64> = (0..tape).map(|k| 0.0 + (k + 1) as f64 * step).collect();
            r.retime(&times);
            r.record(&rects, Some(frames as usize + 1), &none);
            let doc = document(&r);
            let mut counts = Vec::new();
            for layer in doc["layers"].as_array().unwrap() {
                if layer["ks"]["p"]["a"] != 1 {
                    continue;
                }
                let keys = layer["ks"]["p"]["k"].as_array().unwrap();
                let t: Vec<f64> = keys.iter().map(|k| k["t"].as_f64().unwrap()).collect();
                for frame in 0..frames {
                    let inside =
                        t.iter().filter(|&&t| t > f64::from(frame) && t <= f64::from(frame + 1));
                    assert!(inside.count() <= 1, "step {step}, frame {frame}: {t:?}");
                }
                counts.push(keys.len());
            }
            counts
        };
        let whole = keyframes(1.0);
        let half = keyframes(0.5);
        let quarter = keyframes(0.25);
        assert_eq!(whole.len(), layers as usize);
        assert_eq!(half, whole);
        assert_eq!(quarter, whole);
    }

    /// #340 on a compressed tape: the growth and the morph of
    /// `a_layer_never_interpolates_its_path_and_its_transform_together`, each frame at half an
    /// output frame. The thinning leaves out keyframes, but no segment interpolates the path and
    /// the transform together.
    #[test]
    fn a_compressed_layer_never_interpolates_its_path_and_its_transform_together() {
        use aula_core::anim::{Stage, grow_from_center, replacement_transform};
        use aula_core::shapes::polyline;
        let none = HashSet::new();
        let gold = Color::hex("#EBB24C");
        let cup = |w: f64| {
            polyline(&[[-w / 2.0, 1.1], [-w / 2.0, 0.0], [w / 2.0, 0.0], [w / 2.0, 1.1]])
                .set_stroke(gold, 4.0, 1.0)
        };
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
        let doc = document(&r);
        let layers = doc["layers"].as_array().unwrap();
        let cup_layer = layers.iter().find(|l| l["ks"]["s"]["a"] == 1).unwrap();
        let path = segments(&cup_layer["shapes"][0]["it"][0]["ks"]);
        let transform: Vec<(f64, f64)> =
            [segments(&cup_layer["ks"]["p"]), segments(&cup_layer["ks"]["s"])].concat();
        assert!(!path.is_empty() && !transform.is_empty());
        for &(a, b) in &path {
            for &(c, d) in &transform {
                assert!(b.min(d) - a.max(c) <= 1e-9, "path {a}..{b} and transform {c}..{d}");
            }
        }
    }

    /// The bytes of the file: the order of the keys, the number formats and the keyframes of a
    /// moving, stroked and filled rectangle that morphs into a circle on a compressed tape.
    #[test]
    fn the_file_has_these_exact_bytes() {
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
        let file = r.lottie("golden", [0.1, 0.2, 0.3]);
        assert_eq!(file, include_str!("../fixtures/morph.json"));
    }

    fn empty_bez() -> Bez {
        Bez { v: vec![], i: vec![], o: vec![], closed: false }
    }

    /// The paths of a property as they are written, in whole.
    fn uniform_paths(paths: Vec<Bez>) -> Vec<Bez> {
        let rule = Uniform::of(paths.iter());
        paths
            .iter()
            .map(|p| {
                let p = rule.view(p);
                Bez {
                    v: (0..rule.n).map(|j| p.v(j)).collect(),
                    i: (0..rule.n).map(|j| p.i(j)).collect(),
                    o: (0..rule.n).map(|j| p.o(j)).collect(),
                    closed: p.closed(),
                }
            })
            .collect()
    }

    #[test]
    fn uniform_paths_pad_without_changing_the_outline() {
        let tri = Bez {
            v: vec![[0.0, 0.0], [10.0, 0.0], [0.0, 10.0]],
            i: vec![[1.0, 1.0], [0.0, 0.0], [0.0, 0.0]],
            o: vec![[0.0, 0.0], [0.0, 0.0], [2.0, 2.0]],
            closed: true,
        };
        let line = Bez {
            v: vec![[0.0, 0.0], [5.0, 5.0]],
            i: vec![[0.0, 0.0]; 2],
            o: vec![[0.0, 0.0]; 2],
            closed: false,
        };
        let out = uniform_paths(vec![empty_bez(), tri.clone(), line]);
        assert!(out.iter().all(|p| p.v.len() == 4 && !p.closed));
        // The empty path is a point; the closed triangle is open with its closing curve.
        assert!(out[0].v.iter().all(|&v| v == [0.0, 0.0]));
        assert_eq!(out[1].v, vec![[0.0, 0.0], [10.0, 0.0], [0.0, 10.0], [0.0, 0.0]]);
        assert_eq!(out[1].o[2], [2.0, 2.0]);
        assert_eq!(out[1].i[3], [1.0, 1.0]);
        // The open line gains a zero-length curve at its end.
        assert_eq!(out[2].v[3], [5.0, 5.0]);
        // All closed: padding keeps the closing curve's tangent on the last vertex.
        let out = uniform_paths(vec![tri.clone(), Bez { closed: true, ..empty_bez() }]);
        assert!(out.iter().all(|p| p.closed && p.v.len() == 3));
        assert_eq!(out[0], tri);
    }

    fn picture(width: u32, height: u32) -> aula_core::Mob {
        aula_core::shapes::image(aula_core::ImageFile {
            path: "a.png".into(),
            mime: "image/png".into(),
            width,
            height,
            bytes: vec![1, 2, 3],
        })
    }

    #[test]
    fn a_picture_is_an_image_layer_with_its_asset_and_a_picture_that_moves_is_keyframes() {
        let mut r = Recording::default();
        let pic = picture(200, 100);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&pic));
        }
        pic.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&pic));
        let doc = document(&r);
        let assets = doc["assets"].as_array().unwrap();
        assert_eq!(assets.len(), 1);
        assert_eq!(assets[0]["p"], "data:image/png;base64,AQID");
        assert_eq!((assets[0]["w"].clone(), assets[0]["h"].clone()), (json!(200), json!(100)));
        let layer = &doc["layers"][0];
        assert_eq!(layer["ty"], 2);
        assert_eq!(layer["refId"], assets[0]["id"]);
        assert_eq!(layer["ks"]["p"]["k"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn two_pictures_of_one_file_share_an_asset() {
        let mut r = Recording::default();
        let (a, b) = (picture(2, 2), picture(2, 2));
        b.shift([2.0, 0.0]);
        r.frame(&[a, b]);
        let doc = document(&r);
        assert_eq!(doc["assets"].as_array().unwrap().len(), 1);
        assert_eq!(doc["layers"].as_array().unwrap().iter().filter(|l| l["ty"] == 2).count(), 2);
    }

    #[test]
    fn real_clock_replaced_children_are_recorded_during_a_move() {
        use aula_core::Mob;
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
        let doc = document(&r);
        // Visible filled layers (ignoring empty holder / background): one per dot lifetime:
        // initial [0, 1), frame-1 child [1, 2), frame-2 child [2, 4).
        let dots: Vec<(u64, u64)> = doc["layers"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|l| l["nm"] != "background")
            .filter(|l| l["shapes"][0]["it"].as_array().unwrap().iter().any(|it| it["ty"] == "fl"))
            .map(|l| (l["ip"].as_u64().unwrap(), l["op"].as_u64().unwrap()))
            .collect();
        assert_eq!(dots.len(), 3, "expected 3 dot spans, got {dots:?}");
        assert!(dots.contains(&(0, 1)), "initial dot should close at frame 1: {dots:?}");
        assert!(dots.contains(&(1, 2)), "frame-1 dot should cover [1, 2): {dots:?}");
        assert!(dots.contains(&(2, 4)), "frame-2 dot should cover [2, 4): {dots:?}");
    }

    #[test]
    fn real_clock_replaced_children_close_when_parent_leaves_mid_move() {
        use aula_core::Mob;
        use aula_core::shapes::circle;
        let holder = Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0)]);
        let mut r = Recording::default();
        r.frame(std::slice::from_ref(&holder));
        // Part 0 (frame 1): holder is on stage. Part 1 (frame 2): holder was removed.
        let held: HashSet<usize> = holder.family().iter().map(Mob::id).collect();
        r.record(std::slice::from_ref(&holder), None, &held);
        r.record(&[], None, &HashSet::new());
        r.retime(&[1.0, 2.0]);
        // Frame 1: holder replaces its child.
        let fresh =
            Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0).shift([1.0, 0.0])]);
        holder.become_copy_of(&fresh);
        r.real(1, &holder.family());
        // Frame 2: holder has left the stage, so no real-clock leaves are active.
        r.real(2, &[]);
        r.frame(&[]);
        let doc = document(&r);
        let dots: Vec<(u64, u64)> = doc["layers"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|l| l["nm"] != "background")
            .filter(|l| l["shapes"][0]["it"].as_array().unwrap().iter().any(|it| it["ty"] == "fl"))
            .map(|l| (l["ip"].as_u64().unwrap(), l["op"].as_u64().unwrap()))
            .collect();
        assert_eq!(dots.len(), 2, "expected 2 dot spans, got {dots:?}");
        assert!(dots.contains(&(0, 1)), "initial dot should close at frame 1: {dots:?}");
        assert!(dots.contains(&(1, 2)), "frame-1 dot should close at frame 2: {dots:?}");
    }
}
