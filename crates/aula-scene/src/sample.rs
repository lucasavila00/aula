//! The sampler: frame `k` of a scene as a flat command buffer. The web app (Canvas 2D, in a render
//! worker) and the export (vello_cpu) run this same code, so they show the same scene at the same
//! time.
//!
//! The buffer is `u32` words, and a number is the bits of an `f32`. Each command starts with its
//! op:
//!
//! | Op | Words after the op |
//! | --- | --- |
//! | [`op::CLEAR`] | the colour of the frame: red, green, blue |
//! | [`op::FILL`] | the path (see below), the transform `a b c d e f`, red, green, blue, opacity |
//! | [`op::STROKE`] | the path, the transform, red, green, blue, opacity, the width, `cap + (join << 8)` |
//! | [`op::PICTURE`] | the picture, the transform, the opacity |
//!
//! A path is two words: its id and the word where its outline starts (the form of
//! [`crate::binary`]). An id that is not 0 is a key of the scene: the outline is in the words of
//! the scene, and it is the same on each frame that shows that key, so a painter can keep what it
//! made of it. Id 0 is an outline between two keys, in the geometry buffer of this frame
//! ([`Frame::geometry`]). A fill fills all the paths of the outline with the non-zero rule; a
//! stroke strokes each path (a miter join has the limit 10). The transform maps the pixels of the
//! layer to the pixels of the frame: `x' = a x + c y + e`, `y' = b x + d y + f`. A picture is drawn
//! from (0, 0) to its size in pixels.
//!
//! The sampler keeps its buffers: after the first frame, a frame does not allocate
//! ([`Sampler::new`] sizes them for the frame that needs the most).

use crate::binary::{CHROME, FILL, LayerRef, PICTURE, STROKE, SceneView, TrackRef, slot};

/// The ops of the commands.
pub mod op {
    /// Fill the frame with a colour.
    pub const CLEAR: u32 = 0;
    /// Fill an outline.
    pub const FILL: u32 = 1;
    /// Stroke an outline.
    pub const STROKE: u32 = 2;
    /// Draw a picture.
    pub const PICTURE: u32 = 3;
}

/// The most words of one layer's commands: a fill and a stroke.
const LAYER_WORDS: usize = 13 + 15;

/// Where a track is at a time: on key `key`, or between `key` and the next at `w` (0 to 1).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum At {
    Key(u32),
    Between(u32, f64),
}

/// Where `track` is at time `t`.
pub(crate) fn locate(scene: &SceneView, track: TrackRef, t: f64) -> At {
    let (first, count) = (track.first, track.count);
    if count <= 1 || t <= scene.key(first).time {
        return At::Key(first);
    }
    // The last key at or before `t`.
    let (mut lo, mut hi) = (0, count);
    while hi - lo > 1 {
        let mid = (lo + hi) / 2;
        if scene.key(first + mid).time <= t {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let key = first + lo;
    if lo + 1 == count {
        return At::Key(key);
    }
    let (a, b) = (scene.key(key), scene.key(key + 1));
    if a.hold || t <= a.time {
        return At::Key(key);
    }
    At::Between(key, (t - a.time) / (b.time - a.time))
}

/// The `N` numbers of `track` at time `t`.
pub(crate) fn numbers<const N: usize>(scene: &SceneView, track: TrackRef, t: f64) -> [f64; N] {
    let read = |key: u32| {
        let at = scene.key(key).value;
        std::array::from_fn(|k| f64::from(scene.float(at + k as u32)))
    };
    match locate(scene, track, t) {
        At::Key(key) => read(key),
        At::Between(key, w) => {
            let (a, b): ([f64; N], [f64; N]) = (read(key), read(key + 1));
            std::array::from_fn(|k| a[k] + w * (b[k] - a[k]))
        }
    }
}

/// A 2D affine transform: `x' = a x + c y + e`, `y' = b x + d y + f`.
type Affine = [f64; 6];

const IDENTITY: Affine = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];

/// `m · n`: `n` first.
fn mul(m: Affine, n: Affine) -> Affine {
    [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ]
}

/// The sampler of one scene ([the module](self)). It owns the scene buffer.
pub struct Sampler {
    bytes: Vec<u8>,
    commands: Vec<u32>,
    geometry: Vec<u32>,
}

/// The command buffer of one frame.
#[derive(Clone, Copy, Debug)]
pub struct Frame<'a> {
    /// The commands.
    pub commands: &'a [u32],
    /// The outlines between keys, which the commands with path id 0 point into.
    pub geometry: &'a [u32],
}

