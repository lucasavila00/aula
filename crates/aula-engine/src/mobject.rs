//! The `mobject` and `value-tracker` resources, text, `always-redraw`, the arrow options
//! and the constants.

use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::defaults::{DEFAULT_ARROW_TIP_LENGTH, DEFAULT_FONT_SIZE, MED_SMALL_BUFF};
use aula_mobject::geometry::js_number;
use aula_mobject::graphing::NumberLineError;
use aula_mobject::shapes::ArrowOpts;
use aula_mobject::{Color, Mob, motion};

use crate::bindings::aula::engine::host;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{
    AnimationHandle, ArrowOptions, CapStyle, CodeBackground, CodeSettings, FaceStyle, FontDefaults,
    Glyph, GridSettings, GuestMobjectHandle, GuestTrackerHandle, HighlightedCode, JointType,
    LoadedFont, MobjectHandle, MobjectHandleBorrow, NumberLineSettings, NumberSettings, ShapeStyle,
    ShapedText, TextRole, TextSettings, TextSlant,
};
use crate::point;
use crate::{AnimationRes, Callback, color, color_or, count, hex, num, num_or, pt, pts, run};

/// A shared handle to one node.
pub(crate) struct MobjectRes(pub(crate) Mob);

/// A new handle of `m`: the one place that makes a handle. An object with more curves than the
/// limit ([`aula_mobject::limits::CURVES`]) is an error.
pub(crate) fn wrap(m: Mob) -> Result<MobjectHandle, Diagnostic> {
    aula_mobject::limits::curves(&m, m.class_name()).map_err(crate::convert::breach)?;
    Ok(MobjectHandle::new(MobjectRes(m)))
}

/// The node of a borrowed handle.
pub(crate) fn of(b: &MobjectHandleBorrow<'_>) -> Mob {
    b.get::<MobjectRes>().0.clone()
}

/// Text in its family.
pub(crate) fn text(content: String, o: TextSettings) -> Result<MobjectHandle, Diagnostic> {
    let size = num("Text", "fontSize", o.size.unwrap_or(DEFAULT_FONT_SIZE))?;
    let c = match o.color {
        Some(c) => color("Text", "color", &c)?,
        None => aula_mobject::color::ink(),
    };
    let t2c = o
        .t2c
        .unwrap_or_default()
        .into_iter()
        .map(|(key, value)| Ok((key.clone(), color("Text", &format!("t2c[{key:?}]"), &value)?)))
        .collect::<Result<Vec<_>, Diagnostic>>()?;
    let line_spacing = o.line_spacing.map(|x| num("Text", "lineSpacing", x)).transpose()?;
    let face = face_style("Text", o.face)?;
    let weight = |key: &String, w: u16| weight_of("Text", &format!("t2w[{key:?}]"), w);
    let t2w = o
        .t2w
        .unwrap_or_default()
        .into_iter()
        .map(|(k, w)| Ok((k.clone(), weight(&k, w)?)))
        .collect::<Result<_, _>>()?;
    let mut style = aula_mobject::text::TextStyle::of(face);
    style.line_spacing = Some(aula_mobject::text::line_spacing_factor(line_spacing));
    style.t2c = t2c;
    style.t2w = t2w;
    style.t2s = o.t2s.unwrap_or_default().into_iter().map(|(k, s)| (k, slant(s))).collect();
    let fill_opacity = num("Text", "fillOpacity", o.fill_opacity.unwrap_or(1.0))?;
    let stroke_width = num("Text", "strokeWidth", o.stroke_width.unwrap_or(0.0))?;
    let text = aula_mobject::text::text_styled(&content, size, c, &style).map_err(font_error)?;
    text.restyle(true, |s| {
        s.fill_opacity = fill_opacity;
        s.stroke_width = stroke_width;
    });
    wrap(text)
}

/// The style options of a shape, checked (Manim's `styled` order: color, fill, stroke).
pub(crate) fn style(o: ShapeStyle) -> Result<aula_mobject::shapes::StyleArgs, Diagnostic> {
    let color_of =
        |label: &str, c: Option<String>| c.map(|c| color(label, "color", &c)).transpose();
    let num_of =
        |label: &str, param: &str, x: Option<f64>| x.map(|x| num(label, param, x)).transpose();
    Ok(aula_mobject::shapes::StyleArgs {
        color: color_of("Mobject.setColor", o.color)?,
        fill_color: color_of("Mobject.setFill", o.fill_color)?,
        fill_opacity: num_of("Mobject.setFill", "opacity", o.fill_opacity)?,
        stroke_color: color_of("Mobject.setStroke", o.stroke_color)?,
        stroke_width: num_of("Mobject.setStroke", "width", o.stroke_width)?,
        stroke_opacity: num_of("Mobject.setStroke", "opacity", o.stroke_opacity)?,
    })
}

/// The diagnostic of a text whose family or weight does not exist.
fn font_error(e: aula_mobject::text::FontError) -> Diagnostic {
    crate::convert::err_code(format!("Text: {e}"), Some(&e.hint()), e.code())
}

/// A weight from 1 to 1000.
fn weight_of(label: &str, param: &str, w: u16) -> Result<u16, Diagnostic> {
    if (1..=1000).contains(&w) {
        Ok(w)
    } else {
        Err(crate::convert::err_code(
            format!("{label}: {param} must be a weight from 1 to 1000; got {w}"),
            None,
            "bad-argument",
        ))
    }
}

/// The slant of the engine for a slant of the interface.
fn slant(s: TextSlant) -> aula_mobject::text::Slant {
    match s {
        TextSlant::Upright => aula_mobject::text::Slant::Upright,
        TextSlant::Italic => aula_mobject::text::Slant::Italic,
        TextSlant::Oblique => aula_mobject::text::Slant::Oblique,
    }
}

/// The face that a text of `label` asks the resolver for.
pub(crate) fn face_style(
    label: &str,
    f: FaceStyle,
) -> Result<aula_mobject::text::FaceStyle, Diagnostic> {
    Ok(aula_mobject::text::FaceStyle {
        font: f.font,
        role: match f.role {
            TextRole::Body => aula_mobject::text::Role::Body,
            TextRole::Heading => aula_mobject::text::Role::Heading,
            TextRole::Mono => aula_mobject::text::Role::Mono,
        },
        weight: f.weight.map(|w| weight_of(label, "weight", w)).transpose()?,
        slant: slant(f.slant),
    })
}

