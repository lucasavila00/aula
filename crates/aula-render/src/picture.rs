//! The pictures of a scene, as textures (`aula_scene::texture`, #896): each one is a PNG, JPEG, WebP
//! or GIF file (its first frame) or an SVG file. The player decodes them when it loads the
//! scene. Before the first frame at a size of the output, it plans the texture of each picture
//! from the scene (the largest size on screen) and makes it with its mip chain. Then each draw
//! ([`Pictures::draw`]) samples the two levels nearest to the size on screen and blends them
//! (trilinear filtering). The render worker of the web player makes the same textures with the
//! same code, and draws them the same way with Canvas 2D.

use std::sync::Arc;

use aula_scene::SceneView;
use aula_scene::texture::{PictureSource, Texture, pick, plan};
use vello_cpu::kurbo::{Affine, Rect};
use vello_cpu::peniko::{BlendMode, Compose, Extend, ImageQuality, ImageSampler, Mix};
use vello_cpu::{Image, ImageSource, Pixmap, RenderContext};

/// How a picture is drawn at a size that is not its own.
pub(crate) const SAMPLER: ImageSampler = ImageSampler {
    x_extend: Extend::Pad,
    y_extend: Extend::Pad,
    quality: ImageQuality::Medium,
    alpha: 1.0,
};

/// The texture of one picture, as pixmaps of vello_cpu: level 0 first.
struct Levels(Vec<Arc<Pixmap>>);

/// The decoded pictures of a scene, by their place in it, and their textures for one scale of
/// the output.
#[derive(Default)]
pub(crate) struct Pictures {
    sources: Vec<PictureSource>,
    /// The size of each picture in its own pixels.
    own: Vec<(f64, f64)>,
    /// The scale of the output (its pixels for each pixel of the scene) of the textures.
    scale: Option<f64>,
    textures: Vec<Option<Levels>>,
    /// The number of textures made since the load.
    made: usize,
}

impl Pictures {
    /// Decodes the pictures of a scene, whose files `file` gives from their names; the error names
    /// the picture and the problem.
    pub(crate) fn load<E: From<String>>(
        scene: &SceneView,
        file: impl Fn(&str) -> Result<Vec<u8>, E>,
    ) -> Result<Pictures, E> {
        let mut pictures = Pictures::default();
        for i in 0..scene.pictures() {
            let p = scene.picture(i);
            let source = PictureSource::decode(&file(&p.name())?)
                .map_err(|e| format!("picture {i}: {e}"))?;
            pictures.sources.push(source);
            pictures.own.push((f64::from(p.width), f64::from(p.height)));
        }
        Ok(pictures)
    }

    /// Makes the textures for an output of `scale` pixels for each pixel of the scene, from the
    /// plan of `scene`; nothing when they are made for that scale.
    pub(crate) fn prepare(&mut self, scene: &SceneView, scale: f64) {
        if self.scale == Some(scale) || self.sources.is_empty() {
            return;
        }
        self.scale = Some(scale);
        self.textures = plan(scene, scale)
            .into_iter()
            .zip(&self.sources)
            .map(|(plan, source)| {
                let texture = Texture::make(source, plan?);
                self.made += 1;
                Some(Levels(texture.levels.into_iter().map(|l| Arc::new(pixmap(l))).collect()))
            })
            .collect();
    }

    /// The number of textures made since the load.
    #[cfg(test)]
    pub(crate) fn made(&self) -> usize {
        self.made
    }

    /// The size of level 0 of the texture of picture `index`.
    #[cfg(test)]
    pub(crate) fn size(&self, index: usize) -> Option<(u16, u16)> {
        let levels = self.textures.get(index)?.as_ref()?;
        levels.0.first().map(|p| (p.width(), p.height()))
    }

