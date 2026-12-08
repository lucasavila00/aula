//! The binary form of a scene: one little-endian buffer that the engine writes
//! ([`Scene::to_bytes`]) and the sampler reads in place ([`SceneView`]). No JSON at any step.
//!
//! The buffer has a header, then sections, each at an offset that is a multiple of 8:
//!
//! | Section | Record |
//! | --- | --- |
//! | header | 20 `u32`: the magic `AULS`, [`FORMAT`], the width, height and frames, the background (3 `f32`), the counts of layers, camera keys, pictures, keys, words and bytes, then the offset of each section |
//! | layers | 22 `u32` each: `start`, `stop`, the flags ([`CHROME`], [`PICTURE`], [`FILL`], [`STROKE`]), the cap and join (`cap + (join << 8)`) or the picture, then 9 tracks ([`slot`]) as (first key, key count) |
//! | camera | 8 `f64` each: the frame, the position (x, y), the scale, the ease (`x1`, `y1`, `x2`, `y2`) |
//! | pictures | 6 `u32` each: the kind ([`PictureKind`]), the width, the height, the offset and the length of the file in the bytes section, and 0 |
//! | keys | 16 bytes each: the time (`f64`), the word where the value starts, and 1 for a hold. The outlines of a shape are records of this section too (time 0, a hold), in their order |
//! | words | `u32` or `f32`: the values of the keys |
//! | bytes | the picture files |
//!
//! A value of a track of numbers is its `f32` numbers. A value of the `morph` track is two words:
//! the outline `k` (`u32`) and the share `w` (`f32`) of the way to outline `k + 1`
//! ([`crate::scene::Morph`]). An outline is the number of paths, then for each path the number of
//! points and 1 when it is closed, then the points (x, y in `f32`): the start, then the two
//! handles and the end of each cubic. A shape stores each of its outlines one time, and the
//! `morph` track gives the outline of each frame: a straight morph is its two end outlines and
//! one number for each frame.

use crate::scene::{CameraKey, Content, Layer, Morph, Outline, Picture, PictureKind, Scene, Track};

/// The version of the binary form. The reader takes only this version: the engine and the
/// sampler of one build agree.
pub const FORMAT: u32 = 2;

const MAGIC: u32 = u32::from_le_bytes(*b"AULS");
const HEADER: usize = 20 * 4;
const LAYER: usize = 22 * 4;
/// The tracks of a layer record.
pub const TRACKS: usize = 9;
const CAMERA: usize = 8 * 8;
const PICTURE_SIZE: usize = 6 * 4;
const KEY: usize = 16;

/// A layer flag: the chrome, which the camera does not move.
pub const CHROME: u32 = 1;
/// A layer flag: a picture layer.
pub const PICTURE: u32 = 2;
/// A layer flag: a shape layer with a fill.
pub const FILL: u32 = 4;
/// A layer flag: a shape layer with a stroke.
pub const STROKE: u32 = 8;

/// The tracks of a layer, by their place in its record.
pub mod slot {
    /// The outlines of a shape: (first record, count) in the keys section.
    pub const OUTLINE: usize = 0;
    /// The position of a shape or a picture.
    pub const POSITION: usize = 1;
    /// The scale of a shape or a picture.
    pub const SCALE: usize = 2;
    /// The fill colour of a shape; the rotation of a picture.
    pub const FILL_COLOR: usize = 3;
    /// The rotation of a picture (degrees).
    pub const ROTATION: usize = 3;
    /// The fill opacity of a shape; the opacity of a picture.
    pub const FILL_OPACITY: usize = 4;
    /// The opacity of a picture.
    pub const OPACITY: usize = 4;
    /// The stroke colour of a shape.
    pub const STROKE_COLOR: usize = 5;
    /// The stroke opacity of a shape.
    pub const STROKE_OPACITY: usize = 6;
    /// The stroke width of a shape.
    pub const STROKE_WIDTH: usize = 7;
    /// The outline that a shape draws: `k + w` ([`crate::scene::Morph`]).
    pub const MORPH: usize = 8;
}

fn align(n: usize) -> usize {
    n.div_ceil(8) * 8
}

/// The writer of the sections of keys and words.
#[derive(Default)]
struct Writer {
    keys: Vec<u8>,
    words: Vec<u32>,
    count: u32,
}