impl Sampler {
    /// The sampler of the scene buffer `bytes`, or why it is not a scene of this build. It sizes
    /// its buffers for the frame with the most commands and outlines between keys.
    pub fn new(bytes: Vec<u8>) -> Result<Sampler, String> {
        let scene = SceneView::new(&bytes)?;
        // The words that each layer can need on one frame, added over the layers that show
        // together (a sweep over their starts and stops).
        let mut events: Vec<(u32, i64)> = Vec::with_capacity(2 * scene.layers());
        let mut commands_most = 0usize;
        let mut geometry: Vec<(u32, i64)> = Vec::with_capacity(2 * scene.layers());
        for i in 0..scene.layers() {
            let layer = scene.layer(i);
            events.push((layer.start, 1));
            events.push((layer.stop, -1));
            let track = layer.tracks[slot::OUTLINE];
            let moving = (0..track.count).any(|k| !scene.key(track.first + k).hold);
            if layer.flags & PICTURE == 0 && moving {
                let most = (0..track.count)
                    .map(|k| scene.outline_words(scene.key(track.first + k).value))
                    .max()
                    .unwrap_or(0);
                geometry.push((layer.start, i64::from(most)));
                geometry.push((layer.stop, -i64::from(most)));
            }
        }
        let peak = |events: &mut Vec<(u32, i64)>| {
            // A layer stops before the next one starts at the same frame.
            events.sort_by_key(|e| (e.0, e.1));
            let (mut now, mut most) = (0i64, 0i64);
            for e in events.iter() {
                now += e.1;
                most = most.max(now);
            }
            most as usize
        };
        commands_most += 4 + LAYER_WORDS * peak(&mut events);
        let geometry_most = peak(&mut geometry);
        Ok(Sampler {
            bytes,
            commands: Vec::with_capacity(commands_most),
            geometry: Vec::with_capacity(geometry_most),
        })
    }

    /// The scene buffer.
    pub fn bytes(&self) -> &[u8] {
        &self.bytes
    }

    /// The scene, read in place.
    pub fn scene(&self) -> SceneView<'_> {
        SceneView::new(&self.bytes).expect("checked in `new`")
    }

    /// The commands of output frame `k` (at 60 frames a second).
    pub fn frame(&mut self, k: u32) -> Frame<'_> {
        let scene = SceneView::new(&self.bytes).expect("checked in `new`");
        let t = f64::from(k);
        let (commands, geometry) = (&mut self.commands, &mut self.geometry);
        commands.clear();
        geometry.clear();
        commands.push(op::CLEAR);
        commands.extend(scene.background().map(f32::to_bits));
        let camera = camera_at(&scene, t);
        for i in 0..scene.layers() {
            let layer = scene.layer(i);
            if k < layer.start || k >= layer.stop {
                continue;
            }
            let view = if layer.flags & CHROME != 0 { IDENTITY } else { camera };
            if layer.flags & PICTURE != 0 {
                picture(&scene, &layer, t, view, commands);
            } else {
                shape(&scene, &layer, t, view, commands, geometry);
            }
        }
        Frame { commands, geometry }
    }

    /// The commands of the last frame of [`Sampler::frame`].
    pub fn last(&self) -> Frame<'_> {
        Frame { commands: &self.commands, geometry: &self.geometry }
    }
}

/// The transform of the camera at time `t`; the identity with no camera.
fn camera_at(scene: &SceneView, t: f64) -> Affine {
    let n = scene.camera_keys();
    if n == 0 {
        return IDENTITY;
    }
    let (w, h) = (f64::from(scene.width()), f64::from(scene.height()));
    let mut key = scene.camera_key(0);
    let (mut position, mut scale) = ([key[1], key[2]], key[3]);
    if t > key[0] {
        for i in 1..n {
            let next = scene.camera_key(i);
            if t <= next[0] {
                let e = aula_engine::camera::ease(
                    [key[4], key[5], key[6], key[7]],
                    (t - key[0]) / (next[0] - key[0]),
                );
                position = [key[1] + e * (next[1] - key[1]), key[2] + e * (next[2] - key[2])];
                scale = key[3] + e * (next[3] - key[3]);
                break;
            }
            key = next;
            (position, scale) = ([key[1], key[2]], key[3]);
        }
    }
    // translate(position) · scale(scale) · translate(-centre)
    let (cx, cy) = (w / 2.0, h / 2.0);
    [scale, 0.0, 0.0, scale, position[0] - scale * cx, position[1] - scale * cy]
}

fn push_transform(commands: &mut Vec<u32>, m: Affine) {
    commands.extend(m.map(|x| (x as f32).to_bits()));
}