/// The glyphs of a text part of a formula (`shape-text`).
pub(crate) fn shape_text(content: String, face: FaceStyle) -> Result<ShapedText, Diagnostic> {
    let face = face_style("Tex", face)?;
    let s = aula_mobject::text::shape_text(&content, &face)
        .map_err(|e| crate::convert::err_code(format!("Tex: {e}"), Some(&e.hint()), e.code()))?;
    Ok(ShapedText {
        glyphs: s.glyphs,
        width: s.width,
        height: s.height,
        depth: s.depth,
        missing: s.missing.into_iter().map(String::from).collect(),
    })
}

/// Sets the fonts of the project that runs (`set-fonts`).
pub(crate) fn set_fonts(files: Vec<LoadedFont>, defaults: FontDefaults) -> Vec<String> {
    let files = files
        .into_iter()
        .map(|f| aula_mobject::fonts::FontFile {
            family: f.family,
            weight: f.weight,
            italic: f.italic,
            path: f.path,
            bytes: f.bytes,
        })
        .collect();
    let role = |r: crate::bindings::exports::aula::engine::engine::RoleFont| {
        aula_mobject::fonts::RoleFont { family: r.family, weight: r.weight }
    };
    let defaults = aula_mobject::fonts::Defaults {
        body: role(defaults.body),
        heading: role(defaults.heading),
        mono: role(defaults.mono),
    };
    aula_mobject::fonts::set_fonts(files, defaults)
}

/// A picture of a file of the project (`m.Image`).
pub(crate) fn image(
    path: String,
    mime: String,
    width: u32,
    height: u32,
    bytes: Vec<u8>,
) -> Result<MobjectHandle, Diagnostic> {
    if width == 0 || height == 0 {
        return Err(crate::convert::err_code(
            format!("Image: {path:?} has no size"),
            None,
            "image-no-size",
        ));
    }
    if mime == "image/svg+xml" {
        // The parser of the export: a file that it cannot draw is an error here, at the call.
        if let Err(problem) = aula_scene::texture::svg::parse(&bytes) {
            return Err(crate::convert::err_code(
                format!("Image: {path:?} {problem}"),
                None,
                "image-svg",
            ));
        }
    }
    wrap(aula_mobject::shapes::image(aula_mobject::ImageFile { path, mime, width, height, bytes }))
}

/// Source code (`m.Code`) that the highlighter of the `aula` program coloured.
pub(crate) fn code(code: HighlightedCode, o: CodeSettings) -> Result<MobjectHandle, Diagnostic> {
    use aula_mobject::code::{Background, CodeOptions, Panel};
    let l = "Code";
    let options = CodeOptions {
        face: face_style(l, o.face)?,
        font_size: num(l, "paragraphConfig.fontSize", o.font_size)?,
        line_spacing: num(l, "paragraphConfig.lineSpacing", o.line_spacing)?,
        line_numbers_from: o.line_numbers_from,
        line_numbers: o
            .add_line_numbers
            .then(|| color(l, "the line numbers", &code.numbers))
            .transpose()?,
        background: match o.background {
            CodeBackground::Rectangle => Background::Rectangle,
            CodeBackground::Window => Background::Window,
        },
        panel: Panel {
            buff: num(l, "backgroundConfig.buff", o.buff)?,
            fill: color(l, "backgroundConfig.fillColor", &o.fill_color.unwrap_or(code.panel))?,
            fill_opacity: num(l, "backgroundConfig.fillOpacity", o.fill_opacity)?,
            stroke: color(
                l,
                "backgroundConfig.strokeColor",
                &o.stroke_color.unwrap_or(code.border),
            )?,
            stroke_width: num(l, "backgroundConfig.strokeWidth", o.stroke_width)?,
            corner_radius: num(l, "backgroundConfig.cornerRadius", o.corner_radius)?,
        },
    };
    let run = |(text, c): (String, String)| Ok((text, color(l, "the code", &c)?));
    let lines: Vec<Vec<(String, Color)>> = code
        .lines
        .into_iter()
        .map(|runs| runs.into_iter().map(run).collect())
        .collect::<Result<_, Diagnostic>>()?;
    wrap(aula_mobject::code::code(&lines, &options).map_err(font_error)?)
}

/// A formula from glyph paths (`m.MathTex`, `m.Tex`).
pub(crate) fn tex(
    name: String,
    parts: Vec<Vec<Glyph>>,
    c: Option<String>,
) -> Result<MobjectHandle, Diagnostic> {
    let c = match c {
        Some(c) => color(&name, "color", &c)?,
        None => aula_mobject::color::ink(),
    };
    let mut paths = Vec::with_capacity(parts.len());
    for (i, glyphs) in parts.into_iter().enumerate() {
        let mut part = Vec::with_capacity(glyphs.len());
        for (j, g) in glyphs.into_iter().enumerate() {
            let (a, b, cc, d, e, f) = g.transform;
            let m = [a, b, cc, d, e, f];
            if m.iter().any(|x| !x.is_finite()) {
                return Err(crate::convert::err_code(
                    format!(
                        "{name}: the map of glyph {j} of part {i} has a number that is not finite"
                    ),
                    None,
                    "tex-bad-transform",
                ));
            }
            let path = aula_mobject::svg::svg_path(&g.d, &m).map_err(|e| {
                crate::convert::err_code(
                    format!("{name}: the path of glyph {j} of part {i}: {e}"),
                    None,
                    "tex-bad-path",
                )
            })?;
            part.push((aula_mobject::svg::letter_of(&g.d), path));
        }
        paths.push(part);
    }
    wrap(aula_mobject::svg::tex(paths, c, intern(name)))
}

/// `always_redraw` with a JS make function.
pub(crate) fn always_redraw(make: u32) -> Mob {
    let cb = Callback(make);
    motion::always_redraw(move || {
        in_function(|| host::call_redraw(cb.id()));
        crate::redrawn()
    })
}