impl Writer {
    /// Writes the keys of `track`, each value with `value`; the track as (first key, count).
    fn track<T>(&mut self, track: &Track<T>, value: impl Fn(&T, &mut Vec<u32>)) -> [u32; 2] {
        let first = self.count;
        for key in track {
            self.keys.extend(key.time.to_le_bytes());
            self.keys.extend((self.words.len() as u32).to_le_bytes());
            self.keys.extend(u32::from(key.hold).to_le_bytes());
            value(&key.value, &mut self.words);
            self.count += 1;
        }
        [first, track.len() as u32]
    }

    /// Writes `outlines` as records of the keys section (time 0, a hold); them as (first, count).
    fn outlines(&mut self, outlines: &[Outline]) -> [u32; 2] {
        let first = self.count;
        for o in outlines {
            self.keys.extend(0.0f64.to_le_bytes());
            self.keys.extend((self.words.len() as u32).to_le_bytes());
            self.keys.extend(1u32.to_le_bytes());
            outline(o, &mut self.words);
            self.count += 1;
        }
        [first, outlines.len() as u32]
    }
}

fn morph(m: &Morph, out: &mut Vec<u32>) {
    out.extend([m.k, m.w.to_bits()]);
}

fn floats<const N: usize>(x: &[f32; N], out: &mut Vec<u32>) {
    out.extend(x.iter().map(|x| x.to_bits()));
}

fn float(x: &f32, out: &mut Vec<u32>) {
    out.push(x.to_bits());
}

fn outline(o: &Outline, out: &mut Vec<u32>) {
    out.push(o.len() as u32);
    for path in o {
        out.push(path.points.len() as u32);
        out.push(u32::from(path.closed));
        for p in &path.points {
            out.extend([p[0].to_bits(), p[1].to_bits()]);
        }
    }
}

/// The fields of the header of a scene that are not counts.
pub(crate) struct Head {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) frames: u32,
    pub(crate) background: [f32; 3],
}

impl Scene {
    /// The scene as one little-endian buffer ([the module](self)).
    pub fn to_bytes(&self) -> Vec<u8> {
        let head = Head {
            width: self.width,
            height: self.height,
            frames: self.frames,
            background: self.background,
        };
        bytes_of(
            &head,
            &self.camera,
            self.layers.iter().map(|layer| (layer, layer.chrome)),
            &self.pictures,
        )
    }
}

/// The buffer of a scene with `head`, `camera`, the layers (each with its chrome flag) and the
/// `pictures` ([the module](self)).
pub(crate) fn bytes_of<'a>(
    head: &Head,
    camera_keys: &[CameraKey],
    all: impl Iterator<Item = (&'a Layer, bool)>,
    pictures_of: &[Picture],
) -> Vec<u8> {
    let mut w = Writer::default();
    let mut layers: Vec<u8> = Vec::new();
    let mut count: u32 = 0;
    for (layer, chrome) in all {
        count += 1;
        let mut tracks = [[0u32; 2]; TRACKS];
        let (flags, extra) = match &layer.content {
            Content::Shape(s) => {
                tracks[slot::OUTLINE] = w.outlines(&s.outlines);
                tracks[slot::MORPH] = w.track(&s.morph, morph);
                tracks[slot::POSITION] = w.track(&s.position, floats);
                tracks[slot::SCALE] = w.track(&s.scale, floats);
                let mut flags = 0;
                if let Some(fill) = &s.fill {
                    flags |= FILL;
                    tracks[slot::FILL_COLOR] = w.track(&fill.color, floats);
                    tracks[slot::FILL_OPACITY] = w.track(&fill.opacity, float);
                }
                if let Some(stroke) = &s.stroke {
                    flags |= STROKE;
                    tracks[slot::STROKE_COLOR] = w.track(&stroke.paint.color, floats);
                    tracks[slot::STROKE_OPACITY] = w.track(&stroke.paint.opacity, float);
                    tracks[slot::STROKE_WIDTH] = w.track(&stroke.width, float);
                }
                (flags, u32::from(s.cap) | u32::from(s.join) << 8)
            }
            Content::Picture(p) => {
                tracks[slot::POSITION] = w.track(&p.position, floats);
                tracks[slot::SCALE] = w.track(&p.scale, floats);
                tracks[slot::ROTATION] = w.track(&p.rotation, float);
                tracks[slot::OPACITY] = w.track(&p.opacity, float);
                (PICTURE, p.picture)
            }
        };
        let flags = flags | if chrome { CHROME } else { 0 };
        for x in [layer.start, layer.stop, flags, extra] {
            layers.extend(x.to_le_bytes());
        }
        for t in tracks {
            layers.extend(t[0].to_le_bytes());
            layers.extend(t[1].to_le_bytes());
        }
    }
    let mut camera: Vec<u8> = Vec::with_capacity(camera_keys.len() * CAMERA);
    for k in camera_keys {
        let xs = [k.frame, k.position[0], k.position[1], k.scale];
        for x in xs.iter().chain(&k.ease) {
            camera.extend(x.to_le_bytes());
        }
    }
    let mut pictures: Vec<u8> = Vec::new();
    let mut files: Vec<u8> = Vec::new();
    for p in pictures_of {
        let at = files.len() as u32;
        files.extend(&p.bytes.bytes);
        files.resize(align(files.len()), 0);
        let len = p.bytes.bytes.len() as u32;
        for x in [p.kind as u32, p.width, p.height, at, len, 0] {
            pictures.extend(x.to_le_bytes());
        }
    }
    let offsets = {
        let mut at = HEADER;
        let mut place = |len: usize| {
            let here = at;
            at = align(at + len);
            here as u32
        };
        [
            place(layers.len()),
            place(camera.len()),
            place(pictures.len()),
            place(w.keys.len()),
            place(w.words.len() * 4),
            place(files.len()),
        ]
    };
    let mut out: Vec<u8> = Vec::with_capacity(offsets[5] as usize + files.len());
    let header = [
        MAGIC,
        FORMAT,
        head.width,
        head.height,
        head.frames,
        head.background[0].to_bits(),
        head.background[1].to_bits(),
        head.background[2].to_bits(),
        count,
        camera_keys.len() as u32,
        pictures_of.len() as u32,
        w.count,
        w.words.len() as u32,
        files.len() as u32,
    ];
    for x in header.iter().chain(&offsets) {
        out.extend(x.to_le_bytes());
    }
    let sections: [&[u8]; 4] = [&layers, &camera, &pictures, &w.keys];
    for (k, section) in sections.iter().enumerate() {
        out.resize(offsets[k] as usize, 0);
        out.extend_from_slice(section);
    }
    out.resize(offsets[4] as usize, 0);
    for x in &w.words {
        out.extend(x.to_le_bytes());
    }
    out.resize(offsets[5] as usize, 0);
    out.extend_from_slice(&files);
    out
}