    /// Draws picture `index` with `transform` (its pixels to the output's) and `alpha`.
    pub(crate) fn draw(
        &mut self,
        context: &mut RenderContext,
        index: usize,
        transform: Affine,
        alpha: f64,
    ) {
        let (Some(Some(levels)), Some(&own)) = (self.textures.get(index), self.own.get(index))
        else {
            return;
        };
        let Some(first) = levels.0.first() else { return };
        let [a, b, c, d, ..] = transform.as_coeffs();
        let size = (u32::from(first.width()), u32::from(first.height()));
        let (level, share) = pick(size, own, [a, b, c, d], levels.0.len());
        let alpha = if alpha.is_finite() { alpha.clamp(0.0, 1.0) as f32 } else { 0.0 };
        let draw = |context: &mut RenderContext, pixmap: &Arc<Pixmap>, alpha: f32| {
            let (pw, ph) = (f64::from(pixmap.width()), f64::from(pixmap.height()));
            context.set_transform(transform * Affine::scale_non_uniform(own.0 / pw, own.1 / ph));
            context.set_paint(Image {
                image: ImageSource::Pixmap(pixmap.clone()),
                sampler: ImageSampler { alpha, ..SAMPLER },
            });
            context.fill_rect(&Rect::new(0.0, 0.0, pw, ph));
        };
        if share == 0.0 {
            draw(context, &levels.0[level], alpha);
            return;
        }
        // The two levels, blended in a layer: (1 − share) × the larger one + share × the smaller
        // one, then the layer at the opacity of the picture.
        let share = share as f32;
        context.push_opacity_layer(alpha);
        draw(context, &levels.0[level], 1.0 - share);
        context.set_blend_mode(BlendMode::new(Mix::Normal, Compose::Plus));
        draw(context, &levels.0[level + 1], share);
        context.set_blend_mode(BlendMode::default());
        context.pop_layer();
    }
}