/// Arrow options with checked values.
pub(crate) fn arrow_options(l: &str, o: ArrowOptions) -> Result<ArrowOpts, Diagnostic> {
    let d = ArrowOpts::default();
    Ok(ArrowOpts {
        color: color_or(l, "color", o.color, d.color)?,
        stroke_width: num_or(l, "strokeWidth", o.stroke_width, d.stroke_width)?,
        buff: num_or(l, "buff", o.buff, d.buff)?,
        tip_length: num_or(l, "tipLength", o.tip_length, d.tip_length)?,
        max_tip_length_to_length_ratio: num_or(
            l,
            "maxTipLengthToLengthRatio",
            o.max_tip_length_to_length_ratio,
            d.max_tip_length_to_length_ratio,
        )?,
        max_stroke_width_to_length_ratio: num_or(
            l,
            "maxStrokeWidthToLengthRatio",
            o.max_stroke_width_to_length_ratio,
            d.max_stroke_width_to_length_ratio,
        )?,
    })
}

/// Directions, frame size and the engine's colours, and the numbers of the scene format, as the
/// JSON object that the build of the TypeScript package writes as `src/generated/constants.ts`
/// (`cargo run --bin constants`).
pub fn constants() -> serde_json::Value {
    use aula_media::FileUse;
    use aula_mobject::color::PURE_YELLOW;
    use aula_mobject::defaults;
    use aula_mobject::{
        DL, DOWN, DR, FRAME_HEIGHT, FRAME_WIDTH, LEFT, NOTICE_BAND, ORIGIN, PIXEL_WIDTH, RIGHT, UL,
        UP, UR,
    };
    use aula_scene::binary::{FIXED_IN_FRAME, LOOP, PICTURE as LAYER_PICTURE, kind};
    use aula_scene::sample::op;
    use serde_json::json;
    json!({
        "origin": point(ORIGIN),
        "up": point(UP),
        "down": point(DOWN),
        "left": point(LEFT),
        "right": point(RIGHT),
        "ul": point(UL),
        "ur": point(UR),
        "dl": point(DL),
        "dr": point(DR),
        "frameWidth": FRAME_WIDTH,
        "frameHeight": FRAME_HEIGHT,
        "noticeBand": NOTICE_BAND,
        "pixelWidth": PIXEL_WIDTH,
        "white": hex(WHITE),
        "black": hex(BLACK),
        "fps": aula_timing::FPS,
        "ops": {
            "clear": op::CLEAR,
            "fill": op::FILL,
            "stroke": op::STROKE,
            "picture": op::PICTURE,
            "area": op::AREA,
            "focus": op::FOCUS,
            "light": op::LIGHT,
            "clip": op::CLIP,
            "unclip": op::UNCLIP,
            "empty": op::EMPTY,
        },
        "opWords": {
            "clear": op::CLEAR_WORDS,
            "fill": op::FILL_WORDS,
            "stroke": op::STROKE_WORDS,
            "picture": op::PICTURE_WORDS,
            "area": op::AREA_WORDS,
            "focus": op::FOCUS_WORDS,
            "light": op::LIGHT_WORDS,
            "clip": op::CLIP_WORDS,
            "unclip": op::UNCLIP_WORDS,
            "empty": op::EMPTY_WORDS,
        },
        "kinds": {
            "hold": kind::HOLD,
            "transform": kind::TRANSFORM,
            "morph": kind::MORPH,
            "keys": kind::KEYS,
            "partial": kind::PARTIAL,
            "borderFill": kind::BORDER_FILL,
            "along": kind::ALONG,
        },
        "layers": {
            "fixedInFrame": FIXED_IN_FRAME,
            "picture": LAYER_PICTURE,
            "loop": LOOP,
        },
        "named": {
            "DEFAULT_FONT_SIZE": DEFAULT_FONT_SIZE,
            "DEFAULT_STROKE_WIDTH": defaults::DEFAULT_STROKE_WIDTH,
            "DEFAULT_DOT_RADIUS": defaults::DEFAULT_DOT_RADIUS,
            "DEFAULT_ARROW_TIP_LENGTH": DEFAULT_ARROW_TIP_LENGTH,
            "SMALL_BUFF": defaults::SMALL_BUFF,
            "MED_SMALL_BUFF": MED_SMALL_BUFF,
            "MED_LARGE_BUFF": defaults::MED_LARGE_BUFF,
            "LARGE_BUFF": defaults::LARGE_BUFF,
            "PURE_YELLOW": hex(PURE_YELLOW),
            "FILE_USES": FileUse::ALL.map(|used| {
                json!({ "use": used.name(), "extensions": used.extensions() })
            }),
        },
    })
}

macro_rules! label {
    ($name:literal) => {
        concat!("Mobject.", $name)
    };
}

impl MobjectRes {
    fn m(&self) -> &Mob {
        &self.0
    }
    fn points_of_its_own(&self, l: &str) -> Result<(), Diagnostic> {
        points_of_its_own(self.m(), l)
    }
}

/// Manim's `throw_error_if_no_points`: a call that reads the own points of a node with none (a
/// group, a `DashedLine`'s own path) is an error, not the origin.
pub(crate) fn points_of_its_own(m: &Mob, l: &str) -> Result<(), Diagnostic> {
    if m.has_points() {
        return Ok(());
    }
    Err(crate::convert::err_code(
        format!("{l}: the {} has no points of its own", m.class_name()),
        Some("call it on a part that has points, such as mob.submobjects[0]"),
        "mobject-no-points",
    ))
}

/// The error of a call that gave a loop another shape or other colours.
pub(crate) fn loop_kept() -> Result<(), Diagnostic> {
    aula_mobject::looping::take_breach().map_err(crate::convert::breach)
}

thread_local! {
    /// The number of functions of the author that a step of the picture runs now.
    static FUNCTIONS: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
}

/// Runs `call`, a function of the author that runs again on each step of the picture.
pub(crate) fn in_function(call: impl FnOnce()) {
    FUNCTIONS.set(FUNCTIONS.get() + 1);
    call();
    FUNCTIONS.set(FUNCTIONS.get() - 1);
}