/// A track of a layer: its first key and its number of keys.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TrackRef {
    /// The index of the first key.
    pub first: u32,
    /// The number of keys; 0 for no track.
    pub count: u32,
}

/// A key of a track, read in place.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KeyRef {
    /// The time in output frames.
    pub time: f64,
    /// The word where its value starts.
    pub value: u32,
    /// The value holds until the next key.
    pub hold: bool,
}

/// A layer, read in place.
#[derive(Clone, Copy, Debug)]
pub struct LayerRef {
    /// The first output frame where it shows.
    pub start: u32,
    /// The output frame after the last one where it shows.
    pub stop: u32,
    /// [`CHROME`], [`PICTURE`], [`FILL`] and [`STROKE`].
    pub flags: u32,
    /// The cap and the join of a shape (`cap | join << 8`), or the picture of a picture layer.
    pub extra: u32,
    /// The tracks, by [`slot`].
    pub tracks: [TrackRef; TRACKS],
}

/// A picture, read in place.
#[derive(Clone, Copy, Debug)]
pub struct PictureRef<'a> {
    /// The type of the file.
    pub kind: PictureKind,
    /// The size in pixels.
    pub width: u32,
    /// The size in pixels.
    pub height: u32,
    /// The file.
    pub bytes: &'a [u8],
    /// The byte offset of the file in the buffer.
    pub at: usize,
}

/// A scene buffer, read in place. [`SceneView::new`] checks the header and the sizes of the
/// sections; the reads after it do not fail on a buffer that [`Scene::to_bytes`] wrote.
#[derive(Clone, Copy)]
pub struct SceneView<'a> {
    bytes: &'a [u8],
    head: [u32; 20],
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().expect("4 bytes"))
}

fn f64_at(bytes: &[u8], at: usize) -> f64 {
    f64::from_le_bytes(bytes[at..at + 8].try_into().expect("8 bytes"))
}