/// A level of a texture as a pixmap of vello_cpu (the same premultiplied RGBA bytes).
pub(crate) fn pixmap(level: aula_scene::texture::Level) -> Pixmap {
    let side = |n: u32| u16::try_from(n).unwrap_or(u16::MAX);
    let mut out = Pixmap::new(side(level.width), side(level.height));
    out.data_as_u8_slice_mut().copy_from_slice(&level.pixels);
    out
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use aula_mobject::rate::Named;
    use aula_scene::scene::{
        Content, Layer, Outline, OutlinePath, OutlinePlace, Picture, PictureLayer, Placed,
        RateClock, Scene, Segment, SegmentKind, Space, TIME, Timing,
    };
    use aula_scene::texture::{PictureSource, Plan, Texture};
    use aula_timing::FPS;
    use vello_cpu::Pixmap;

    use crate::player::Player;
    use aula_scene::Behind;

    /// A 2×2 PNG: red, green / blue, half-transparent white.
    fn png() -> Vec<u8> {
        let mut p = Pixmap::new(2, 2);
        let px: [[u8; 4]; 4] =
            [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [128, 128, 128, 128]];
        for (to, from) in p.data_as_u8_slice_mut().as_chunks_mut::<4>().0.iter_mut().zip(px) {
            to.copy_from_slice(&from);
        }
        p.into_png().expect("encodes")
    }

    /// The rectangle of a picture of `w`×`h` pixels, from its top right corner.
    fn rectangle(w: f32, h: f32) -> Outline {
        let corners = [[0.0, 0.0], [-w, 0.0], [-w, h], [0.0, h], [0.0, 0.0]];
        let sides = corners.windows(2).flat_map(|c| [c[0], c[1], c[1]]);
        vec![OutlinePath {
            closed: true,
            points: std::iter::once(corners[0]).chain(sides).collect(),
        }]
    }

    /// White with `opacity`, and no stroke.
    fn faded(opacity: f32) -> [f32; 9] {
        [1.0, 1.0, 1.0, opacity, 0.0, 0.0, 0.0, 0.0, 0.0]
    }

    /// A clock from 0 to 1 between two frames.
    fn clock(from: f64, to: f64) -> RateClock {
        let span = to - from;
        RateClock { parent: TIME, a: FPS / span, b: from / span, rate: Named::Linear.id() }
    }

    /// A segment from frame `from` that moves outline 0 between two places on clock `clock`.
    fn transform(from: f64, ends: [OutlinePlace; 2], opacity: [f32; 2], clock: u32) -> Segment {
        Segment {
            from: from / FPS,
            kind: SegmentKind::Transform {
                outline: 0,
                centre: [100.0, 100.0],
                ends,
                paint: opacity.map(faded),
                timing: Timing { clock, a: 1.0, b: 0.0, rate: Named::Linear.id() },
            },
        }
    }

    /// A scene of `size`×`size` pixels, black, with one picture of `bytes` (`w`×`h` pixels) at
    /// `position`, scaled by `scale` with `opacity`.
    fn scene(
        size: u32,
        bytes: &[u8],
        mime: &str,
        position: [f32; 2],
        scale: f32,
        opacity: f32,
    ) -> Scene {
        sized((size, size), bytes, mime, (2, 2), position, scale, opacity)
    }

    /// As [`scene`], with a frame of `frame` pixels and a picture of `own` pixels.
    fn sized(
        frame: (u32, u32),
        bytes: &[u8],
        mime: &str,
        own: (u32, u32),
        position: [f32; 2],
        scale: f32,
        opacity: f32,
    ) -> Scene {
        let file = aula_mobject::ImageFile {
            path: "p".into(),
            mime: mime.into(),
            width: own.0,
            height: own.1,
            bytes: bytes.to_vec(),
        };
        Scene {
            width: frame.0,
            height: frame.1,
            seconds: 10.0 / FPS,
            background: [0.0; 3],
            ambient_motion: vec![],
            camera_frame: vec![],
            zoomed_frame: vec![],
            end_fade: 0.0,
            outlines: vec![rectangle(own.0 as f32 * scale, own.1 as f32 * scale)],
            clocks: vec![],
            rates: vec![],
            pictures: vec![Picture::of(Rc::new(file))],
            layers: vec![Layer {
                start: 0.0,
                stop: 10.0 / FPS,
                space: Space::World,
                parent: None,
                content: Content::Picture(PictureLayer {
                    picture: 0,
                    segments: vec![Segment {
                        from: f64::NEG_INFINITY,
                        kind: SegmentKind::Hold {
                            outline: Placed {
                                outline: 0,
                                at: [position[0] + own.0 as f32 * scale, position[1]],
                            },
                            paint: faded(opacity),
                        },
                    }],
                }),
            }],
        }
    }

    fn pixel(frame: &[u8], size: usize, x: usize, y: usize) -> [u8; 4] {
        let i = (y * size + x) * 4;
        [frame[i], frame[i + 1], frame[i + 2], frame[i + 3]]
    }

    #[test]
    fn a_picture_moves_and_fades() {
        let mut player =
            Player::of(&scene(16, &png(), "image/png", [4.0, 4.0], 4.0, 0.5)).expect("loads");
        let frame = player.frame(0).to_vec();
        assert_eq!(pixel(&frame, 16, 1, 1), [0, 0, 0, 255]);
        assert_eq!(pixel(&frame, 16, 14, 14), [0, 0, 0, 255]);
        let [r, g, b, _] = pixel(&frame, 16, 5, 5);
        assert!((120..=136).contains(&r) && g == 0 && b == 0, "{r} {g} {b}");
    }

    #[test]
    fn a_picture_that_cannot_be_decoded_is_an_error() {
        let error = Player::of(&scene(8, b"not a picture", "image/png", [0.0, 0.0], 4.0, 1.0))
            .err()
            .expect("fails");
        assert!(error.starts_with("picture 0:"), "{error}");
    }

    /// The pixel colors at the middle of each quarter of the 120×120 picture that shows in the
    /// middle of a frame, as top left, top right, bottom left and bottom right.
    fn quarters(frame: &[u8]) -> [[u8; 4]; 4] {
        let at = |dx: i32, dy: i32| {
            let (x, y) = ((427 + dx) as usize, (240 + dy) as usize);
            pixel(frame, 854, x, y)
        };
        [at(-30, -30), at(30, -30), at(-30, 30), at(30, 30)]
    }

    fn near(pixel: [u8; 4], rgb: [u8; 3]) {
        let close = (0..3).all(|k| pixel[k].abs_diff(rgb[k]) <= 8) && pixel[3] == 255;
        assert!(close, "{pixel:?} is not near {rgb:?}");
    }

    fn recorded(change: impl Fn(&aula_mobject::Mob)) -> Player {
        let pic = aula_mobject::shapes::image(aula_mobject::ImageFile {
            path: "a.png".into(),
            mime: "image/png".into(),
            width: 2,
            height: 2,
            bytes: png(),
        });
        change(&pic);
        let mut recording = aula_scene::Recording::default();
        recording.frame(std::slice::from_ref(&pic));
        Player::of(&recording.scene([0.0, 0.0, 0.0])).expect("loads")
    }

    #[test]
    fn a_recorded_picture_keeps_its_orientation() {
        let frame = recorded(|_| {}).frame(0).to_vec();
        let [tl, tr, bl, br] = quarters(&frame);
        near(tl, [255, 0, 0]);
        near(tr, [0, 255, 0]);
        near(bl, [0, 0, 255]);
        near(br, [128, 128, 128]);
    }

    #[test]
    fn a_rotated_recorded_picture_turns_counterclockwise() {
        let turn = |pic: &aula_mobject::Mob| {
            pic.rotate(std::f64::consts::FRAC_PI_2);
        };
        let frame = recorded(turn).frame(0).to_vec();
        let [tl, tr, bl, _] = quarters(&frame);
        near(tl, [0, 255, 0]);
        near(tr, [128, 128, 128]);
        near(bl, [255, 0, 0]);
    }

    #[test]
    fn a_sheared_picture_is_on_the_corners_of_its_rectangle() {
        // Each point moves right by its height: the top right corner is 60 pixels farther right,
        // and the bottom left corner 60 pixels farther left.
        let shear = |pic: &aula_mobject::Mob| {
            pic.apply_points(|p| [p[0] + p[1], p[1]]);
        };
        let frame = recorded(shear).frame(0).to_vec();
        near(pixel(&frame, 854, 427 + 90, 240 - 50), [0, 255, 0]);
        near(pixel(&frame, 854, 427 - 90, 240 + 50), [0, 0, 255]);
        assert_eq!(pixel(&frame, 854, 427 - 50, 240 - 50), [0, 0, 0, 255]);
    }

    /// The SVG fixture of `m.Image`: 80×40, a linear gradient from #7b2ff7 to #00d4ff across, and
    /// a white circle with a black stroke in the middle.
    const LOGO: &[u8] =
        include_bytes!(concat!(env!("AULA_FIXTURES"), "/image-scene/pictures/logo.svg"));

    /// The luminance steps between neighbours on row `y` of a `w` pixels wide frame: the largest.
    fn sharpest(frame: &[u8], w: usize, y: usize) -> u32 {
        let luma = |x: usize| {
            let [r, g, b, _] = pixel(frame, w, x, y);
            (u32::from(r) * 3 + u32::from(g) * 6 + u32::from(b)) / 10
        };
        (1..w).map(|x| luma(x).abs_diff(luma(x - 1))).max().unwrap_or(0)
    }

    #[test]
    fn an_svg_is_sharp_when_it_shows_large_and_keeps_its_gradient() {
        // At scale 1: the picture at its own size.
        let small_frame =
            Player::of(&sized((80, 40), LOGO, "image/svg+xml", (80, 40), [0.0, 0.0], 1.0, 1.0))
                .expect("loads")
                .frame(0)
                .to_vec();
        // At scale 8: drawn again at 640×320.
        let large =
            Player::of(&sized((640, 320), LOGO, "image/svg+xml", (80, 40), [0.0, 0.0], 8.0, 1.0))
                .expect("loads")
                .frame(0)
                .to_vec();
        // The small raster scaled up 8 times, as a PNG of it: what a blurry picture is.
        let mut small = Pixmap::new(80, 40);
        small.data_as_u8_slice_mut().copy_from_slice(&small_frame);
        let png = small.into_png().expect("encodes");
        let blurry =
            Player::of(&sized((640, 320), &png, "image/png", (80, 40), [0.0, 0.0], 8.0, 1.0))
                .expect("loads")
                .frame(0)
                .to_vec();
        // The middle row crosses the stroke of the circle.
        let (sharp, soft) = (sharpest(&large, 640, 160), sharpest(&blurry, 640, 160));
        assert!(sharp > 2 * soft, "the edge steps {sharp} at scale 8 and {soft} scaled up");
        // The gradient at 1/16 and 15/16 of the width, above the circle.
        let lerp = |t: f64| {
            let (a, b) = ([0x7b, 0x2f, 0xf7], [0x00, 0xd4, 0xff]);
            [0, 1, 2]
                .map(|k| (f64::from(a[k]) + (f64::from(b[k]) - f64::from(a[k])) * t).round() as u8)
        };
        for x in [40usize, 600] {
            let [r, g, b, a] = pixel(&large, 640, x, 20);
            let want = lerp((x as f64 + 0.5) / 640.0);
            let close = [r, g, b].iter().zip(want).all(|(&got, w)| got.abs_diff(w) <= 3);
            assert!(close && a == 255, "at x {x}: {:?}, not {want:?}", [r, g, b]);
        }
    }

    #[test]
    fn an_svg_that_does_not_parse_is_an_error_that_says_so() {
        let error = Player::of(&scene(
            8,
            b"<svg xmlns=\"http://www.w3.org/2000/svg\"><rect",
            "image/svg+xml",
            [0.0, 0.0],
            4.0,
            1.0,
        ))
        .err()
        .expect("fails");
        assert!(error.starts_with("picture 0: the SVG file does not parse as SVG"), "{error}");
    }

    /// A scene of 200×200 pixels with the picture `bytes` (`own` pixels) for 100 frames: it
    /// moves, turns, fades in and zooms from scale 0.5 at frame 0 to `most` at frame 60, then
    /// back to 1 at frame 99.
    fn moving(bytes: &[u8], mime: &str, own: (u32, u32), most: f32) -> Scene {
        let file = aula_mobject::ImageFile {
            path: "p".into(),
            mime: mime.into(),
            width: own.0,
            height: own.1,
            bytes: bytes.to_vec(),
        };
        let place = |position: [f32; 2], scale: f32, degrees: f32| OutlinePlace {
            position,
            scale: [scale; 2],
            angle: degrees.to_radians(),
        };
        let (start, middle, end) = (
            place([50.0, 10.0], 0.5, 0.0),
            place([180.0, 30.0], most, 54.0),
            place([140.0, 40.0], 1.0, 90.0),
        );
        Scene {
            width: 200,
            height: 200,
            seconds: 100.0 / FPS,
            background: [0.0; 3],
            ambient_motion: vec![],
            camera_frame: vec![],
            zoomed_frame: vec![],
            end_fade: 0.0,
            outlines: vec![rectangle(own.0 as f32, own.1 as f32)],
            clocks: vec![clock(0.0, 60.0), clock(60.0, 99.0)],
            rates: vec![],
            pictures: vec![Picture::of(Rc::new(file))],
            layers: vec![Layer {
                start: 0.0,
                stop: 100.0 / FPS,
                space: Space::World,
                parent: None,
                content: Content::Picture(PictureLayer {
                    picture: 0,
                    segments: vec![
                        transform(f64::NEG_INFINITY, [start, middle], [0.0, 1.0], 0),
                        transform(60.0, [middle, end], [1.0, 1.0], 1),
                    ],
                }),
            }],
        }
    }

    /// A scene of 128×128 pixels with the 128×128 picture `bytes` at the top left corner, from
    /// scale 1 at frame 0 to 1/8 at frame 99.
    fn zoom_out(bytes: &[u8]) -> Scene {
        let file = aula_mobject::ImageFile {
            path: "p".into(),
            mime: "image/png".into(),
            width: 128,
            height: 128,
            bytes: bytes.to_vec(),
        };
        let place = |scale: f32| OutlinePlace {
            position: [128.0 * scale, 0.0],
            scale: [scale; 2],
            angle: 0.0,
        };
        Scene {
            width: 128,
            height: 128,
            seconds: 100.0 / FPS,
            background: [0.0; 3],
            ambient_motion: vec![],
            camera_frame: vec![],
            zoomed_frame: vec![],
            end_fade: 0.0,
            outlines: vec![rectangle(128.0, 128.0)],
            clocks: vec![clock(0.0, 99.0)],
            rates: vec![],
            pictures: vec![Picture::of(Rc::new(file))],
            layers: vec![Layer {
                start: 0.0,
                stop: 100.0 / FPS,
                space: Space::World,
                parent: None,
                content: Content::Picture(PictureLayer {
                    picture: 0,
                    segments: vec![transform(
                        f64::NEG_INFINITY,
                        [place(1.0), place(0.125)],
                        [1.0, 1.0],
                        0,
                    )],
                }),
            }],
        }
    }

    /// The pixels of the SVG file `svg` at `width`×`height`.
    fn drawn(svg: &[u8], (width, height): (u32, u32)) -> Vec<u8> {
        let source = PictureSource::decode(svg).expect("decodes");
        Texture::make(&source, Plan { width, height }).levels.swap_remove(0).pixels
    }

    const DIAGRAM: &[u8] =
        include_bytes!(concat!(env!("AULA_FIXTURES"), "/image-scene/pictures/diagram.svg"));

    #[test]
    fn a_picture_that_moves_turns_fades_and_zooms_is_made_into_a_texture_once() {
        let mut player = Player::of(&moving(LOGO, "image/svg+xml", (80, 40), 2.0)).expect("loads");
        assert_eq!(player.pictures().made(), 0, "no texture before the first frame");
        for k in 0..100 {
            player.frame(k);
        }
        for k in (0..100).rev() {
            player.frame(k);
        }
        assert_eq!(player.pictures().made(), 1);
        // At the export's resolution (1.5 times the scene): one more texture, one time.
        for k in 0..100 {
            player.rgba(k, 300, 300, None, Behind::World);
        }
        assert_eq!(player.pictures().made(), 2);
    }

    #[test]
    fn the_texture_is_the_largest_size_on_screen_and_no_frame_draws_it_larger() {
        let mut player = Player::of(&moving(LOGO, "image/svg+xml", (80, 40), 2.0)).expect("loads");
        player.frame(0);
        // Scale 2 at frame 60: 160×80 pixels.
        assert_eq!(player.pictures().size(0), Some((160, 80)));
        let mut sampler =
            aula_scene::Sampler::new(moving(LOGO, "image/svg+xml", (80, 40), 2.0).to_bytes())
                .unwrap();
        let mut most: f64 = 0.0;
        for k in 0..100 {
            let c = sampler.nth_frame(k, Behind::World).commands;
            if let Some(i) =
                c.iter().position(|&w| w == aula_scene::sample::op::PICTURE).filter(|&i| i > 0)
            {
                let f = |j: usize| f64::from(f32::from_bits(c[i + 2 + j]));
                let across = f(0).hypot(f(1)) * 80.0;
                assert!(across <= 160.0 + 1e-3, "frame {k} draws {across} pixels across");
                most = most.max(across);
            }
        }
        assert!((most - 160.0).abs() < 1e-3, "{most}");
    }

    #[test]
    fn a_png_and_an_svg_of_the_same_picture_with_the_same_draws_have_the_same_plan() {
        let svg = Player::of(&moving(LOGO, "image/svg+xml", (80, 40), 2.0)).expect("loads");
        let drawn = drawn(LOGO, (320, 160));
        let mut big = Pixmap::new(320, 160);
        big.data_as_u8_slice_mut().copy_from_slice(&drawn);
        let png = big.into_png().expect("encodes");
        let raster = Player::of(&moving(&png, "image/png", (80, 40), 2.0)).expect("loads");
        let plans = |p: &Player| {
            let scene = p.scene();
            [1.0, 1.5, 2.25].map(|s| aula_scene::texture::plan(&scene, s))
        };
        assert_eq!(plans(&svg), plans(&raster));
        assert_eq!(plans(&svg)[1][0].map(|p| (p.width, p.height)), Some((240, 120)));
    }

    #[test]
    fn a_picture_that_needs_more_than_the_side_limit_gets_the_limit() {
        let player = Player::of(&moving(LOGO, "image/svg+xml", (80, 40), 120.0)).expect("loads");
        let scene = player.scene();
        let plan = aula_scene::texture::plan(&scene, 1.0)[0].expect("shows");
        assert_eq!((plan.width, plan.height), (8192, 4800));
    }

    /// The mean difference of a channel between two frames of RGBA pixels.
    fn mean(a: &[u8], b: &[u8]) -> f64 {
        let sum: u64 = a.iter().zip(b).map(|(x, y)| u64::from(x.abs_diff(*y))).sum();
        sum as f64 / a.len() as f64
    }

    #[test]
    fn an_svg_at_scale_4_is_an_exact_rasterization_at_that_size() {
        // The diagram at 4 times its size, at its place: the frame is resvg's picture at that size.
        let own = (360, 240);
        let frame = (own.0 * 4, own.1 * 4);
        let shown = Player::of(&sized(frame, DIAGRAM, "image/svg+xml", own, [0.0, 0.0], 4.0, 1.0))
            .expect("loads")
            .frame(0)
            .to_vec();
        let exact = drawn(DIAGRAM, frame);
        // The exact picture over the black frame.
        let over: Vec<u8> =
            exact.as_chunks::<4>().0.iter().flat_map(|p| [p[0], p[1], p[2], 255]).collect();
        let m = mean(&shown, &over);
        assert!(m < 0.5, "the mean difference is {m}");
    }

    #[test]
    fn a_raster_picture_at_a_quarter_of_its_size_is_its_mean_in_linear_light() {
        // A 64×64 PNG of thin black and white lines, shown at 16×16: grey 188 (half the light),
        // not 128 and not the aliased lines.
        let mut lines = Pixmap::new(64, 64);
        for (i, p) in lines.data_as_u8_slice_mut().as_chunks_mut::<4>().0.iter_mut().enumerate() {
            *p = if i % 2 == 0 { [0, 0, 0, 255] } else { [255; 4] };
        }
        let png = lines.into_png().expect("encodes");
        let frame =
            Player::of(&sized((16, 16), &png, "image/png", (64, 64), [0.0, 0.0], 0.25, 1.0))
                .expect("loads")
                .frame(0)
                .to_vec();
        for y in 2..14 {
            for x in 2..14 {
                let [r, g, b, _] = pixel(&frame, 16, x, y);
                assert!(r.abs_diff(188) <= 2 && r == g && g == b, "{x} {y}: {r} {g} {b}");
            }
        }
    }

    #[test]
    fn a_slow_zoom_out_across_the_levels_does_not_jump() {
        // A checker of 4-pixel squares, red and blue, 128×128, that zooms out from scale 1 at
        // frame 0 to 1/8 at frame 99. Bilinear sampling keeps the mean of the sRGB values (128),
        // and the levels the mean of the light (188 at level 3, where a square is half a pixel).
        // The blend of two levels goes from one to the other a little on each frame: no frame
        // jumps when the zoom crosses a level.
        let mut checker = Pixmap::new(128, 128);
        for (i, p) in checker.data_as_u8_slice_mut().as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (x, y) = (i % 128 / 4, i / 128 / 4);
            *p = if (x + y) % 2 == 0 { [255, 0, 0, 255] } else { [0, 0, 255, 255] };
        }
        let png = checker.into_png().expect("encodes");
        let mut player = Player::of(&zoom_out(&png)).expect("loads");
        let mut before: Option<f64> = None;
        for k in 0..100 {
            let scale = 1.0 - (1.0 - 0.125) * f64::from(k) / 99.0;
            let side = (128.0 * scale) as usize;
            let frame = player.frame(k).to_vec();
            let mut sum = 0.0;
            for y in 1..side - 1 {
                for x in 1..side - 1 {
                    sum += f64::from(pixel(&frame, 128, x, y)[0]);
                }
            }
            let red = sum / ((side - 2) * (side - 2)) as f64;
            if let Some(b) = before {
                assert!((red - b).abs() < 8.0, "frame {k}: red {red} after {b}");
            }
            before = Some(red);
        }
        assert_eq!(player.pictures().made(), 1);
    }
}