/// The loop that plays `anim` again and again, from the part `start_at` of its first round.
pub(crate) fn looped(anim: aula_mobject::anim::Anim, start_at: f64) -> Result<Mob, Diagnostic> {
    aula_scene::looped(anim, start_at).map_err(crate::convert::breach)
}

/// The error of a loop with a part `start_at` that is not in a round, or of a loop that a function
/// makes on each step.
pub(crate) fn loop_checks(start_at: f64) -> Result<(), Diagnostic> {
    if !(0.0..=1.0).contains(&start_at) {
        return Err(crate::convert::err_code(
            format!("Loop: startAt is {start_at}, and it must be from 0 to 1"),
            Some("`startAt` is a part of one round, not seconds."),
            "bad-argument",
        ));
    }
    if FUNCTIONS.get() > 0 {
        return Err(crate::convert::err_code(
            "a loop that is made again on each step always shows its start".to_string(),
            Some("Make the loop one time, before the function."),
            "loop-in-function",
        ));
    }
    Ok(())
}

impl GuestMobjectHandle for MobjectRes {
    fn children(&self) -> Result<Vec<MobjectHandle>, Diagnostic> {
        self.m().children().into_iter().map(wrap).collect()
    }
    fn children_version(&self) -> f64 {
        self.m().children_version() as f64
    }
    fn add(&self, m: MobjectHandleBorrow<'_>) -> Result<(), Diagnostic> {
        let child = of(&m);
        if self.m().is_camera_frame() {
            return Err(crate::convert::breach(aula_mobject::camera_frame::no_child()));
        }
        aula_mobject::limits::group_depth(self.m().class_name(), [&child])
            .map_err(crate::convert::breach)?;
        self.m().add(&child);
        Ok(())
    }
    fn remove(&self, m: MobjectHandleBorrow<'_>) -> Result<(), Diagnostic> {
        self.m().remove(&of(&m));
        Ok(())
    }
    fn family(&self) -> Result<Vec<MobjectHandle>, Diagnostic> {
        self.m().family().into_iter().map(wrap).collect()
    }
    fn family_version(&self) -> f64 {
        self.m().family_version() as f64
    }
    fn has_points(&self) -> bool {
        self.m().has_points()
    }
    fn id(&self) -> u32 {
        self.m().id() as u32
    }
    fn copy(&self) -> Result<MobjectHandle, Diagnostic> {
        wrap(self.m().copy())
    }
    fn bounds(&self) -> Option<((f64, f64), (f64, f64))> {
        self.m().bounds().map(|(lo, hi)| (point(lo), point(hi)))
    }
    fn critical(&self, d: (f64, f64)) -> Result<(f64, f64), Diagnostic> {
        Ok(point(self.m().critical(pt(label!("getCriticalPoint"), "direction", d)?)))
    }
    fn center(&self) -> (f64, f64) {
        point(self.m().get_center())
    }
    fn left_point(&self) -> (f64, f64) {
        point(self.m().get_left())
    }
    fn right_point(&self) -> (f64, f64) {
        point(self.m().get_right())
    }
    fn top_point(&self) -> (f64, f64) {
        point(self.m().get_top())
    }
    fn bottom_point(&self) -> (f64, f64) {
        point(self.m().get_bottom())
    }
    fn x(&self) -> f64 {
        self.m().x()
    }
    fn y(&self) -> f64 {
        self.m().y()
    }
    fn width(&self) -> f64 {
        self.m().width()
    }
    fn height(&self) -> f64 {
        self.m().height()
    }
    fn left(&self) -> f64 {
        self.m().left()
    }
    fn right(&self) -> f64 {
        self.m().right()
    }
    fn top(&self) -> f64 {
        self.m().top()
    }
    fn bottom(&self) -> f64 {
        self.m().bottom()
    }
    fn start(&self) -> Result<(f64, f64), Diagnostic> {
        self.points_of_its_own(label!("getStart"))?;
        Ok(point(self.m().start()))
    }
    fn end(&self) -> Result<(f64, f64), Diagnostic> {
        self.points_of_its_own(label!("getEnd"))?;
        Ok(point(self.m().end()))
    }
    fn path_ends(&self) -> Option<((f64, f64), (f64, f64))> {
        self.m().path_ends().map(|(start, end)| (point(start), point(end)))
    }
    fn put_ends_on(
        &self,
        start: (f64, f64),
        end: (f64, f64),
        to_start: (f64, f64),
        to_end: (f64, f64),
    ) -> Result<(), Diagnostic> {
        let l = label!("putStartAndEndOn");
        let from = (pt(l, "start", start)?, pt(l, "end", end)?);
        let to = (pt(l, "start", to_start)?, pt(l, "end", to_end)?);
        aula_mobject::shapes::put_ends_on(self.m(), from, to);
        Ok(())
    }
    fn is_closed(&self) -> bool {
        self.m().is_closed()
    }
    fn bezier_tuples(&self) -> Vec<((f64, f64), (f64, f64), (f64, f64), (f64, f64))> {
        self.m()
            .bezier_tuples()
            .into_iter()
            .map(|[a, b, c, d]| (point(a), point(b), point(c), point(d)))
            .collect()
    }
    fn point_from_proportion(&self, alpha: f64) -> Result<(f64, f64), Diagnostic> {
        let l = label!("pointFromProportion");
        self.points_of_its_own(l)?;
        Ok(point(self.m().point_from_proportion(num(l, "alpha", alpha)?)))
    }
    fn apply_points(&self, f: u32) -> Result<(), Diagnostic> {
        let cb = Callback(f);
        run(|| {
            self.m().apply_points(|p| cb.point(p).unwrap_or(p));
            loop_kept()
        })
    }
    fn shift(&self, v: (f64, f64)) -> Result<(), Diagnostic> {
        self.m().shift(pt(label!("shift"), "vector", v)?);
        Ok(())
    }
    fn scale(&self, k: f64) -> Result<(), Diagnostic> {
        self.m().scale(num(label!("scale"), "scaleFactor", k)?);
        Ok(())
    }
    fn scale_about(&self, k: f64, about: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("scale");
        self.m().scale_about(num(l, "scaleFactor", k)?, pt(l, "aboutPoint", about)?);
        Ok(())
    }
    fn scale_about_edge(&self, k: f64, edge: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("scale");
        self.m().scale_about_edge(num(l, "scaleFactor", k)?, pt(l, "aboutEdge", edge)?);
        Ok(())
    }
    fn stretch(&self, k: f64, dim: u32, edge: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("stretch");
        if dim > 1 {
            return Err(crate::convert::err_code(
                format!("{l}: dim must be 0 (x) or 1 (y); got the number {dim}"),
                None,
                "mobject-bad-dim",
            ));
        }
        self.m().stretch(num(l, "factor", k)?, dim as usize, pt(l, "aboutEdge", edge)?);
        Ok(())
    }
    fn stretch_to_fit_height(&self, h: f64, edge: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("stretchToFitHeight");
        self.m().stretch_to_fit_height(num(l, "height", h)?, pt(l, "aboutEdge", edge)?);
        Ok(())
    }
    fn stretch_to_fit_width(&self, w: f64, edge: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("stretchToFitWidth");
        self.m().stretch_to_fit_width(num(l, "width", w)?, pt(l, "aboutEdge", edge)?);
        Ok(())
    }
    fn scale_to_fit_width(&self, w: f64) -> Result<(), Diagnostic> {
        self.m().scale_to_fit_width(num(label!("scaleToFitWidth"), "width", w)?);
        Ok(())
    }
    fn scale_to_fit_height(&self, h: f64) -> Result<(), Diagnostic> {
        self.m().scale_to_fit_height(num(label!("scaleToFitHeight"), "height", h)?);
        Ok(())
    }
    fn rotate(&self, angle: f64) -> Result<(), Diagnostic> {
        self.m().rotate(num(label!("rotate"), "angle", angle)?);
        Ok(())
    }
    fn rotate_about(&self, angle: f64, about: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("rotate");
        self.m().rotate_about(num(l, "angle", angle)?, pt(l, "aboutPoint", about)?);
        Ok(())
    }
    fn move_to(&self, p: (f64, f64)) -> Result<(), Diagnostic> {
        self.m().move_to(pt(label!("moveTo"), "pointOrMobject", p)?);
        Ok(())
    }
    fn to_corner(&self, d: (f64, f64), buff: f64) -> Result<(), Diagnostic> {
        let l = label!("toCorner");
        self.m().to_corner(pt(l, "corner", d)?, num(l, "buff", buff)?);
        Ok(())
    }
    fn to_edge(&self, d: (f64, f64), buff: f64) -> Result<(), Diagnostic> {
        let l = label!("toEdge");
        self.m().to_edge(pt(l, "edge", d)?, num(l, "buff", buff)?);
        Ok(())
    }
    fn align_to(&self, other: MobjectHandleBorrow<'_>, d: (f64, f64)) -> Result<(), Diagnostic> {
        self.m().align_to(&of(&other), pt(label!("alignTo"), "direction", d)?);
        Ok(())
    }
    fn align_to_point(&self, p: (f64, f64), d: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("alignTo");
        self.m().align_to_point(pt(l, "mobjectOrPoint", p)?, pt(l, "direction", d)?);
        Ok(())
    }
    fn replace(
        &self,
        other: MobjectHandleBorrow<'_>,
        dim: u32,
        stretch: bool,
    ) -> Result<(), Diagnostic> {
        let other = of(&other);
        if stretch {
            self.m().replace_stretched(&other);
        } else {
            match dim {
                0 => self.m().scale_to_fit_width(other.width()),
                1 => self.m().scale_to_fit_height(other.height()),
                _ => {
                    return Err(crate::convert::err_code(
                        format!(
                            "{}: dimToMatch must be 0 (x) or 1 (y); got the number {dim}",
                            label!("replace")
                        ),
                        None,
                        "mobject-bad-dim",
                    ));
                }
            };
            self.m().move_to_mob(&other);
        }
        Ok(())
    }
    fn arrange(
        &self,
        d: (f64, f64),
        buff: Option<f64>,
        center: Option<bool>,
        edge: Option<(f64, f64)>,
    ) -> Result<(), Diagnostic> {
        let l = label!("arrange");
        self.m().arrange(
            pt(l, "direction", d)?,
            num_or(l, "buff", buff, MED_SMALL_BUFF)?,
            center.unwrap_or(true),
            pt(l, "alignedEdge", edge.unwrap_or((0.0, 0.0)))?,
        );
        Ok(())
    }
    fn proportion_from_point(&self, point: (f64, f64)) -> Result<f64, Diagnostic> {
        let l = label!("proportionFromPoint");
        let p = pt(l, "point", point)?;
        self.m().proportion_from_point(p).ok_or_else(|| {
            crate::convert::err_code(
                format!(
                    "{l}: the point [{}, {}] is not on the path",
                    js_number(p[0]),
                    js_number(p[1])
                ),
                None,
                "mobject-not-on-path",
            )
        })
    }
    fn flip(&self, axis: (f64, f64), about: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("flip");
        let axis = pt(l, "axis", axis)?;
        let about = pt(l, "aboutPoint", about)?;
        self.m().flip(axis, about).map(|_| ()).ok_or_else(|| {
            crate::convert::err_code(
                format!("{l}: axis must not be [0, 0]"),
                None,
                "mobject-zero-axis",
            )
        })
    }
    fn align_on_border(&self, direction: (f64, f64), buff: f64) -> Result<(), Diagnostic> {
        let l = label!("alignOnBorder");
        let direction = pt(l, "direction", direction)?;
        let buff = num(l, "buff", buff)?;
        self.m().align_on_border(direction, buff);
        Ok(())
    }
    fn shift_onto_screen(&self, buff: f64) -> Result<(), Diagnostic> {
        let l = label!("shiftOntoScreen");
        let buff = num(l, "buff", buff)?;
        self.m().shift_onto_screen(buff);
        Ok(())
    }
    fn arrange_in_grid(&self, o: GridSettings) -> Result<(), Diagnostic> {
        let l = label!("arrangeInGrid");
        let buff = [num(l, "buff[0]", o.buff.0)?, num(l, "buff[1]", o.buff.1)?];
        let cell_alignment = pt(l, "cellAlignment", o.cell_alignment)?;
        let check_sizes = |name: &str,
                           values: Option<Vec<Option<f64>>>|
         -> Result<Option<Vec<Option<f64>>>, Diagnostic> {
            values
                .map(|xs| {
                    xs.into_iter()
                        .enumerate()
                        .map(|(i, x)| x.map(|x| num(l, &format!("{name}[{i}]"), x)).transpose())
                        .collect::<Result<Vec<_>, _>>()
                })
                .transpose()
        };
        let row_heights = check_sizes("rowHeights", o.row_heights)?;
        let col_widths = check_sizes("colWidths", o.col_widths)?;
        let options = aula_mobject::mobject::GridSettings {
            rows: o.rows.map(|n| count(l, "rows", n, 0)).transpose()?,
            cols: o.cols.map(|n| count(l, "cols", n, 0)).transpose()?,
            buff,
            cell_alignment,
            row_alignments: o.row_alignments,
            col_alignments: o.col_alignments,
            row_heights,
            col_widths,
            flow_order: o.flow_order,
        };
        self.m()
            .arrange_in_grid(&options)
            .map(|_| ())
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "arrange-in-grid"))
    }
    fn align_points(&self, other: MobjectHandleBorrow<'_>) -> Result<(), Diagnostic> {
        let other = of(&other);
        self.m().align_points(&other);
        aula_mobject::limits::curves(self.m(), self.m().class_name())
            .map_err(crate::convert::breach)?;
        aula_mobject::limits::curves(&other, other.class_name()).map_err(crate::convert::breach)?;
        loop_kept()
    }
    fn add_n_more_submobjects(&self, n: f64) -> Result<(), Diagnostic> {
        self.m().add_n_more_submobjects(count(label!("addNMoreSubmobjects"), "n", n, 0)?);
        loop_kept()
    }
    fn get_subpath_split_indices_from_points(
        &self,
        points: Vec<(f64, f64)>,
        tolerance: f64,
    ) -> Result<Vec<(u32, u32)>, Diagnostic> {
        let l = label!("getSubpathSplitIndicesFromPoints");
        let ps = pts(l, "points", &points)?;
        let tolerance = num(l, "tolerance", tolerance)?;
        Ok(aula_mobject::mobject::subpath_split_indices_from_points(&ps, tolerance)
            .into_iter()
            .map(|(a, b)| (a as u32, b as u32))
            .collect())
    }
    fn match_style(&self, other: MobjectHandleBorrow<'_>, family: bool) -> Result<(), Diagnostic> {
        self.m().match_style(&of(&other), family);
        loop_kept()
    }
    fn set_fill(
        &self,
        c: Option<String>,
        opacity: Option<f64>,
        family: Option<bool>,
    ) -> Result<(), Diagnostic> {
        let l = label!("setFill");
        let c = c.map(|c| color(l, "color", &c)).transpose()?;
        let opacity = opacity.map(|o| num(l, "opacity", o)).transpose()?;
        self.m().restyle(family.unwrap_or(true), |s| {
            if let Some(c) = c {
                s.fill = c;
            }
            if let Some(o) = opacity {
                s.fill_opacity = o;
            }
        });
        loop_kept()
    }
    fn set_stroke(
        &self,
        c: Option<String>,
        width: Option<f64>,
        opacity: Option<f64>,
        family: Option<bool>,
    ) -> Result<(), Diagnostic> {
        let l = label!("setStroke");
        let c = c.map(|c| color(l, "color", &c)).transpose()?;
        let width = width.map(|w| num(l, "width", w)).transpose()?;
        let opacity = opacity.map(|o| num(l, "opacity", o)).transpose()?;
        self.m().restyle(family.unwrap_or(true), |s| {
            if let Some(c) = c {
                s.stroke = c;
            }
            if let Some(w) = width {
                s.stroke_width = w;
            }
            if let Some(o) = opacity {
                s.stroke_opacity = o;
            }
        });
        loop_kept()
    }
    fn set_color(&self, c: String, family: bool) -> Result<(), Diagnostic> {
        let c = color(label!("setColor"), "color", &c)?;
        self.m().restyle(family, |s| {
            s.fill = c;
            s.stroke = c;
        });
        loop_kept()
    }
    fn set_opacity(&self, o: f64, family: bool) -> Result<(), Diagnostic> {
        let o = num(label!("setOpacity"), "opacity", o)?;
        self.m().restyle(family, |s| {
            s.fill_opacity = o;
            s.stroke_opacity = o;
        });
        loop_kept()
    }
    fn fade(&self, d: f64, family: bool) -> Result<(), Diagnostic> {
        let d = num(label!("fade"), "darkness", d)?;
        self.m().restyle(family, |s| {
            s.fill_opacity *= 1.0 - d;
            s.stroke_opacity *= 1.0 - d;
        });
        loop_kept()
    }
    fn set_cap_style(&self, cap: CapStyle, family: bool) -> Result<(), Diagnostic> {
        let cap = match cap {
            CapStyle::Auto => aula_mobject::CapStyle::Auto,
            CapStyle::Round => aula_mobject::CapStyle::Round,
            CapStyle::Butt => aula_mobject::CapStyle::Butt,
            CapStyle::Square => aula_mobject::CapStyle::Square,
        };
        self.m().restyle(family, |s| s.cap = cap);
        loop_kept()
    }
    fn cap_style(&self) -> CapStyle {
        match self.m().style().cap {
            aula_mobject::CapStyle::Auto => CapStyle::Auto,
            aula_mobject::CapStyle::Round => CapStyle::Round,
            aula_mobject::CapStyle::Butt => CapStyle::Butt,
            aula_mobject::CapStyle::Square => CapStyle::Square,
        }
    }
    fn set_joint_type(&self, joint: JointType, family: bool) -> Result<(), Diagnostic> {
        let joint = match joint {
            JointType::Auto => aula_mobject::JointType::Auto,
            JointType::Round => aula_mobject::JointType::Round,
            JointType::Bevel => aula_mobject::JointType::Bevel,
            JointType::Miter => aula_mobject::JointType::Miter,
        };
        self.m().restyle(family, |s| s.joint = joint);
        loop_kept()
    }
    fn joint_type(&self) -> JointType {
        match self.m().style().joint {
            aula_mobject::JointType::Auto => JointType::Auto,
            aula_mobject::JointType::Round => JointType::Round,
            aula_mobject::JointType::Bevel => JointType::Bevel,
            aula_mobject::JointType::Miter => JointType::Miter,
        }
    }
    fn set_z_index(&self, z: f64, family: bool) -> Result<(), Diagnostic> {
        self.m().set_z_index(num(label!("setZIndex"), "zIndexValue", z)?, family);
        Ok(())
    }
    fn z_index(&self) -> f64 {
        self.m().z_index()
    }
    fn pointwise_become_partial(
        &self,
        other: MobjectHandleBorrow<'_>,
        a: f64,
        b: f64,
    ) -> Result<(), Diagnostic> {
        let l = label!("pointwiseBecomePartial");
        let (a, b) = (num(l, "a", a)?, num(l, "b", b)?);
        self.m().pointwise_become_partial(&of(&other), a, b);
        loop_kept()
    }
    fn fill_opacity(&self) -> f64 {
        self.m().fill_opacity()
    }
    fn stroke_opacity(&self) -> f64 {
        self.m().stroke_opacity()
    }
    fn stroke_width(&self) -> f64 {
        self.m().stroke_width()
    }
    fn fill_color(&self) -> String {
        hex(self.m().fill_color())
    }
    fn stroke_color(&self) -> String {
        hex(self.m().style().stroke)
    }
    fn become_copy_of(&self, other: MobjectHandleBorrow<'_>) -> Result<(), Diagnostic> {
        self.m().become_copy_of(&of(&other));
        loop_kept()
    }
    fn text(&self) -> String {
        self.m().text()
    }
    fn font_size(&self) -> f64 {
        self.m().font_size()
    }
    fn add_updater(&self, f: u32) -> Result<(), Diagnostic> {
        let cb = Callback(f);
        run(|| {
            self.m().add_keyed_updater(f, move |_| in_function(|| host::call_updater(cb.id())));
            Ok(())
        })
    }
    fn remove_updater(&self, f: u32) {
        self.m().remove_updater(f);
    }
    fn clear_updaters(&self, recursive: bool) {
        self.m().clear_updaters_of(recursive);
    }
    fn update(&self, recursive: bool) -> Result<(), Diagnostic> {
        run(|| {
            self.m().update_of(recursive);
            Ok(())
        })
    }
    fn suspend_updating(&self, recursive: bool) {
        self.m().suspend_updating_of(recursive);
    }
    fn resume_updating(&self, recursive: bool) -> Result<(), Diagnostic> {
        run(|| {
            self.m().resume_updating_of(recursive);
            Ok(())
        })
    }
    fn generate_target(&self) -> Result<MobjectHandle, Diagnostic> {
        wrap(self.m().generate_target())
    }
    fn target(&self) -> Result<Option<MobjectHandle>, Diagnostic> {
        self.m().target().map(wrap).transpose()
    }
    fn set_target(&self, t: MobjectHandleBorrow<'_>) {
        self.m().set_target(of(&t));
    }
    fn save_state(&self) {
        self.m().save_state();
    }
    fn restore(&self) -> Result<(), Diagnostic> {
        if self.m().restore() { loop_kept() } else { Err(no_saved_state(label!("restore"))) }
    }
    fn get_value(&self) -> Result<f64, Diagnostic> {
        self.m().number_value().ok_or_else(|| not_a_number(label!("getValue")))
    }
    fn set_value(&self, v: f64) -> Result<(), Diagnostic> {
        let l = label!("setValue");
        let v = num(l, "number", v)?;
        if self.m().set_value(v).map_err(font_error)? { Ok(()) } else { Err(not_a_number(l)) }
    }
    fn get_points(&self) -> Vec<(f64, f64)> {
        self.m().points().into_iter().map(point).collect()
    }
    fn set_points(&self, points: Vec<(f64, f64)>) -> Result<(), Diagnostic> {
        let l = label!("setPoints");
        let ps = pts(l, "points", &points)?;
        self.m().set_points(&ps).ok_or_else(|| {
            crate::convert::err_code(
                format!(
                    "{l}: points must be one point or four points for each curve (a multiple of 4); got {}",
                    ps.len()
                ),
                Some(
                    "each curve is [anchor, handle, handle, anchor], as mob.getPoints() gives them",
                ),
                "mobject-bad-points",
            )
        })?;
        aula_mobject::limits::curves(self.m(), self.m().class_name())
            .map_err(crate::convert::breach)?;
        loop_kept()
    }
    fn set_points_smoothly(&self, points: Vec<(f64, f64)>) -> Result<(), Diagnostic> {
        self.m().set_points_smoothly(&pts(label!("setPointsSmoothly"), "points", &points)?);
        aula_mobject::limits::curves(self.m(), self.m().class_name())
            .map_err(crate::convert::breach)?;
        loop_kept()
    }
    fn add_tip(&self, length: f64, width: f64, at_start: bool) -> Result<(), Diagnostic> {
        let l = label!("addTip");
        let (length, width) = (num(l, "tipLength", length)?, num(l, "tipWidth", width)?);
        if self.m().add_tip(length, width, at_start) {
            loop_kept()
        } else {
            Err(crate::convert::err_code(
                format!("{l}: the Mobject has no path of its own to put a tip on"),
                None,
                "mobject-no-tip-path",
            ))
        }
    }
}