fn picture(scene: &SceneView, layer: &LayerRef, t: f64, view: Affine, commands: &mut Vec<u32>) {
    let [opacity] = numbers::<1>(scene, layer.tracks[slot::OPACITY], t);
    if opacity <= 0.0 {
        return;
    }
    let [x, y] = numbers::<2>(scene, layer.tracks[slot::POSITION], t);
    let [sx, sy] = numbers::<2>(scene, layer.tracks[slot::SCALE], t);
    let [degrees] = numbers::<1>(scene, layer.tracks[slot::ROTATION], t);
    let (sin, cos) = degrees.to_radians().sin_cos();
    let m = mul(view, [cos * sx, sin * sx, -sin * sy, cos * sy, x, y]);
    commands.push(op::PICTURE);
    commands.push(layer.extra);
    push_transform(commands, m);
    commands.push((opacity as f32).to_bits());
}

fn shape(
    scene: &SceneView,
    layer: &LayerRef,
    t: f64,
    view: Affine,
    commands: &mut Vec<u32>,
    geometry: &mut Vec<u32>,
) {
    let paint = |color: usize, opacity: usize| {
        let [a] = numbers::<1>(scene, layer.tracks[opacity], t);
        (a > 0.0).then(|| (numbers::<3>(scene, layer.tracks[color], t), a))
    };
    let fill =
        if layer.flags & FILL != 0 { paint(slot::FILL_COLOR, slot::FILL_OPACITY) } else { None };
    let stroke = if layer.flags & STROKE != 0 {
        paint(slot::STROKE_COLOR, slot::STROKE_OPACITY)
            .map(|p| (p, numbers::<1>(scene, layer.tracks[slot::STROKE_WIDTH], t)[0]))
            .filter(|(_, w)| *w > 0.0)
    } else {
        None
    };
    if fill.is_none() && stroke.is_none() {
        return;
    }
    let [x, y] = numbers::<2>(scene, layer.tracks[slot::POSITION], t);
    let [sx, sy] = numbers::<2>(scene, layer.tracks[slot::SCALE], t);
    let m = mul(view, [sx, 0.0, 0.0, sy, x, y]);
    let path = outline(scene, layer.tracks[slot::OUTLINE], t, geometry);
    if let Some((color, opacity)) = fill {
        commands.extend([op::FILL, path[0], path[1]]);
        push_transform(commands, m);
        commands.extend(color.map(|c| (c as f32).to_bits()));
        commands.push((opacity as f32).to_bits());
    }
    if let Some(((color, opacity), width)) = stroke {
        commands.extend([op::STROKE, path[0], path[1]]);
        push_transform(commands, m);
        commands.extend(color.map(|c| (c as f32).to_bits()));
        commands.push((opacity as f32).to_bits());
        commands.push((width as f32).to_bits());
        commands.push(layer.extra);
    }
}