impl<'a> SceneView<'a> {
    /// A view of `bytes`, or why it is not a scene of this build.
    pub fn new(bytes: &'a [u8]) -> Result<SceneView<'a>, String> {
        if bytes.len() < HEADER {
            return Err("the scene is shorter than its header".into());
        }
        let mut head = [0u32; 20];
        for (k, h) in head.iter_mut().enumerate() {
            *h = u32_at(bytes, k * 4);
        }
        if head[0] != MAGIC {
            return Err("the bytes are not an aula scene".into());
        }
        if head[1] != FORMAT {
            return Err(format!(
                "the scene has format {}, and this build reads format {FORMAT}: build the scene and \
                 the sampler from the same aula",
                head[1]
            ));
        }
        let sizes = [
            head[8] as usize * LAYER,
            head[9] as usize * CAMERA,
            head[10] as usize * PICTURE_SIZE,
            head[11] as usize * KEY,
            head[12] as usize * 4,
            head[13] as usize,
        ];
        for (k, size) in sizes.iter().enumerate() {
            let at = head[14 + k] as usize;
            if !at.is_multiple_of(8) || at.checked_add(*size).is_none_or(|end| end > bytes.len()) {
                return Err("a section of the scene is out of its buffer".into());
            }
        }
        Ok(SceneView { bytes, head })
    }

    /// The width of the frame in pixels.
    pub fn width(&self) -> u32 {
        self.head[2]
    }

    /// The height of the frame in pixels.
    pub fn height(&self) -> u32 {
        self.head[3]
    }

    /// Output frames: one more than the last.
    pub fn frames(&self) -> u32 {
        self.head[4]
    }

    /// The colour behind everything.
    pub fn background(&self) -> [f32; 3] {
        [5, 6, 7].map(|k| f32::from_bits(self.head[k]))
    }

    /// The number of layers.
    pub fn layers(&self) -> usize {
        self.head[8] as usize
    }

    /// The number of camera keys.
    pub fn camera_keys(&self) -> usize {
        self.head[9] as usize
    }

    /// The number of pictures.
    pub fn pictures(&self) -> usize {
        self.head[10] as usize
    }

    /// The byte offset of the words section: the painter reads the outlines of the scene there.
    pub fn words_at(&self) -> usize {
        self.head[18] as usize
    }

    /// The number of words.
    pub fn words(&self) -> usize {
        self.head[12] as usize
    }

    /// Layer `i`, from the bottom.
    pub fn layer(&self, i: usize) -> LayerRef {
        let at = self.head[14] as usize + i * LAYER;
        let w = |k: usize| u32_at(self.bytes, at + 4 * k);
        let mut tracks = [TrackRef { first: 0, count: 0 }; TRACKS];
        for (k, t) in tracks.iter_mut().enumerate() {
            *t = TrackRef { first: w(4 + 2 * k), count: w(5 + 2 * k) };
        }
        LayerRef { start: w(0), stop: w(1), flags: w(2), extra: w(3), tracks }
    }

    /// Camera key `i`: the frame, the position, the scale and the ease.
    pub fn camera_key(&self, i: usize) -> [f64; 8] {
        let at = self.head[15] as usize + i * CAMERA;
        let mut out = [0.0; 8];
        for (k, x) in out.iter_mut().enumerate() {
            *x = f64_at(self.bytes, at + 8 * k);
        }
        out
    }

    /// Picture `i`.
    pub fn picture(&self, i: usize) -> PictureRef<'a> {
        let at = self.head[16] as usize + i * PICTURE_SIZE;
        let w = |k: usize| u32_at(self.bytes, at + 4 * k);
        let kind = match w(0) {
            2 => PictureKind::Jpeg,
            3 => PictureKind::Webp,
            4 => PictureKind::Gif,
            5 => PictureKind::Svg,
            _ => PictureKind::Png,
        };
        let start = self.head[19] as usize + w(3) as usize;
        PictureRef {
            kind,
            width: w(1),
            height: w(2),
            bytes: &self.bytes[start..start + w(4) as usize],
            at: start,
        }
    }

    /// Key `i` of the scene.
    pub fn key(&self, i: u32) -> KeyRef {
        let at = self.head[17] as usize + i as usize * KEY;
        KeyRef {
            time: f64_at(self.bytes, at),
            value: u32_at(self.bytes, at + 8),
            hold: u32_at(self.bytes, at + 12) != 0,
        }
    }

    /// Word `i` of the words section.
    pub fn word(&self, i: u32) -> u32 {
        u32_at(self.bytes, self.head[18] as usize + 4 * i as usize)
    }

    /// Word `i` of the words section, as a number.
    pub fn float(&self, i: u32) -> f32 {
        f32::from_bits(self.word(i))
    }

    /// The number of words of the outline that starts at word `at`.
    pub fn outline_words(&self, at: u32) -> u32 {
        let paths = self.word(at);
        let mut k = at + 1;
        for _ in 0..paths {
            let points = self.word(k);
            k += 2 + 2 * points;
        }
        k - at
    }
}