/// The error of `restore` without `save-state`.
pub(crate) fn no_saved_state(l: &str) -> Diagnostic {
    crate::convert::err_code(
        format!("{l}: the Mobject has no saved state"),
        Some("call mob.saveState() first, then change it, then restore it"),
        "mobject-no-saved-state",
    )
}

/// The error of a number method on a Mobject that is not a number.
fn not_a_number(l: &str) -> Diagnostic {
    crate::convert::err_code(
        format!("{l}: the Mobject is not a DecimalNumber or an Integer"),
        None,
        "mobject-not-number",
    )
}

/// A number (`m.DecimalNumber`, `m.Integer`).
pub(crate) fn decimal_number(value: f64, o: NumberSettings) -> Result<MobjectHandle, Diagnostic> {
    let l = "DecimalNumber";
    let number = aula_mobject::numbers::Number {
        value: num(l, "number", value)?,
        num_decimal_places: o.num_decimal_places as usize,
        include_sign: o.include_sign,
        group_with_commas: o.group_with_commas,
        unit: o.unit,
        edge_to_fix: pt(l, "edgeToFix", o.edge_to_fix)?,
    };
    aula_mobject::numbers::decimal_number(
        number,
        num(l, "fontSize", o.font_size)?,
        color(l, "color", &o.color)?,
        &face_style(l, o.face)?,
    )
    .map_err(font_error)
    .and_then(wrap)
}