/// The path of the outline of `track` at `t`: the id and the word of a key of the scene, or id 0
/// and the word in `geometry` of an outline between two keys.
fn outline(scene: &SceneView, track: TrackRef, t: f64, geometry: &mut Vec<u32>) -> [u32; 2] {
    let (key, w) = match locate(scene, track, t) {
        At::Key(key) => return [key + 1, scene.key(key).value],
        At::Between(key, w) => (key, w),
    };
    let (a, b) = (scene.key(key).value, scene.key(key + 1).value);
    let n = scene.outline_words(a);
    // Two outlines interpolate only with the same paths and points (the rules of the keys).
    let same = n == scene.outline_words(b) && {
        let (mut i, paths) = (1, scene.word(a));
        let mut same = paths == scene.word(b);
        for _ in 0..paths {
            if !same {
                break;
            }
            same = scene.word(a + i) == scene.word(b + i)
                && scene.word(a + i + 1) == scene.word(b + i + 1);
            i += 2 + 2 * scene.word(a + i);
        }
        same
    };
    if !same {
        return [key + 1, a];
    }
    let at = geometry.len() as u32;
    let paths = scene.word(a);
    geometry.push(paths);
    let mut i = 1;
    for _ in 0..paths {
        let points = scene.word(a + i);
        geometry.extend([points, scene.word(a + i + 1)]);
        i += 2;
        for k in 0..2 * points {
            let (p, q) = (f64::from(scene.float(a + i + k)), f64::from(scene.float(b + i + k)));
            geometry.push(((p + w * (q - p)) as f32).to_bits());
        }
        i += 2 * points;
    }
    [0, at]
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::collections::HashSet;
    use std::rc::Rc;

    use aula_core::Color;
    use aula_core::anim::Stage;
    use aula_core::shapes::rectangle;
    use aula_engine::FrameSink;
    use aula_engine::camera::{EASE, Key, View};

    use super::*;
    use crate::{Recorder, Recording};

    /// One command, as numbers: the op, then its words (a number as `f32`).
    #[derive(Debug, PartialEq)]
    struct Command {
        op: u32,
        path: [u32; 2],
        transform: [f32; 6],
        color: [f32; 4],
    }

    fn f(w: u32) -> f32 {
        f32::from_bits(w)
    }

    /// The commands of `frame`, after the clear.
    fn commands(frame: Frame) -> Vec<Command> {
        let c = frame.commands;
        assert_eq!(c[0], op::CLEAR);
        let mut out = vec![];
        let mut i = 4;
        while i < c.len() {
            let t = |k: usize| std::array::from_fn(|j| f(c[k + j]));
            match c[i] {
                op::FILL | op::STROKE => {
                    let color = [f(c[i + 9]), f(c[i + 10]), f(c[i + 11]), f(c[i + 12])];
                    out.push(Command {
                        op: c[i],
                        path: [c[i + 1], c[i + 2]],
                        transform: t(i + 3),
                        color,
                    });
                    i += if c[i] == op::FILL { 13 } else { 15 };
                }
                op::PICTURE => {
                    let color = [0.0, 0.0, 0.0, f(c[i + 8])];
                    out.push(Command { op: c[i], path: [c[i + 1], 0], transform: t(i + 2), color });
                    i += 9;
                }
                other => panic!("op {other}"),
            }
        }
        out
    }

    /// The fill commands of `frame`.
    fn fills(frame: Frame) -> Vec<Command> {
        commands(frame).into_iter().filter(|c| c.op == op::FILL).collect()
    }

    fn sampler(r: &Recording) -> Sampler {
        let bytes = r.scene([0.0, 0.0, 0.0]).to_bytes();
        Sampler::new(bytes).unwrap()
    }

    #[test]
    fn a_moving_rectangle_keeps_its_path_and_moves_its_transform() {
        let mut r = Recording::default();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&rect));
        }
        rect.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&rect));
        let mut s = sampler(&r);
        assert_eq!(s.scene().frames(), 4);
        let at = |s: &mut Sampler, k| fills(s.frame(k));
        let (first, last) = (at(&mut s, 0), at(&mut s, 3));
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].color, [1.0, 0.0, 0.0, 1.0]);
        // The same key of the outline: the same path id, and only the transform moves (about
        // 60 px per unit).
        assert_eq!(first[0].path, last[0].path);
        assert_ne!(first[0].path[0], 0);
        assert_eq!(first[0].transform[4], 0.0);
        assert_eq!(last[0].transform[4], 60.05);
        // Halfway between frames 2 and 3.
        assert_eq!(at(&mut s, 2)[0].transform[4], 0.0);
    }

    #[test]
    fn bring_to_back_changes_the_layer_on_top() {
        let red = rectangle(1.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let blue = rectangle(1.0, 1.0).set_fill(Color::hex("#0000FF"), 1.0);
        let mut stage = Stage { mobjects: vec![red.clone(), blue.clone()], foreground: vec![] };
        let mut r = Recording::default();
        r.frame(&stage.mobjects);
        r.frame(&stage.mobjects);
        stage.bring_to_back(std::slice::from_ref(&blue));
        r.frame(&stage.mobjects);
        r.frame(&stage.mobjects);
        let mut s = sampler(&r);
        let top = |s: &mut Sampler, k| fills(s.frame(k)).last().unwrap().color;
        assert_eq!(top(&mut s, 1), [0.0, 0.0, 1.0, 1.0], "blue is on top before");
        assert_eq!(top(&mut s, 2), [1.0, 0.0, 0.0, 1.0], "red is on top after");
    }

    #[test]
    fn a_morph_draws_an_outline_between_its_keys() {
        use aula_core::anim::transform;
        let from = rectangle(1.0, 1.0).set_fill(Color::hex("#FFFFFF"), 1.0);
        let to = aula_core::shapes::circle(1.0).set_fill(Color::hex("#FFFFFF"), 1.0);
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
        let mut s = sampler(&r);
        let ids: Vec<u32> = (0..10).map(|k| fills(s.frame(k))[0].path[0]).collect();
        // The first and the last look are keys of the scene; the morph changes the path.
        assert_ne!(ids[0], 0);
        assert_ne!(ids[0], ids[9]);
        assert_eq!(ids[8], ids[9], "the last key holds");
    }

    #[test]
    fn a_line_between_two_keys_is_in_the_geometry_of_the_frame() {
        use crate::scene::{Content, Key as K, Layer, Path, Scene, Shape};
        let key = |time: f64, hold: bool, value| K { time, hold, value };
        let path = |x: f32| {
            vec![Path { closed: false, points: vec![[0.0, 0.0], [x, 0.0], [x, 0.0], [x, 0.0]] }]
        };
        fn one<T>(value: T) -> Vec<K<T>> {
            vec![K { time: 0.0, hold: true, value }]
        }
        let scene = Scene {
            width: 100,
            height: 100,
            frames: 3,
            background: [0.0; 3],
            camera: vec![],
            pictures: vec![],
            layers: vec![Layer {
                start: 0,
                stop: 3,
                chrome: false,
                content: Content::Shape(Shape {
                    outline: vec![key(0.0, false, path(10.0)), key(2.0, true, path(30.0))],
                    position: one([0.0, 0.0]),
                    scale: one([1.0, 1.0]),
                    fill: None,
                    stroke: Some(crate::scene::Stroke {
                        paint: crate::scene::Paint {
                            color: one([1.0, 1.0, 1.0]),
                            opacity: one(1.0),
                        },
                        width: one(2.0),
                    }),
                    cap: 1,
                    join: 1,
                }),
            }],
        };
        let mut s = Sampler::new(scene.to_bytes()).unwrap();
        let frame = s.frame(1);
        let c = commands(frame);
        assert_eq!(c[0].op, op::STROKE);
        assert_eq!(c[0].path, [0, 0]);
        let g = frame.geometry;
        // One path of 4 points, open, from (0, 0) to (20, 0).
        assert_eq!(&g[..3], &[1, 4, 0]);
        assert_eq!(f(g[3 + 6]), 20.0);
        // At a key: the scene's own outline.
        assert_ne!(commands(s.frame(2))[0].path[0], 0);
    }

    #[test]
    fn the_camera_moves_the_content_and_not_the_chrome() {
        let recording = Rc::new(RefCell::new(Recording::default()));
        let mut sink = Recorder(recording.clone());
        let bar = rectangle(3.0, 0.4).set_fill(Color::hex("#FFFFFF"), 1.0).shift([-5.0, 3.4]);
        let box_ = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let ids: Vec<usize> = bar.family().iter().map(|m| m.id()).collect();
        sink.chrome(&ids);
        for at in 0..120 {
            sink.frame(&[bar.clone(), box_.clone()], Some(at), &HashSet::new());
        }
        let away = View { zoom: 0.5, shift: [1.0, 0.0] };
        sink.camera(&[
            Key { frame: 30, view: View::default(), ease: EASE },
            Key { frame: 60, view: away, ease: EASE },
        ]);
        let mut s = sampler(&recording.borrow());
        let identity = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
        let at = |s: &mut Sampler, k| fills(s.frame(k));
        assert!(at(&mut s, 10).iter().all(|c| c.transform == identity), "at rest");
        let moved = at(&mut s, 75);
        assert_eq!(moved[0].transform, identity, "the chrome stays");
        assert_eq!(moved[1].transform[0], 1.5, "the content is 1.5 times as large");
        // The centre (427, 240) goes 60 px to the right.
        let e = 427.0 + aula_core::SCALE - 1.5 * 427.0;
        assert!((f64::from(moved[1].transform[4]) - e).abs() < 1e-3);
    }

    #[test]
    fn a_picture_is_a_command_with_its_place() {
        let file = aula_core::ImageFile {
            path: "p.png".into(),
            mime: "image/png".into(),
            width: 40,
            height: 20,
            bytes: vec![1, 2, 3],
        };
        let pic = aula_core::shapes::image(file);
        let mut r = Recording::default();
        r.frame(std::slice::from_ref(&pic));
        r.frame(std::slice::from_ref(&pic));
        let mut s = sampler(&r);
        let c = commands(s.frame(1));
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].op, op::PICTURE);
        assert_eq!(c[0].color[3], 1.0);
        let scene = s.scene();
        assert_eq!(scene.pictures(), 1);
        assert_eq!(scene.picture(0).bytes, &[1, 2, 3]);
        // 2 units high and 4 wide: about 240 px for 40 px, a scale of 6.
        assert!((c[0].transform[0] - 240.2 / 40.0).abs() < 1e-3, "{:?}", c[0].transform);
    }

    #[test]
    fn a_scene_of_another_format_is_refused() {
        let mut bytes = Recording::default().scene([0.0; 3]).to_bytes();
        bytes[4] = 99;
        let error = Sampler::new(bytes).err().unwrap();
        assert!(error.contains("format 99"), "{error}");
        assert!(Sampler::new(b"not a scene".to_vec()).is_err());
    }
}