/// A number line (`m.NumberLine`).
pub(crate) fn number_line(o: NumberLineSettings) -> Result<MobjectHandle, Diagnostic> {
    let l = "NumberLine";
    let (min, max, step) = o.x_range;
    let (min, max, step) =
        (num(l, "xRange[0]", min)?, num(l, "xRange[1]", max)?, num(l, "xRange[2]", step)?);
    if max <= min || step <= 0.0 {
        return Err(crate::convert::err_code(
            format!(
                "{l}: xRange must be [min, max, step] with min < max and step > 0; got [{min}, {max}, {step}]"
            ),
            None,
            "number-line-bad-range",
        ));
    }
    let nums = |param: &str, xs: &[f64]| -> Result<Vec<f64>, Diagnostic> {
        xs.iter().enumerate().map(|(i, x)| num(l, &format!("{param}[{i}]"), *x)).collect()
    };
    let opt_num = |param: &str, x: Option<f64>, fallback: f64| -> Result<f64, Diagnostic> {
        x.map_or(Ok(fallback), |x| num(l, param, x))
    };
    let elongated = o.numbers_with_elongated_ticks.unwrap_or_default();
    let numbers_to_exclude = o.numbers_to_exclude.unwrap_or_default();
    let line_color = match o.color {
        Some(c) => color(l, "color", &c)?,
        None => aula_mobject::color::ink(),
    };
    let label_direction = match o.label_direction {
        Some(p) => pt(l, "labelDirection", p)?,
        None => aula_mobject::DOWN,
    };
    aula_mobject::graphing::number_line(&aula_mobject::graphing::NumberLineOpts {
        x_range: [min, max, step],
        length: o.length.map(|x| num(l, "length", x)).transpose()?,
        unit_size: opt_num("unitSize", o.unit_size, 1.0)?,
        include_ticks: o.include_ticks.unwrap_or(true),
        tick_size: opt_num("tickSize", o.tick_size, 0.1)?,
        numbers_with_elongated_ticks: nums("numbersWithElongatedTicks", &elongated)?,
        longer_tick_multiple: opt_num("longerTickMultiple", o.longer_tick_multiple, 2.0)?,
        exclude_origin_tick: o.exclude_origin_tick.unwrap_or(false),
        rotation: opt_num("rotation", o.rotation, 0.0)?,
        stroke_width: opt_num("strokeWidth", o.stroke_width, 2.0)?,
        color: line_color,
        include_tip: o.include_tip.unwrap_or(false),
        tip_width: opt_num("tipWidth", o.tip_width, DEFAULT_ARROW_TIP_LENGTH)?,
        tip_height: opt_num("tipHeight", o.tip_height, DEFAULT_ARROW_TIP_LENGTH)?,
        include_numbers: o.include_numbers,
        font_size: opt_num("fontSize", o.font_size, 36.0)?,
        number_face: face_style(l, o.number_face)?,
        label_direction,
        line_to_number_buff: opt_num("lineToNumberBuff", o.line_to_number_buff, MED_SMALL_BUFF)?,
        num_decimal_places: o.num_decimal_places as usize,
        numbers_to_exclude: nums("numbersToExclude", &numbers_to_exclude)?,
        numbers_to_include: o
            .numbers_to_include
            .map(|xs| nums("numbersToInclude", &xs))
            .transpose()?,
    })
    .map_err(|e| match e {
        NumberLineError::Font(e) => font_error(e),
        NumberLineError::Range(e) => crate::bad_range(l, &format!("xRange {e}")),
    })
    .and_then(wrap)
}

/// Class names for `named` live as long as the instance (a few short strings).
fn intern(name: String) -> &'static str {
    thread_local! {
        static NAMES: std::cell::RefCell<Vec<&'static str>> = const { std::cell::RefCell::new(Vec::new()) };
    }
    NAMES.with(|n| {
        let mut n = n.borrow_mut();
        if let Some(s) = n.iter().find(|s| **s == name) {
            return *s;
        }
        let s: &'static str = Box::leak(name.into_boxed_str());
        n.push(s);
        s
    })
}

/// A number that animations change and updaters read.
pub struct TrackerRes(motion::ValueTracker);

impl GuestTrackerHandle for TrackerRes {
    fn new(value: f64) -> TrackerRes {
        TrackerRes(motion::ValueTracker::new(value))
    }
    fn get_value(&self) -> f64 {
        self.0.get_value()
    }
    fn set_value(&self, v: f64) -> Result<(), Diagnostic> {
        self.0.set_value(num("ValueTracker.setValue", "value", v)?);
        Ok(())
    }
    fn animate_to(&self, v: f64) -> Result<AnimationHandle, Diagnostic> {
        Ok(AnimationRes::handle(self.0.animate_to(num(
            "ValueTracker.animate.setValue",
            "value",
            v,
        )?)))
    }
    fn animate_by(&self, d: f64) -> Result<AnimationHandle, Diagnostic> {
        Ok(AnimationRes::handle(self.0.animate_by(num(
            "ValueTracker.animate.incrementValue",
            "delta",
            d,
        )?)))
    }
}
