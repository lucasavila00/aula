//! # What it is
//!
//! The aula engine as one WebAssembly component: the API of a drawing library, with the names of Manim. The code of a chapter
//! calls it, through the TypeScript of `packages/aula-engine` and `@beff/aula`. It knows the words of a drawing (mobject,
//! animation, scene) and those of a chapter (paragraph, say, show, narration).
//!
//! It is one crate because it is a WebAssembly module of its own. The code of a chapter can come from other people: a crash, or
//! too much memory, stays in the module.
//!
//! # What it refuses
//!
//! - **A function that another one gives.** The left edge of an object looks right here, but it is `critical` with the
//!   direction `[-1, 0]`. Only the authoring API has a name for each edge.
//! - **A default of the authoring API that needs a rule of Rust.** An `option` is absent for the default of Manim. Each other
//!   argument is required and checked.
//! - **A step of a command.** The timeline of a whole video looks right here, because it is made of the chapters. The `aula`
//!   program makes it with the same Rust crates, in native code.
//!
//! It opens no file and has no clock: the bytes of a picture and of a font, and the times of the speech, are arguments.
//!
//! # What it exports
//!
//! The crate has no Rust API. Its interface is `wit/engine.wit`, and the TypeScript types come from that file.
//!
//! | Part of the interface | Why a drawing library has it |
//! | --- | --- |
//! | `mobject-handle`, `animation-handle`, `tracker-handle` | An object, an animation and a value that changes, each shared with the engine |
//! | The functions that make a shape, a text, a formula, a graph or a table | The classes of Manim |
//! | The functions that make an animation | The animations of Manim |
//! | The functions on points, curves and colours | The helper functions of Manim |
//! | `chapter-handle`, `finished-chapter` | The run of one chapter: its text, its moves on the clock of the narration, its problems, its timeline and its scene file |
//! | `slide-layout` | The text of the slides of a chapter in lines, at one size |
//! | `title-lines` | The title of a chapter card in one or two lines |
//! | `check-file` | The error of a file that a chapter gives to a picture, a clip or a font |
//! | `thrown-diagnostic`, `stack-frames` | An error that the code of a chapter throws, as a problem at its line |
//! | `ends-sentence`, `matches-glob` | Two questions of the rules of a project |
//! | `count-text`, `duration-text`, `memory-text` | A number in the message of a rule or of an error of TypeScript, in the one form of aula-diagnostic |
//! | `read-scene`, `estimate-narration` | Only for the tests of the TypeScript packages |
//! | `host` | What the engine calls in JavaScript: a function of the chapter by its number, and the message of a panic |
//!
//! The program `constants` prints the constants that TypeScript has too. `pnpm install` runs it.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | The shapes, the text and the animations | `aula-mobject` |
//! | Run a chapter on the clock of its narration | `aula-stage` |
//! | The form of the scene file | `aula-scene` |
//! | The times and the captions of a whole video | `aula-timing` and `aula-caption`, which the `aula` program calls |
//! | The names and the defaults that an author sees | `@beff/aula` |
//! | Draw a saved scene in a page | `aula-sampler` |

mod chapter;
mod convert;
mod file_use;
mod mobject;
mod plan;
mod scene;
mod text;
mod thrown;
mod trace;

use std::cell::RefCell;
use std::f64::consts::TAU;
use std::rc::Rc;

use aula_mobject::geometry::js_number;
use aula_mobject::{Anim, Color, Mob, P};

/// The bindings that wit-bindgen generates from `wit/engine.wit`.
#[allow(unsafe_code, missing_docs, dead_code, clippy::all)]
mod bindings {
    wit_bindgen::generate!({
        world: "aula:engine/aula",
        path: "wit",
    });
    use super::Component;
    export!(Component with_types_in self);
}

use bindings::aula::engine::types::Diagnostic;
use bindings::exports::aula::engine::engine::{
    AnimationHandle, AnimationHandleBorrow, BarChartLayoutInfo, BooleanOp, CameraEffect,
    CameraEffectChange, CircumscribeFrame, CircumscribeSettings, CodeSettings, ExpandDirection,
    FlashSettings, Glyph, GraphLayout, Guest, GuestAnimationHandle, HighlightedCode,
    InputSampleType, LayoutOptions, MarkedText, Mismatches, MobjectHandle, MobjectHandleBorrow,
    PolarLabel, PolarPlaneSettings, Rate, RateName, RiemannRectangle, RiemannSamples,
    SecantSettings, ShapeStyle, StreamLine, TableGridOptions, TextSettings,
};

/// The component.
pub(crate) struct Component;

thread_local! {
    /// The Mobject that the last `call-redraw` handed back.
    static REDRAWN: RefCell<Option<Mob>> = const { RefCell::new(None) };
}

/// Runs an export with the panic hook installed. A Rust panic is an engine bug: the hook reports it to
/// the host, then the instance traps.
///
/// JS callbacks (updaters, checks, `always-redraw`, `update-from-alpha`, `apply-points`) are
/// host calls by id. When a callback throws, the host keeps the error and the engine finishes its
/// step with a neutral value; then the host throws the error from the export that the chapter called.
pub(crate) fn run<T>(f: impl FnOnce() -> Result<T, Diagnostic>) -> Result<T, Diagnostic> {
    hook();
    f()
}

/// Ends the run of a chapter: drops the object that the last `call-redraw` handed back, and
/// frees the content of each object of the run ([`aula_mobject::close_run`]).
fn close_run() {
    let redrawn = REDRAWN.with(|r| r.borrow_mut().take());
    drop(redrawn);
    aula_mobject::close_run();
}

/// The panic hook: an engine bug is reported to the host before the trap.
fn hook() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        std::panic::set_hook(Box::new(|info| {
            bindings::aula::engine::host::report_panic(&info.to_string());
        }));
    });
}

/// A JS function the engine keeps: dropped with the last Rust owner. Closures call
/// [`Callback::id`] so that they own the whole value (a field access would capture only
/// the id, and the function would be dropped at once).
pub(crate) struct Callback(pub u32);

impl Callback {
    fn id(&self) -> u32 {
        self.0
    }

    /// The point that the function gives for `p`; None when it failed.
    fn point(&self, p: P) -> Option<P> {
        bindings::aula::engine::host::call_point(self.0, point(p)).map(xy)
    }

    /// The vector of a field at `p`; None where the field has no value, or when it failed.
    fn field(&self, p: P) -> Option<P> {
        bindings::aula::engine::host::call_field(self.0, point(p)).map(xy)
    }

    /// The value of a formula at `p`, the first number of its vector.
    fn value(&self, p: P) -> Option<f64> {
        self.field(p).map(|[x, _]| x)
    }
}

impl Drop for Callback {
    fn drop(&mut self) {
        bindings::aula::engine::host::drop_callback(self.0);
    }
}

// --- argument checks -------------------------------------------------------------------

fn wrong(label: &str, param: &str, expected: &str, got: String) -> Diagnostic {
    crate::convert::err_code(
        format!("{label}: {param} must be {expected}; got {got}"),
        None,
        "bad-argument",
    )
}

/// The error of a method on a Mobject that has no own points.
fn no_points(label: &str, m: &Mob) -> Diagnostic {
    crate::convert::err_code(
        format!("{label}: the {} has no points of its own", m.class_name()),
        Some("call it on a part that has points, such as mob.submobjects[0]"),
        "mobject-no-points",
    )
}

/// The point of two numbers of the interface.
pub(crate) fn xy(p: (f64, f64)) -> P {
    [p.0, p.1]
}

/// The points of the interface.
pub(crate) fn xys(ps: &[(f64, f64)]) -> Vec<P> {
    ps.iter().copied().map(xy).collect()
}

/// The angle of an arc that the engine calculated: no arc goes through its points when it is not finite.
fn arc_angle(angle: f64) -> Result<f64, Diagnostic> {
    if angle.is_finite() {
        return Ok(angle);
    }
    Err(wrong("Arc", "angle", "a finite number", format!("the number {}", js_number(angle))))
}

/// A count of an author: a whole number of `least` or more, up to the limit.
pub(crate) fn count(
    label: &str,
    param: &str,
    n: f64,
    least: usize,
) -> Result<aula_mobject::limits::Count, Diagnostic> {
    aula_mobject::limits::Count::new(n, least).map_err(|e| {
        crate::convert::err_code(format!("{label}: {param} {e}"), None, "bad-argument")
    })
}

/// The error of a range of `label`: `e` starts with the name of the argument.
fn bad_range(label: &str, e: &str) -> Diagnostic {
    crate::convert::err_code(format!("{label}: {e}"), None, "bad-argument")
}

/// `"#RRGGBB"`.
pub(crate) fn color(label: &str, param: &str, s: &str) -> Result<Color, Diagnostic> {
    let b = s.as_bytes();
    if b.len() == 7 && b[0] == b'#' && b[1..].iter().all(u8::is_ascii_hexdigit) {
        Ok(Color::hex(s))
    } else {
        Err(wrong(label, param, "a colour \"#RRGGBB\"", format!("the string {s:?}")))
    }
}

/// The colours of a vector field, one or more.
fn field_colors(colors: &[String]) -> Result<Vec<Color>, Diagnostic> {
    let l = "VectorField";
    if colors.is_empty() {
        return Err(wrong(l, "colors", "a list of one or more colours", "an empty list".into()));
    }
    colors.iter().enumerate().map(|(i, c)| color(l, &format!("colors[{i}]"), c)).collect()
}

/// `"#RRGGBB"`, or the Manim default when the option is absent.
pub(crate) fn color_or(
    label: &str,
    param: &str,
    c: Option<String>,
    default: Color,
) -> Result<Color, Diagnostic> {
    Ok(c.map(|c| color(label, param, &c)).transpose()?.unwrap_or(default))
}

/// The hex form of a colour, each channel truncated as Manim's `to_hex` does.
pub(crate) fn hex(c: Color) -> String {
    c.to_hex()
}

/// A colour in one of Manim's hex forms (`color-channels`).
fn parsed(label: &str, c: &str) -> Result<Color, Diagnostic> {
    Color::parse(c).map_err(|e| bad_color(label, &e))
}

fn bad_color(label: &str, e: &str) -> Diagnostic {
    crate::convert::err_code(
        format!("{label}: {e}"),
        Some("a colour such as \"#58C4DD\""),
        "bad-color",
    )
}

/// A Bézier curve of one or more control points, and a finite parameter `t`.
fn curve_of(label: &str, curve: &[(f64, f64)], t: f64) -> Result<(Vec<P>, f64), Diagnostic> {
    let c = xys(curve);
    if c.is_empty() {
        return Err(bad_curve(label, 0));
    }
    Ok((c, t))
}

fn bad_curve(label: &str, i: usize) -> Diagnostic {
    crate::convert::err_code(
        format!("{label}: curve {i} must have one or more control points of finite numbers"),
        None,
        "bad-curve",
    )
}

pub(crate) fn point(p: P) -> (f64, f64) {
    (p[0], p[1])
}

fn points(ps: Vec<P>) -> Vec<(f64, f64)> {
    ps.into_iter().map(point).collect()
}

fn raw_points(ps: &[(f64, f64)]) -> Vec<P> {
    ps.iter().map(|&(x, y)| [x, y]).collect()
}

fn triple(c: [f64; 3]) -> (f64, f64, f64) {
    (c[0], c[1], c[2])
}

// --- animations ----------------------------------------------------------------------

/// An animation until it is played or put in another one.
/// The stage of its own is for `begin`, `interpolate` and `finish` from JS.
pub(crate) struct AnimationRes(RefCell<Option<Anim>>, RefCell<aula_mobject::Stage>);

impl AnimationRes {
    fn handle(a: Anim) -> AnimationHandle {
        AnimationHandle::new(AnimationRes(
            RefCell::new(Some(a)),
            RefCell::new(aula_mobject::Stage::default()),
        ))
    }

    /// Runs `f` on the animation in place, with the stage of its own.
    fn drive(
        &self,
        label: &str,
        f: impl FnOnce(&mut Anim, &mut aula_mobject::Stage),
    ) -> Result<(), Diagnostic> {
        run(|| {
            let mut a = take(self, label, "this animation")?;
            f(&mut a, &mut self.1.borrow_mut());
            *self.0.borrow_mut() = Some(a);
            Ok(())
        })
    }

    fn edit(&self, label: &str, f: impl FnOnce(Anim) -> Anim) -> Result<(), Diagnostic> {
        let a = take(self, label, "this animation")?;
        *self.0.borrow_mut() = Some(f(a));
        Ok(())
    }
}

fn take(a: &AnimationRes, label: &str, what: &str) -> Result<Anim, Diagnostic> {
    a.0.borrow_mut().take().ok_or_else(|| {
        crate::convert::err_code(
            format!("{label}: {what} was already played or put in another animation"),
            Some("an Animation plays once: make a new one for each play"),
            "animation-consumed",
        )
    })
}

/// The animations of a list, each taken.
pub(crate) fn take_all(
    label: &str,
    anims: &[AnimationHandleBorrow<'_>],
) -> Result<Vec<Anim>, Diagnostic> {
    anims
        .iter()
        .enumerate()
        .map(|(i, a)| take(a.get::<AnimationRes>(), label, &format!("animation {i}")))
        .collect()
}

/// The animations of a group or a succession `label`, when the group is not nested deeper than
/// the limit ([`aula_mobject::limits::animation_depth`]).
fn nested(label: &str, anims: &[AnimationHandleBorrow<'_>]) -> Result<Vec<Anim>, Diagnostic> {
    let anims = take_all(label, anims)?;
    aula_mobject::limits::animation_depth(&anims).map_err(crate::convert::breach)?;
    Ok(anims)
}

/// The animation of `label`, or the error of its `fadeTransformMismatches`.
fn matched(
    label: &str,
    made: Result<aula_mobject::anim::Anim, String>,
) -> Result<AnimationHandle, Diagnostic> {
    made.map(AnimationRes::handle).map_err(|e| {
        let fix = "delete fadeTransformMismatches: the parts with no match then fade";
        crate::convert::err_code(format!("{label}: {e}"), Some(fix), "bad-argument")
    })
}

fn mismatches_of(m: Mismatches) -> aula_mobject::anim::Mismatches {
    match m {
        Mismatches::Fade => aula_mobject::anim::Mismatches::Fade,
        Mismatches::Transform => aula_mobject::anim::Mismatches::Transform,
        Mismatches::FadeTransform => aula_mobject::anim::Mismatches::FadeTransform,
    }
}

fn named(r: RateName) -> aula_mobject::rate::Named {
    use aula_mobject::rate::Named;
    match r {
        RateName::Linear => Named::Linear,
        RateName::Smooth => Named::Smooth,
        RateName::RushInto => Named::RushInto,
        RateName::RushFrom => Named::RushFrom,
        RateName::SlowInto => Named::SlowInto,
        RateName::DoubleSmooth => Named::DoubleSmooth,
        RateName::ThereAndBack => Named::ThereAndBack,
        RateName::ThereAndBackWithPause => Named::ThereAndBackWithPause,
        RateName::EaseInSine => Named::EaseInSine,
        RateName::EaseOutSine => Named::EaseOutSine,
        RateName::EaseInOutSine => Named::EaseInOutSine,
        RateName::EaseInQuad => Named::EaseInQuad,
        RateName::EaseOutQuad => Named::EaseOutQuad,
        RateName::EaseInOutQuad => Named::EaseInOutQuad,
        RateName::EaseInCubic => Named::EaseInCubic,
        RateName::EaseOutCubic => Named::EaseOutCubic,
        RateName::EaseInOutCubic => Named::EaseInOutCubic,
        RateName::EaseInQuart => Named::EaseInQuart,
        RateName::EaseOutQuart => Named::EaseOutQuart,
        RateName::EaseInOutQuart => Named::EaseInOutQuart,
        RateName::EaseInQuint => Named::EaseInQuint,
        RateName::EaseOutQuint => Named::EaseOutQuint,
        RateName::EaseInOutQuint => Named::EaseInOutQuint,
        RateName::EaseInExpo => Named::EaseInExpo,
        RateName::EaseOutExpo => Named::EaseOutExpo,
        RateName::EaseInOutExpo => Named::EaseInOutExpo,
        RateName::EaseInCirc => Named::EaseInCirc,
        RateName::EaseOutCirc => Named::EaseOutCirc,
        RateName::EaseInOutCirc => Named::EaseInOutCirc,
        RateName::EaseInBack => Named::EaseInBack,
        RateName::EaseOutBack => Named::EaseOutBack,
        RateName::EaseInOutBack => Named::EaseInOutBack,
        RateName::EaseInElastic => Named::EaseInElastic,
        RateName::EaseOutElastic => Named::EaseOutElastic,
        RateName::EaseInOutElastic => Named::EaseInOutElastic,
        RateName::EaseInBounce => Named::EaseInBounce,
        RateName::EaseOutBounce => Named::EaseOutBounce,
        RateName::EaseInOutBounce => Named::EaseInOutBounce,
        RateName::Smootherstep => Named::Smootherstep,
        RateName::Smoothererstep => Named::Smoothererstep,
        RateName::RunningStart => Named::RunningStart,
    }
}

/// The engine's rate function of a WIT rate: a built-in one, or JS function `f` through
/// `call-rate`.
fn rate_of(r: Rate) -> aula_mobject::rate::Rate {
    match r {
        Rate::Named(name) => aula_mobject::rate::Rate::Named(named(name)),
        Rate::Custom(f) => {
            let cb = Callback(f);
            let rate: Rc<dyn Fn(f64) -> f64> =
                Rc::new(move |t| bindings::aula::engine::host::call_rate(cb.id(), t).unwrap_or(t));
            aula_mobject::rate::Rate::Custom(rate)
        }
    }
}

/// Puts rate function `r` on `a`. A JS function that fails gives `t`.
fn with_rate(a: Anim, r: Rate) -> Anim {
    a.rate(rate_of(r))
}

impl GuestAnimationHandle for AnimationRes {
    fn used(&self) -> bool {
        self.0.borrow().is_none()
    }
    fn set_rate_func(&self, r: Rate) -> Result<(), Diagnostic> {
        self.edit("rateFunc", |a| with_rate(a, r))
    }
    fn set_lag_ratio(&self, x: f64) -> Result<(), Diagnostic> {
        self.edit("lagRatio", |a| a.lag_ratio(x))
    }
    fn set_shift(&self, v: (f64, f64)) -> Result<(), Diagnostic> {
        let v = xy(v);
        self.edit("shift", |a| a.shift(v))
    }
    fn set_scale(&self, k: f64) -> Result<(), Diagnostic> {
        self.edit("scale", |a| a.scale(k))
    }
    fn set_remover(&self) -> Result<(), Diagnostic> {
        self.edit("remover", Anim::remover)
    }
    fn set_path_func(&self, f: u32) -> Result<(), Diagnostic> {
        let cb = Rc::new(Callback(f));
        self.edit("pathFunc", |a| {
            a.path_func(Rc::new(move |starts: &[P], ends: &[P], t: f64| {
                let s: Vec<(f64, f64)> = starts.iter().map(|p| (p[0], p[1])).collect();
                let e: Vec<(f64, f64)> = ends.iter().map(|p| (p[0], p[1])).collect();
                match bindings::aula::engine::host::call_path(cb.id(), &s, &e, t) {
                    Some(ps) if ps.len() == starts.len() => {
                        ps.into_iter().map(|(x, y)| [x, y]).collect()
                    }
                    _ => starts.to_vec(),
                }
            }))
        })
    }
    fn set_suspend_updating(&self, suspend: bool) -> Result<(), Diagnostic> {
        self.edit("suspendMobjectUpdating", |a| a.suspend_updating(suspend))
    }
    fn set_path_arc(&self, angle: f64) -> Result<(), Diagnostic> {
        self.edit("pathArc", |a| a.path_arc(angle))
    }
    fn set_run_time(&self, x: f64) -> Result<(), Diagnostic> {
        let x = chapter::seconds(
            "runTime",
            "runTime",
            x,
            f64::MIN_POSITIVE,
            "a number of seconds > 0",
        )?;
        self.edit("runTime", |a| a.with_run_time(x))
    }
    fn begin(&self) -> Result<(), Diagnostic> {
        self.drive("begin", |a, stage| a.0.begin(stage))
    }
    fn interpolate(&self, alpha: f64) -> Result<(), Diagnostic> {
        self.drive("interpolate", |a, stage| a.0.interpolate(alpha, stage))
    }
    fn finish(&self) -> Result<(), Diagnostic> {
        self.drive("finish", |a, stage| a.0.finish(stage))
    }
    fn run_time(&self) -> Result<f64, Diagnostic> {
        self.0.borrow().as_ref().map(Anim::length).ok_or_else(|| {
            crate::convert::err_code(
                "runTime: this animation was already played or put in another animation".into(),
                Some("an Animation plays once: make a new one for each play"),
                "animation-consumed",
            )
        })
    }
}

fn grouped(
    handles: Vec<MobjectHandleBorrow<'_>>,
    lengths: &[u32],
) -> Result<Vec<Vec<Mob>>, Diagnostic> {
    let total: usize = lengths.iter().map(|&n| n as usize).sum();
    if total != handles.len() {
        return Err(crate::convert::err_code(
            "the row lengths do not match the number of mobjects".into(),
            None,
            "bad-argument",
        ));
    }
    let mut at = 0;
    let mut rows = Vec::with_capacity(lengths.len());
    for &n in lengths {
        let n = n as usize;
        let row: Vec<Mob> = handles[at..at + n].iter().map(mobject::of).collect();
        rows.push(row);
        at += n;
    }
    Ok(rows)
}

fn wit_line_style(
    l: &str,
    o: bindings::exports::aula::engine::engine::GraphLineStyle,
) -> Result<aula_mobject::graphing::LineStyle, Diagnostic> {
    Ok(aula_mobject::graphing::LineStyle {
        stroke_color: o.stroke_color.as_deref().map(|c| color(l, "strokeColor", c)).transpose()?,
        stroke_width: o.stroke_width,
        stroke_opacity: o.stroke_opacity,
    })
}

fn wit_grid_options(
    o: TableGridOptions,
    h_buff: f64,
    v_buff: f64,
) -> aula_mobject::tables::TableGridOptions {
    aula_mobject::tables::TableGridOptions {
        cell_alignment: o.cell_alignment.map_or(aula_mobject::ORIGIN, |p| [p.0, p.1]),
        row_alignments: o.row_alignments,
        col_alignments: o.col_alignments,
        row_heights: o.row_heights,
        col_widths: o.col_widths,
        h_buff,
        v_buff,
    }
}

impl Guest for Component {
    type MobjectHandle = mobject::MobjectRes;
    type AnimationHandle = AnimationRes;
    type TrackerHandle = mobject::TrackerRes;
    type ChapterHandle = chapter::ChapterRes;
    type FinishedChapter = chapter::FinishedRes;

    // shapes, animations and constants: see mobject.rs; text rules: text.rs
    fn text(content: String, settings: TextSettings) -> Result<MobjectHandle, Diagnostic> {
        mobject::text(content, settings)
    }
    fn set_fonts(
        files: Vec<bindings::exports::aula::engine::engine::LoadedFont>,
        defaults: bindings::exports::aula::engine::engine::FontDefaults,
    ) -> Vec<String> {
        // Each run of a chapter starts here: the message of a panic then always gets to the host.
        hook();
        mobject::set_fonts(files, defaults)
    }
    fn fonts_id() -> u64 {
        aula_mobject::fonts::fonts_id()
    }
    fn set_ink(ink: String) -> Result<(), Diagnostic> {
        aula_mobject::color::set_ink(color("setInk", "ink", &ink)?);
        Ok(())
    }
    fn ink() -> String {
        hex(aula_mobject::color::ink())
    }
    fn read_scene(
        scene: Vec<u8>,
    ) -> Result<Vec<bindings::exports::aula::engine::engine::SceneLayer>, Diagnostic> {
        scene::layers(&scene)
    }
    fn slide_layout(
        paragraphs: Vec<bindings::exports::aula::engine::engine::SlideParagraph>,
        language: bindings::aula::engine::types::NarrationLanguage,
        face: bindings::exports::aula::engine::engine::FaceStyle,
    ) -> Result<bindings::exports::aula::engine::engine::SlideText, Diagnostic> {
        plan::slides::slide_layout(paragraphs, language.into(), face)
    }
    fn title_lines(
        text: String,
        language: bindings::aula::engine::types::NarrationLanguage,
        face: bindings::exports::aula::engine::engine::FaceStyle,
        size: f64,
        width: f64,
    ) -> Result<Vec<String>, Diagnostic> {
        plan::titles::title_lines(&text, language.into(), face, width / size)
    }
    fn shape_text(
        content: String,
        face: bindings::exports::aula::engine::engine::FaceStyle,
    ) -> Result<bindings::exports::aula::engine::engine::ShapedText, Diagnostic> {
        mobject::shape_text(content, face)
    }
    fn image(path: String, bytes: Vec<u8>) -> Result<MobjectHandle, Diagnostic> {
        let picture = aula_media::probe_picture(&bytes).map_err(|problem| {
            convert::err_code(format!("m.Image: {path:?} {problem}"), None, "asset-file")
        })?;
        let (mime, width, height) = (picture.mime, picture.width, picture.height);
        let bytes = picture.bytes.into_owned();
        mobject::image(path, mime.into(), width as u32, height as u32, bytes)
    }
    fn check_file(used: String, path: String, size: Option<u64>) -> Option<Diagnostic> {
        file_use::check_file(&used, &path, size).err()
    }
    fn expand_tabs(code: String, width: f64) -> Result<String, Diagnostic> {
        aula_mobject::code::expand_tabs(&code, count("Code", "tabWidth", width, 0)?)
            .map_err(|e| bad_range("Code", &e))
    }
    fn code(code: HighlightedCode, settings: CodeSettings) -> Result<MobjectHandle, Diagnostic> {
        mobject::code(code, settings)
    }
    fn tex(
        name: String,
        parts: Vec<Vec<Glyph>>,
        c: Option<String>,
    ) -> Result<MobjectHandle, Diagnostic> {
        mobject::tex(name, parts, c)
    }
    fn v_group(children: Vec<MobjectHandleBorrow<'_>>) -> Result<MobjectHandle, Diagnostic> {
        let children: Vec<Mob> = children.iter().map(mobject::of).collect();
        let group = Mob::group([]);
        group.try_set_children(children).map_err(crate::convert::breach)?;
        mobject::wrap(group)
    }
    fn polygon(points: Vec<(f64, f64)>) -> Result<MobjectHandle, Diagnostic> {
        let m = aula_mobject::shapes::polygon(&xys(&points));
        mobject::wrap(m)
    }
    fn polygram(groups: Vec<Vec<(f64, f64)>>) -> Result<MobjectHandle, Diagnostic> {
        let groups: Vec<Vec<P>> = groups.iter().map(|g| xys(g)).collect();
        let m = aula_mobject::shapes::polygram(&groups);
        mobject::wrap(m)
    }
    fn polyline(points: Vec<(f64, f64)>) -> Result<MobjectHandle, Diagnostic> {
        let m = aula_mobject::shapes::polyline(&xys(&points));
        mobject::wrap(m)
    }
    fn path_boolean(
        op: BooleanOp,
        shapes: Vec<Vec<Vec<(f64, f64)>>>,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        use aula_mobject::boolean::{BoolOp, boolean};
        let (label, op) = match op {
            BooleanOp::Union => ("Union", BoolOp::Union),
            BooleanOp::Intersection => ("Intersection", BoolOp::Intersection),
            BooleanOp::Difference => ("Difference", BoolOp::Difference),
            BooleanOp::Exclusion => ("Exclusion", BoolOp::Exclusion),
        };
        let shapes: Vec<Vec<Vec<P>>> =
            shapes.iter().map(|members| members.iter().map(|ps| xys(ps)).collect()).collect();
        let points = boolean(op, &shapes).ok_or_else(|| {
            crate::convert::err_code(
                format!("{label}: Skia's path operations found no result for these shapes"),
                Some("Manim CE raises PathOpsError here too."),
                "path-boolean-empty",
            )
        })?;
        Ok(points.into_iter().map(|p| (p[0], p[1])).collect())
    }
    fn smooth_handles(
        anchors: Vec<(f64, f64)>,
    ) -> Result<(Vec<(f64, f64)>, Vec<(f64, f64)>), Diagnostic> {
        let a = xys(&anchors);
        let (h1, h2) = aula_mobject::graphing::smooth_handles(&a);
        let to = |p: P| (p[0], p[1]);
        Ok((h1.into_iter().map(to).collect(), h2.into_iter().map(to).collect()))
    }
    fn curve_point(curve: Vec<(f64, f64)>, t: f64) -> Result<(f64, f64), Diagnostic> {
        let (c, t) = curve_of("bezier", &curve, t)?;
        Ok(point(aula_mobject::path::curve_point(&c, t)))
    }
    fn curve_split(curve: Vec<(f64, f64)>, t: f64) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let (c, t) = curve_of("splitBezier", &curve, t)?;
        Ok(points(aula_mobject::path::curve_split(&c, t)))
    }
    fn curve_partial(
        curve: Vec<(f64, f64)>,
        t0: f64,
        t1: f64,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let l = "partialBezierPoints";
        let (c, t0) = curve_of(l, &curve, t0)?;
        Ok(points(aula_mobject::path::curve_partial(&c, t0, t1)))
    }
    fn curves_remap(
        curves: Vec<Vec<(f64, f64)>>,
        n: f64,
    ) -> Result<Vec<Vec<(f64, f64)>>, Diagnostic> {
        let l = "bezierRemap";
        let c = curves
            .iter()
            .enumerate()
            .map(|(i, c)| curve_of(l, c, 0.0).map(|(c, _)| c).map_err(|_| bad_curve(l, i)))
            .collect::<Result<Vec<_>, _>>()?;
        let n = count(l, "newNumberOfCurves", n, 0)?;
        Ok(aula_mobject::path::remap(&c, n).into_iter().map(points).collect())
    }
    fn path_length(points_: Vec<(f64, f64)>) -> Result<f64, Diagnostic> {
        Ok(aula_mobject::path::path_length(&xys(&points_)))
    }
    fn binary_search(
        f: u32,
        target: f64,
        lower_bound: f64,
        upper_bound: f64,
        tolerance: f64,
    ) -> Result<Option<f64>, Diagnostic> {
        let cb = Callback(f);
        run(|| {
            Ok(aula_mobject::geometry::binary_search(
                |x| bindings::aula::engine::host::call_number(cb.id(), x).unwrap_or(f64::NAN),
                target,
                lower_bound,
                upper_bound,
                tolerance,
            ))
        })
    }
    fn choose(n: f64, k: f64) -> Result<f64, Diagnostic> {
        Ok(aula_mobject::geometry::choose(n, k))
    }
    fn lerp_point(a: (f64, f64), b: (f64, f64), t: f64) -> (f64, f64) {
        point(aula_mobject::geometry::lerp_point([a.0, a.1], [b.0, b.1], t))
    }
    fn integer_interpolate(start: f64, end: f64, alpha: f64) -> (f64, f64) {
        aula_mobject::geometry::integer_interpolate(start, end, alpha)
    }
    fn inverse_interpolate_number(start: f64, end: f64, value: f64) -> f64 {
        aula_mobject::geometry::inverse_interpolate_number(start, end, value)
    }
    fn inverse_interpolate_point(
        start: (f64, f64),
        end: (f64, f64),
        value: (f64, f64),
    ) -> (f64, f64) {
        point(aula_mobject::geometry::inverse_interpolate_point(
            [start.0, start.1],
            [end.0, end.1],
            [value.0, value.1],
        ))
    }
    fn is_closed(points_: Vec<(f64, f64)>) -> bool {
        aula_mobject::geometry::is_closed(&raw_points(&points_))
    }
    fn proportions_along_bezier_curve_for_point(
        point_: (f64, f64),
        control_points: Vec<(f64, f64)>,
        round_to: f64,
    ) -> Vec<f64> {
        aula_mobject::path::proportions_along_bezier_curve_for_point(
            [point_.0, point_.1],
            &raw_points(&control_points),
            round_to,
        )
    }
    fn path_along_arc(
        starts: Vec<(f64, f64)>,
        ends: Vec<(f64, f64)>,
        alpha: f64,
        arc_angle: f64,
    ) -> Vec<(f64, f64)> {
        points(aula_mobject::path::arc_path(
            &raw_points(&starts),
            &raw_points(&ends),
            alpha,
            arc_angle,
        ))
    }
    fn rotate_vector_about(p: (f64, f64), angle: f64, center: (f64, f64)) -> (f64, f64) {
        point(aula_mobject::geometry::rotate_vector_about([p.0, p.1], angle, [center.0, center.1]))
    }
    fn find_intersection(
        p0s: Vec<(f64, f64)>,
        v0s: Vec<(f64, f64)>,
        p1s: Vec<(f64, f64)>,
        v1s: Vec<(f64, f64)>,
        threshold: f64,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let l = "findIntersection";
        aula_mobject::geometry::find_intersection(
            &xys(&p0s),
            &xys(&v0s),
            &xys(&p1s),
            &xys(&v1s),
            threshold,
        )
        .map(points)
        .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))
    }
    fn winding_number(points_: Vec<(f64, f64)>) -> f64 {
        aula_mobject::geometry::winding_number(&raw_points(&points_))
    }
    fn shoelace(points_: Vec<(f64, f64)>) -> f64 {
        aula_mobject::geometry::shoelace(&raw_points(&points_))
    }
    fn perpendicular_bisector(line: ((f64, f64), (f64, f64))) -> ((f64, f64), (f64, f64)) {
        let (a, b) = aula_mobject::geometry::perpendicular_bisector((
            [line.0.0, line.0.1],
            [line.1.0, line.1.1],
        ));
        (point(a), point(b))
    }
    fn become_partial_points(points_: Vec<(f64, f64)>, a: f64, b: f64) -> Option<Vec<(f64, f64)>> {
        aula_mobject::anim::become_partial_points(&raw_points(&points_), a, b).map(points)
    }
    fn path_along_circles(
        starts: Vec<(f64, f64)>,
        ends: Vec<(f64, f64)>,
        alpha: f64,
        arc: f64,
        center: (f64, f64),
    ) -> Vec<(f64, f64)> {
        points(aula_mobject::anim::path_along_circles(
            &raw_points(&starts),
            &raw_points(&ends),
            alpha,
            arc,
            [center.0, center.1],
        ))
    }
    fn spiral_path(
        starts: Vec<(f64, f64)>,
        ends: Vec<(f64, f64)>,
        alpha: f64,
        angle: Option<f64>,
    ) -> Vec<(f64, f64)> {
        points(aula_mobject::anim::spiral_path(
            &raw_points(&starts),
            &raw_points(&ends),
            alpha,
            angle.unwrap_or(std::f64::consts::FRAC_PI_2),
        ))
    }
    fn apply_matrix_point(
        p: (f64, f64),
        matrix: (f64, f64, f64, f64),
        about: Option<(f64, f64)>,
    ) -> (f64, f64) {
        let about = about.unwrap_or((0.0, 0.0));
        point(aula_mobject::anim::apply_matrix_point(
            [p.0, p.1],
            [matrix.0, matrix.1, matrix.2, matrix.3],
            [about.0, about.1],
        ))
    }
    fn change_speed_total_time(speedinfo: Vec<(f64, f64)>) -> f64 {
        aula_mobject::anim::speed_total_time(&raw_points(&speedinfo))
    }
    fn change_speed_warp(speedinfo: Vec<(f64, f64)>, t: f64) -> f64 {
        aula_mobject::anim::speed_warp(&raw_points(&speedinfo), t)
    }
    fn shape_key(m: MobjectHandleBorrow<'_>) -> String {
        aula_mobject::anim::shape_key(&mobject::of(&m))
    }
    fn svg_path(d: String) -> Result<Vec<Vec<(f64, f64)>>, Diagnostic> {
        let subpaths = aula_mobject::svg::svg_points(&d).map_err(|e| {
            crate::convert::err_code(
                format!("SVG path data: {e}"),
                Some("give the path data of an SVG <path d=\"...\">"),
                "svg-path-bad",
            )
        })?;
        Ok(subpaths.into_iter().map(points).collect())
    }
    fn graph_positions(
        vertices: u32,
        edges: Vec<(u32, u32)>,
        layout: GraphLayout,
        o: LayoutOptions,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        use aula_mobject::graph::{self, Layout, positions};
        let l = "Graph";
        let layout = match layout {
            GraphLayout::Circular => Layout::Circular,
            GraphLayout::KamadaKawai => Layout::KamadaKawai,
            GraphLayout::Partite => Layout::Partite,
            GraphLayout::Random => Layout::Random,
            GraphLayout::Shell => Layout::Shell,
            GraphLayout::Spectral => Layout::Spectral,
            GraphLayout::Spiral => Layout::Spiral,
            GraphLayout::Spring => Layout::Spring,
            GraphLayout::Tree => Layout::Tree,
        };
        let sets = |s: Vec<Vec<u32>>| -> Vec<Vec<usize>> {
            s.into_iter().map(|v| v.into_iter().map(|x| x as usize).collect()).collect()
        };
        let n = vertices as usize;
        let shells = match o.shells {
            Some(s) => sets(s),
            None => vec![(0..n).collect()],
        };
        let options = graph::LayoutOptions {
            scale: o.layout_scale.unwrap_or(2.0),
            shells,
            rotate: o.rotate,
            resolution: o.resolution.unwrap_or(0.35),
            up: o.up,
            vertex_spacing: o.vertex_spacing.map(xy),
            partitions: sets(o.partitions.unwrap_or_default()),
            root: o.root.map(|r| r as usize),
            iterations: count(l, "iterations", o.iterations.unwrap_or(50.0), 0)?,
        };
        let edges: Vec<(usize, usize)> =
            edges.into_iter().map(|(a, b)| (a as usize, b as usize)).collect();
        let out_of_range = |s: &[Vec<usize>]| s.iter().flatten().any(|&v| v >= n);
        if out_of_range(&options.shells) || out_of_range(&options.partitions) {
            return Err(crate::convert::err_code(
                format!("{l}: a vertex of the layout options is not in the graph"),
                None,
                "graph-layout",
            ));
        }
        positions(n, &edges, layout, &options)
            .map(points)
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "graph-layout"))
    }
    fn implicit_function(
        f: u32,
        min_depth: f64,
        max_quads: f64,
        x: (f64, f64),
        y: (f64, f64),
        smooth: bool,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let f = Callback(f);
        let l = "ImplicitFunction";
        let (min_depth, max_quads) = (min_depth, count(l, "maxQuads", max_quads, 1)?);
        let (x, y) = (xy(x), xy(y));
        run(|| {
            let curves = aula_mobject::implicit::implicit_curves(
                min_depth,
                max_quads,
                x.into(),
                y.into(),
                |p| f.value(p),
            );
            Ok(points(aula_mobject::implicit::implicit_function_points(&curves, smooth)))
        })
    }
    fn label_point(
        rings: Vec<Vec<(f64, f64)>>,
        precision: Option<f64>,
    ) -> Result<(f64, f64), Diagnostic> {
        let l = "LabeledPolygram";
        let rings = rings.iter().map(|r| xys(r)).collect::<Vec<_>>();
        let precision = precision.unwrap_or(0.01);
        aula_mobject::geometry::label_point(&rings, precision)
            .map(point)
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))
    }
    fn markup(text: String) -> Result<MarkedText, Diagnostic> {
        let m = aula_mobject::markup::markup(&text).map_err(|e| {
            crate::convert::err_code(
                format!("MarkupText: {}", e.message),
                Some(e.hint),
                "markup-bad",
            )
        })?;
        Ok(MarkedText {
            text: m.text,
            colors: m.colors,
            weights: m.weights,
            slants: m.slants,
            gradients: m.gradients.into_iter().map(|(k, c)| (k, c.to_vec())).collect(),
        })
    }
    fn shuffled(count: u32, state: u32) -> (u32, Vec<u32>) {
        let mut random = aula_mobject::random::Random::new(state);
        let order = random.shuffled(count);
        (random.state(), order)
    }
    fn random(state: u32) -> (u32, f64) {
        aula_mobject::random::next(state)
    }
    fn line_intersection(
        a: ((f64, f64), (f64, f64)),
        b: ((f64, f64), (f64, f64)),
    ) -> Option<(f64, f64)> {
        let p = |q: (f64, f64)| [q.0, q.1];
        aula_mobject::geometry::line_intersection((p(a.0), p(a.1)), (p(b.0), p(b.1))).map(point)
    }
    fn color_channels(c: String, alpha: f64) -> Result<(f64, f64, f64, f64), Diagnostic> {
        let l = "ManimColor";
        let [r, g, b, a] =
            aula_mobject::color::channels(&c, alpha).map_err(|e| bad_color(l, &e))?;
        Ok((r, g, b, a))
    }
    fn color_hex(c: (f64, f64, f64, f64), with_alpha: bool) -> Result<String, Diagnostic> {
        let c = [c.0, c.1, c.2, c.3];
        Ok(aula_mobject::color::hex_of(c, with_alpha))
    }
    fn color_mix(a: Option<String>, b: Option<String>, alpha: f64) -> Result<String, Diagnostic> {
        let l = "interpolateColor";
        let a = match a {
            Some(a) => parsed(l, &a)?,
            None => aula_mobject::color::WHITE,
        };
        let b = match b {
            Some(b) => parsed(l, &b)?,
            None => aula_mobject::color::BLACK,
        };
        Ok(a.lerp(b, alpha).to_hex())
    }
    fn color_gradient(colors: Vec<String>, n: f64) -> Result<Vec<String>, Diagnostic> {
        let l = "colorGradient";
        let c = colors.iter().map(|c| parsed(l, c)).collect::<Result<Vec<_>, _>>()?;
        let n = count(l, "lengthOfOutput", n, 0)?;
        let g = aula_mobject::color::gradient(&c, n).map_err(|e| {
            crate::convert::err_code(format!("{l}: {e}; got 0"), None, "bad-argument")
        })?;
        Ok(g.into_iter().map(Color::to_hex).collect())
    }
    fn rgb_to_hsv(c: (f64, f64, f64)) -> (f64, f64, f64) {
        triple(aula_mobject::color::rgb_to_hsv([c.0, c.1, c.2]))
    }
    fn hsv_to_rgb(c: (f64, f64, f64)) -> (f64, f64, f64) {
        triple(aula_mobject::color::hsv_to_rgb([c.0, c.1, c.2]))
    }
    fn rgb_to_hsl(c: (f64, f64, f64)) -> (f64, f64, f64) {
        triple(aula_mobject::color::rgb_to_hsl([c.0, c.1, c.2]))
    }
    fn hsl_to_rgb(c: (f64, f64, f64)) -> (f64, f64, f64) {
        triple(aula_mobject::color::hsl_to_rgb([c.0, c.1, c.2]))
    }
    fn insert_curves(points: Vec<(f64, f64)>, n: f64) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let ps = xys(&points);
        Ok(aula_mobject::path::insert_n_curves(&ps, count("insertNCurves", "n", n, 0)?)
            .into_iter()
            .map(|p| (p[0], p[1]))
            .collect())
    }
    fn point_squares(points: Vec<(f64, f64)>, side: f64) -> Result<MobjectHandle, Diagnostic> {
        mobject::wrap(aula_mobject::shapes::point_squares(&xys(&points), side))
    }
    fn square_centres(points_: Vec<(f64, f64)>) -> Vec<(f64, f64)> {
        points(aula_mobject::effects::square_centres(&raw_points(&points_)))
    }
    fn count(call: String, param: String, n: f64, least: u32) -> Result<u32, Diagnostic> {
        Ok(count(&call, &param, n, least as usize)?.get() as u32)
    }
    fn product(call: String, factors: Vec<(String, u32)>) -> Result<(), Diagnostic> {
        let factors: Vec<(&str, usize)> =
            factors.iter().map(|(name, n)| (name.as_str(), *n as usize)).collect();
        aula_mobject::limits::product(&factors, aula_mobject::limits::CURVES)
            .map(|_| ())
            .map_err(|e| bad_range(&call, &e))
    }
    fn arange(
        call: String,
        param: String,
        (start, stop, step): (f64, f64, f64),
    ) -> Result<Vec<f64>, Diagnostic> {
        aula_mobject::graphing::arange(start, stop, step)
            .map_err(|e| bad_range(&call, &format!("{param} {e}")))
    }
    fn point_cloud_dot_points(epsilon: f64, radius: f64) -> Result<Vec<(f64, f64)>, Diagnostic> {
        aula_mobject::effects::point_cloud_dot_points(epsilon, radius).map(points).map_err(|e| {
            bad_range("PointCloudDot", &format!("radius (in steps of 1 / density) {e}"))
        })
    }
    fn rectangle(w: Option<f64>, h: Option<f64>) -> Result<MobjectHandle, Diagnostic> {
        let w = w.unwrap_or(4.0);
        let h = h.unwrap_or(2.0);
        mobject::wrap(aula_mobject::shapes::rectangle(w, h))
    }
    fn rounded_rectangle(
        w: Option<f64>,
        h: Option<f64>,
        r: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let w = w.unwrap_or(4.0);
        let h = h.unwrap_or(2.0);
        let r = r.unwrap_or(0.5);
        mobject::wrap(aula_mobject::shapes::rounded_rectangle(w, h, r))
    }
    fn square(side: Option<f64>) -> Result<MobjectHandle, Diagnostic> {
        let side = side.unwrap_or(2.0);
        mobject::wrap(aula_mobject::shapes::square(side))
    }
    fn arc(
        r: Option<f64>,
        start: Option<f64>,
        angle: Option<f64>,
        n: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "Arc";
        let n = match n {
            Some(n) => count(l, "numComponents", n, 2)?,
            None => aula_mobject::shapes::ARC_COMPONENTS,
        };
        mobject::wrap(aula_mobject::shapes::arc(
            r.unwrap_or(1.0),
            start.unwrap_or(0.0),
            angle.unwrap_or(TAU / 4.0),
            n,
        ))
    }
    fn circle(r: Option<f64>) -> Result<MobjectHandle, Diagnostic> {
        let r = r.unwrap_or(1.0);
        mobject::wrap(aula_mobject::shapes::circle(r))
    }
    fn dot(p: (f64, f64), r: Option<f64>, c: String) -> Result<MobjectHandle, Diagnostic> {
        let l = "Dot";
        mobject::wrap(aula_mobject::shapes::dot(
            xy(p),
            r.unwrap_or(aula_mobject::defaults::DEFAULT_DOT_RADIUS),
            color(l, "color", &c)?,
        ))
    }
    fn ellipse(w: Option<f64>, h: Option<f64>) -> Result<MobjectHandle, Diagnostic> {
        let w = w.unwrap_or(2.0);
        let h = h.unwrap_or(1.0);
        mobject::wrap(aula_mobject::shapes::ellipse(w, h))
    }
    fn annular_sector(
        inner: Option<f64>,
        outer: Option<f64>,
        angle: Option<f64>,
        start: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let inner = inner.unwrap_or(1.0);
        let outer = outer.unwrap_or(2.0);
        let angle = angle.unwrap_or(TAU / 4.0);
        let start = start.unwrap_or(0.0);
        mobject::wrap(aula_mobject::shapes::annular_sector(inner, outer, angle, start))
    }
    fn regular_polygon(
        n: f64,
        radius: Option<f64>,
        start_angle: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "RegularPolygon";
        let n = count(l, "n", n, 3)?;
        let start = start_angle;
        let radius = radius.unwrap_or(1.0);
        let m = aula_mobject::shapes::regular_polygon(n, radius, start);
        mobject::wrap(m)
    }
    fn triangle(
        radius: Option<f64>,
        start_angle: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let start = start_angle;
        let radius = radius.unwrap_or(1.0);
        mobject::wrap(aula_mobject::shapes::triangle(radius, start))
    }
    fn star(
        n: f64,
        outer: Option<f64>,
        inner: Option<f64>,
        density: Option<f64>,
        start_angle: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "Star";
        let n = count(l, "n", n, 2)?;
        let outer = outer.unwrap_or(1.0);
        let density = density.unwrap_or(2.0);
        let start_angle = start_angle.unwrap_or(TAU / 4.0);
        let m = aula_mobject::shapes::star(n, outer, inner, density, start_angle)
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        mobject::wrap(m)
    }
    fn line(
        start: (f64, f64),
        end: (f64, f64),
        buff: Option<f64>,
        path_arc: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        mobject::wrap(aula_mobject::shapes::line_with(
            xy(start),
            xy(end),
            buff.unwrap_or(0.0),
            path_arc.unwrap_or(0.0),
        ))
    }
    fn cubic_bezier(
        s: (f64, f64),
        h1: (f64, f64),
        h2: (f64, f64),
        e: (f64, f64),
    ) -> Result<MobjectHandle, Diagnostic> {
        mobject::wrap(aula_mobject::shapes::cubic_bezier(xy(s), xy(h1), xy(h2), xy(e)))
    }
    fn dashed(
        m: MobjectHandleBorrow<'_>,
        n: Option<f64>,
        ratio: Option<f64>,
        offset: Option<f64>,
        equal_lengths: Option<bool>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "DashedVMobject";
        mobject::wrap(aula_mobject::shapes::dashed_pattern(
            &mobject::of(&m),
            count(l, "numDashes", n.unwrap_or(15.0), 0)?,
            ratio.unwrap_or(0.5),
            offset.unwrap_or(0.0),
            equal_lengths.unwrap_or(true),
        ))
    }
    fn arrow(
        s: (f64, f64),
        e: (f64, f64),
        o: bindings::exports::aula::engine::engine::ArrowOptions,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "Arrow";
        mobject::wrap(aula_mobject::shapes::arrow(xy(s), xy(e), mobject::arrow_options(l, o)?))
    }
    fn double_arrow(
        s: (f64, f64),
        e: (f64, f64),
        o: bindings::exports::aula::engine::engine::ArrowOptions,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "DoubleArrow";
        mobject::wrap(aula_mobject::shapes::double_arrow(
            xy(s),
            xy(e),
            mobject::arrow_options(l, o)?,
        ))
    }
    fn background_rectangle(
        mobjects: Vec<MobjectHandleBorrow<'_>>,
        c: Option<String>,
        opacity: Option<f64>,
        buff: Option<(f64, f64)>,
        corner_radius: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let mobjects: Vec<Mob> = mobjects.iter().map(mobject::of).collect();
        mobject::wrap(aula_mobject::shapes::background_rectangle(
            &mobjects,
            color_or("BackgroundRectangle", "color", c, aula_mobject::color::BLACK)?,
            opacity.unwrap_or(0.75),
            buff.map_or([0.0, 0.0], xy),
            corner_radius.unwrap_or(0.0),
        ))
    }
    fn surrounding_rectangle(
        mobjects: Vec<MobjectHandleBorrow<'_>>,
        c: Option<String>,
        buff: Option<(f64, f64)>,
        corner_radius: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let mobjects: Vec<Mob> = mobjects.iter().map(mobject::of).collect();
        mobject::wrap(aula_mobject::shapes::surrounding_rectangle(
            &mobjects,
            color_or("SurroundingRectangle", "color", c, aula_mobject::color::PURE_YELLOW)?,
            buff.map_or([aula_mobject::defaults::SMALL_BUFF; 2], xy),
            corner_radius.unwrap_or(0.0),
        ))
    }
    fn arc_between_points(
        start: (f64, f64),
        end: (f64, f64),
        radius: Option<f64>,
        angle: f64,
        num_components: f64,
    ) -> Result<bindings::exports::aula::engine::engine::ArcShape, Diagnostic> {
        let l = "ArcBetweenPoints";
        let start = xy(start);
        let end = xy(end);
        let (m, turned) = aula_mobject::shapes::arc_between_points(
            start,
            end,
            radius,
            angle,
            count(l, "numComponents", num_components, 2)?,
        )
        .map_err(|e| crate::convert::err_code(e, None, "bad-argument"))?;
        let turned = arc_angle(turned)?;
        Ok(bindings::exports::aula::engine::engine::ArcShape {
            mobject: mobject::wrap(m)?,
            angle: turned,
        })
    }
    fn tangential_arc(
        line1: MobjectHandleBorrow<'_>,
        line2: MobjectHandleBorrow<'_>,
        radius: f64,
        corner: Option<(f64, f64)>,
        num_components: f64,
    ) -> Result<bindings::exports::aula::engine::engine::ArcShape, Diagnostic> {
        let l = "TangentialArc";
        let corner = xy(corner.unwrap_or((1.0, 1.0)));
        let a = mobject::of(&line1);
        let b = mobject::of(&line2);
        if !a.has_points() {
            return Err(no_points("Mobject.getStart", &a));
        }
        if !b.has_points() {
            return Err(no_points("Mobject.getStart", &b));
        }
        let n = count(l, "numComponents", num_components, 2)?;
        let (m, angle) = aula_mobject::shapes::tangential_arc(&a, &b, radius, corner, n)
            .map_err(|e| crate::convert::err_code(e, None, "bad-argument"))?;
        let angle = arc_angle(angle)?;
        Ok(bindings::exports::aula::engine::engine::ArcShape { mobject: mobject::wrap(m)?, angle })
    }
    fn surround(
        m: MobjectHandleBorrow<'_>,
        other: MobjectHandleBorrow<'_>,
        dim: Option<u32>,
        stretch: Option<bool>,
        buffer_factor: Option<f64>,
    ) -> Result<(), Diagnostic> {
        let dim = dim.unwrap_or(0);
        if dim > 1 {
            return Err(crate::convert::err_code(
                format!("Mobject.replace: dimToMatch must be 0 (x) or 1 (y); got the number {dim}"),
                None,
                "mobject-bad-dim",
            ));
        }
        let buffer_factor = buffer_factor.unwrap_or(1.2);
        let m = mobject::of(&m);
        let other = mobject::of(&other);
        aula_mobject::shapes::circle_surround(
            &m,
            &other,
            dim as usize,
            stretch.unwrap_or(false),
            buffer_factor,
        );
        Ok(())
    }
    fn point_at_angle(m: MobjectHandleBorrow<'_>, angle: f64) -> Result<(f64, f64), Diagnostic> {
        let l = "Mobject.pointFromProportion";
        let m = mobject::of(&m);
        if !m.has_points() {
            return Err(no_points(l, &m));
        }
        Ok(point(aula_mobject::geometry::point_at_angle(&m, angle)))
    }
    fn arc_polygon_from_arcs(
        arcs: Vec<MobjectHandleBorrow<'_>>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let arcs: Vec<Mob> = arcs.iter().map(mobject::of).collect();
        let m = aula_mobject::shapes::arc_polygon_from_arcs(&arcs);
        mobject::wrap(m)
    }
    fn angle(
        line1: MobjectHandleBorrow<'_>,
        line2: MobjectHandleBorrow<'_>,
        options: bindings::exports::aula::engine::engine::AngleSettings,
    ) -> Result<bindings::exports::aula::engine::engine::AngleShape, Diagnostic> {
        let a = mobject::of(&line1);
        let b = mobject::of(&line2);
        if !a.has_points() {
            return Err(no_points("Mobject.getStart", &a));
        }
        if !b.has_points() {
            return Err(no_points("Mobject.getStart", &b));
        }
        let quadrant = xy(options.quadrant.unwrap_or((1.0, 1.0)));
        let dot = options.dot.unwrap_or(false);
        let dot_color = if dot {
            options
                .dot_color
                .map(|c| color("Mobject.setColor", "color", &c))
                .transpose()?
                .unwrap_or_else(aula_mobject::color::ink)
        } else {
            aula_mobject::color::ink()
        };
        let style = mobject::style(options.style)?;
        let (m, value) = aula_mobject::shapes::angle(
            &a,
            &b,
            options.radius,
            quadrant,
            options.other_angle.unwrap_or(false),
            dot,
            options.dot_radius,
            options.dot_distance.unwrap_or(0.55),
            dot_color,
            options.elbow.unwrap_or(false),
            &style,
        );
        Ok(bindings::exports::aula::engine::engine::AngleShape {
            mobject: mobject::wrap(m)?,
            value,
        })
    }
    fn round_corners(
        m: MobjectHandleBorrow<'_>,
        radii: Option<Vec<f64>>,
        evenly_distribute_anchors: Option<bool>,
        components_per_rounded_corner: Option<f64>,
    ) -> Result<(), Diagnostic> {
        let m = mobject::of(&m);
        let radii = &radii.unwrap_or_else(|| vec![0.5]);
        let ps = aula_mobject::shapes::round_corners(
            &m,
            radii,
            evenly_distribute_anchors.unwrap_or(false),
            count(
                "Polygram.roundCorners",
                "componentsPerRoundedCorner",
                components_per_rounded_corner.unwrap_or(2.0),
                2,
            )?,
        )
        .map_err(crate::convert::breach)?;
        if m.set_points(&ps).is_none() {
            return Err(crate::convert::err_code(
                format!(
                    "Mobject.setPoints: points must be one point or four points for each curve (a multiple of 4); got {}",
                    aula_diagnostic::count(ps.len())
                ),
                Some(
                    "each curve is [anchor, handle, handle, anchor], as mob.getPoints() gives them",
                ),
                "mobject-bad-points",
            ));
        }
        aula_mobject::limits::curves(&m, m.class_name()).map_err(crate::convert::breach)?;
        Ok(())
    }
    fn regular_groups(
        num_vertices: f64,
        density: Option<f64>,
        radius: Option<f64>,
        start_angle: Option<f64>,
    ) -> Result<Vec<Vec<(f64, f64)>>, Diagnostic> {
        let l = "RegularPolygram";
        let radius = radius.unwrap_or(1.0);
        let start = start_angle;
        let groups = aula_mobject::geometry::regular_groups(
            count(l, "numVertices", num_vertices, 1)?,
            count(l, "density", density.unwrap_or(2.0), 1)?,
            radius,
            start,
        );
        Ok(groups.into_iter().map(points).collect())
    }
    fn add_grid(
        m: MobjectHandleBorrow<'_>,
        width: f64,
        height: f64,
        grid_xstep: Option<f64>,
        grid_ystep: Option<f64>,
        c: Option<String>,
    ) -> Result<(), Diagnostic> {
        let l = "Rectangle";
        let color = c.map(|c| color("Mobject.setColor", "color", &c)).transpose()?;
        aula_mobject::shapes::add_grid(
            &mobject::of(&m),
            width,
            height,
            grid_xstep,
            grid_ystep,
            color,
        )
        .map_err(|e| bad_range(l, &e))
    }
    fn outline(
        mobjects: Vec<MobjectHandleBorrow<'_>>,
        buff: f64,
    ) -> Result<MobjectHandle, Diagnostic> {
        let buff = convert::at_least_0("Outline", "buff", buff)?;
        let mobjects: Vec<Mob> = mobjects.iter().map(mobject::of).collect();
        aula_mobject::outline::outline(&mobjects, buff)
            .ok_or_else(|| convert::no_size("Outline"))
            .and_then(mobject::wrap)
    }
    fn brace(
        m: MobjectHandleBorrow<'_>,
        direction: (f64, f64),
        buff: Option<f64>,
        sharpness: Option<f64>,
    ) -> Result<bindings::exports::aula::engine::engine::BraceShape, Diagnostic> {
        let l = "Brace";
        let direction = xy(direction);
        let buff = buff.unwrap_or(0.2);
        let sharpness = sharpness.unwrap_or(2.0);
        let (m, tip) = aula_mobject::shapes::brace(&mobject::of(&m), direction, buff, sharpness)
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok(bindings::exports::aula::engine::engine::BraceShape {
            mobject: mobject::wrap(m)?,
            tip: tip as u32,
        })
    }
    fn arc_brace(
        arc: Option<MobjectHandleBorrow<'_>>,
        direction: (f64, f64),
        buff: Option<f64>,
        sharpness: Option<f64>,
    ) -> Result<bindings::exports::aula::engine::engine::BraceShape, Diagnostic> {
        let l = "ArcBrace";
        let direction = xy(direction);
        let buff = buff.unwrap_or(0.2);
        let sharpness = sharpness.unwrap_or(2.0);
        let arc_mobject = match &arc {
            Some(b) => {
                let m = mobject::of(b);
                if !m.has_points() {
                    return Err(no_points("Mobject.pointFromProportion", &m));
                }
                Some(m)
            }
            None => None,
        };
        let (m, tip) =
            aula_mobject::shapes::arc_brace(arc_mobject.as_ref(), direction, buff, sharpness)
                .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok(bindings::exports::aula::engine::engine::BraceShape {
            mobject: mobject::wrap(m)?,
            tip: tip as u32,
        })
    }
    fn decimal_number(
        value: f64,
        settings: bindings::exports::aula::engine::engine::NumberSettings,
    ) -> Result<MobjectHandle, Diagnostic> {
        mobject::decimal_number(value, settings)
    }
    fn number_line(
        settings: bindings::exports::aula::engine::engine::NumberLineSettings,
    ) -> Result<MobjectHandle, Diagnostic> {
        mobject::number_line(settings)
    }
    fn number_line_number_to_point(
        start: (f64, f64),
        end: (f64, f64),
        number: f64,
        min: f64,
        max: f64,
    ) -> (f64, f64) {
        point(aula_mobject::graphing::number_to_point(xy(start), xy(end), number, min, max))
    }
    fn number_line_point_to_number(
        start: (f64, f64),
        end: (f64, f64),
        point: (f64, f64),
        min: f64,
        max: f64,
    ) -> f64 {
        aula_mobject::graphing::point_to_number(
            [start.0, start.1],
            [end.0, end.1],
            [point.0, point.1],
            min,
            max,
        )
    }
    fn axis_to_point(start: (f64, f64), end: (f64, f64), point: (f64, f64)) -> (f64, f64) {
        let p = aula_mobject::graphing::axis_to_point(
            [start.0, start.1],
            [end.0, end.1],
            [point.0, point.1],
        );
        (p[0], p[1])
    }
    fn color_scale_graph(
        graph: MobjectHandleBorrow<'_>,
        colors: Vec<String>,
        pivots: Option<Vec<f64>>,
        axis_range: (f64, f64),
        values: Vec<f64>,
        fallback: f64,
    ) -> Result<(), Diagnostic> {
        let l = "colorScale";
        let colors = colors.iter().map(|c| parsed(l, c)).collect::<Result<Vec<_>, _>>()?;
        let g = mobject::of(&graph);
        aula_mobject::graphing::color_scale_graph(
            &g,
            &colors,
            pivots.as_deref(),
            axis_range,
            &values,
            fallback,
        );
        Ok(())
    }
    fn input_to_graph_point(
        x: f64,
        graph: MobjectHandleBorrow<'_>,
        alpha_x: u32,
        point_x: u32,
    ) -> Result<(f64, f64), Diagnostic> {
        let graph = mobject::of(&graph);
        let alpha = Callback(alpha_x);
        let point_cb = Callback(point_x);
        run(|| {
            aula_mobject::graphing::input_to_graph_point(
                &graph,
                x,
                |a| alpha.value([a, 0.0]),
                |p| point_cb.value(p),
            )
            .map(point)
            .ok_or_else(|| {
                crate::convert::err_code(
                    format!(
                        "inputToGraphPoint: x={} is not in the range of the graph",
                        js_number(x)
                    ),
                    None,
                    "bad-argument",
                )
            })
        })
    }
    fn riemann_sample_positions(
        range: (f64, f64),
        dx: Option<f64>,
        sample_type: Option<InputSampleType>,
        width_scale_factor: Option<f64>,
    ) -> Result<RiemannSamples, Diagnostic> {
        let sample = match sample_type.unwrap_or(InputSampleType::Left) {
            InputSampleType::Left => aula_mobject::graphing::RiemannSampleType::Left,
            InputSampleType::Right => aula_mobject::graphing::RiemannSampleType::Right,
            InputSampleType::Center => aula_mobject::graphing::RiemannSampleType::Center,
        };
        let (lefts, samples, rights) = aula_mobject::graphing::riemann_sample_positions(
            range,
            dx.unwrap_or(0.1),
            sample,
            width_scale_factor.unwrap_or(1.001),
        )
        .map_err(|e| bad_range("getRiemannRectangles", &format!("xRange (in steps of dx) {e}")))?;
        Ok(RiemannSamples { lefts, samples, rights })
    }
    fn riemann_rectangles(
        rects: Vec<RiemannRectangle>,
        colors: Option<Vec<String>>,
        stroke_color: Option<String>,
        stroke_width: Option<f64>,
        fill_opacity: Option<f64>,
        blend: Option<bool>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "getRiemannRectangles";
        let colors = colors.unwrap_or_else(|| vec!["#58C4DD".into(), "#83C167".into()]);
        let colors =
            colors.iter().map(|c| parsed("colorGradient", c)).collect::<Result<Vec<_>, _>>()?;
        let stroke_color = color_or(l, "strokeColor", stroke_color, aula_mobject::color::BLACK)?;
        let rects: Vec<aula_mobject::graphing::RiemannRectangle> = rects
            .into_iter()
            .map(|r| aula_mobject::graphing::RiemannRectangle {
                left: [r.left.0, r.left.1],
                right: [r.right.0, r.right.1],
                graph: [r.graph.0, r.graph.1],
                invert: r.invert,
            })
            .collect();
        let m = aula_mobject::graphing::riemann_rectangles(
            &rects,
            &colors,
            stroke_color,
            stroke_width.unwrap_or(1.0),
            fill_opacity.unwrap_or(1.0),
            blend.unwrap_or(false),
        )
        .map_err(|e| {
            crate::convert::err_code(format!("colorGradient: {e}; got 0"), None, "bad-argument")
        })?;
        mobject::wrap(m)
    }
    fn plot_antiderivative(
        x: f64,
        y_intercept: Option<f64>,
        samples: Option<f64>,
        f: u32,
    ) -> Result<Option<f64>, Diagnostic> {
        let y_intercept = y_intercept.unwrap_or(0.0);
        let samples = count("plotAntiderivativeGraph", "samples", samples.unwrap_or(50.0), 2)?;
        let cb = Callback(f);
        run(|| {
            Ok(aula_mobject::graphing::antiderivative(x, y_intercept, samples, |t| {
                cb.value([t, 0.0])
            }))
        })
    }
    fn secant_slope_group(
        p1: (f64, f64),
        p2: (f64, f64),
        dx: f64,
        dx_label: Option<MobjectHandleBorrow<'_>>,
        dy_label: Option<MobjectHandleBorrow<'_>>,
        settings: SecantSettings,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "getSecantSlopeGroup";
        let p1 = xy(p1);
        let p2 = xy(p2);
        let s = aula_mobject::graphing::SecantSettings {
            dx_line_color: color_or(
                l,
                "dxLineColor",
                settings.dx_line_color,
                Color::hex("#FFFF00"),
            )?,
            dy_line_color: color(l, "dyLineColor", &settings.dy_line_color)?,
            include_secant_line: settings.include_secant_line.unwrap_or(true),
            secant_line_color: color_or(
                l,
                "secantLineColor",
                settings.secant_line_color,
                Color::hex("#83C167"),
            )?,
            secant_line_length: settings.secant_line_length.unwrap_or(10.0),
        };
        let dx_mob = dx_label.as_ref().map(mobject::of);
        let dy_mob = dy_label.as_ref().map(mobject::of);
        let group = aula_mobject::graphing::secant_slope_group(
            p1,
            p2,
            dx,
            dx_mob.as_ref(),
            dy_mob.as_ref(),
            &s,
        );
        mobject::wrap(group)
    }
    fn evenly_spaced(start: f64, stop: f64, num_lines: f64) -> Result<Vec<f64>, Diagnostic> {
        let n = count("getVerticalLinesToGraph", "numLines", num_lines, 0)?;
        Ok(aula_mobject::graphing::evenly_spaced(start, stop, n))
    }
    fn parallel_line_shifts(
        x_range: (f64, f64),
        freq: f64,
        ratio: Option<f64>,
        unit: (f64, f64),
    ) -> Result<Vec<((f64, f64), bool)>, Diagnostic> {
        let shifts = aula_mobject::graphing::parallel_line_shifts(
            x_range,
            freq,
            ratio.unwrap_or(1.0),
            [unit.0, unit.1],
        )
        .map_err(|e| bad_range("NumberPlane", &format!("the range of an axis {e}")))?;
        Ok(shifts.into_iter().map(|(p, bright)| ((p[0], p[1]), bright)).collect())
    }
    fn fraction(x: f64, max: u32) -> (f64, f64) {
        aula_mobject::graphing::fraction(x, max)
    }
    fn polar_label_specs(
        a_values: Option<Vec<f64>>,
        azimuth_step: f64,
        clockwise: bool,
        azimuth_offset: f64,
        radius: f64,
        value_scale: f64,
    ) -> Result<Vec<PolarLabel>, Diagnostic> {
        let specs = aula_mobject::graphing::polar_label_specs(
            a_values.as_deref(),
            azimuth_step,
            clockwise,
            azimuth_offset,
            radius,
            value_scale,
        )
        .map_err(|e| bad_range("PolarPlane", &e))?;
        Ok(specs
            .into_iter()
            .map(|s| PolarLabel { turn: s.turn, point: point(s.point), value: s.value })
            .collect())
    }
    fn polar_plane(
        x_axis: MobjectHandleBorrow<'_>,
        y_axis: MobjectHandleBorrow<'_>,
        settings: PolarPlaneSettings,
    ) -> Result<MobjectHandle, Diagnostic> {
        let l = "PolarPlane";
        let o = aula_mobject::graphing::PolarPlaneSettings {
            radius_max: settings.radius_max,
            radius_step: settings.radius_step,
            azimuth_step: settings.azimuth_step,
            azimuth_offset: settings.azimuth_offset,
            faded_line_ratio: settings.faded_line_ratio.unwrap_or(1.0),
            unit_size: settings.unit_size,
            x_axis_end: xy(settings.x_axis_end),
            background_line_style: wit_line_style(l, settings.background_line_style)?,
            faded_line_style: wit_line_style(l, settings.faded_line_style)?,
        };
        let x = mobject::of(&x_axis);
        let y = mobject::of(&y_axis);
        mobject::wrap(
            aula_mobject::graphing::polar_plane(&x, &y, &o).map_err(|e| bad_range(l, &e))?,
        )
    }
    fn bar_chart_layout(
        values: Vec<f64>,
        y_length: Option<f64>,
        y_range: Option<Vec<f64>>,
        x_length: Option<f64>,
    ) -> Result<BarChartLayoutInfo, Diagnostic> {
        let l = "BarChart";
        let layout = aula_mobject::graphing::bar_chart_layout(
            &values,
            y_length,
            y_range.as_deref(),
            x_length,
        )
        .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok(BarChartLayoutInfo {
            x_range: triple(layout.x_range),
            y_range: triple(layout.y_range),
            x_length: layout.x_length,
            y_length: layout.y_length,
        })
    }
    fn table(
        mob_table: Vec<MobjectHandleBorrow<'_>>,
        row_lengths: Vec<u32>,
        original_row_lengths: Vec<u32>,
        without_labels: Vec<MobjectHandleBorrow<'_>>,
        h_buff: Option<f64>,
        v_buff: Option<f64>,
        grid: TableGridOptions,
        include_outer_lines: Option<bool>,
        include_inner_lines: Option<bool>,
        line_style: ShapeStyle,
    ) -> Result<
        (MobjectHandle, MobjectHandle, MobjectHandle, MobjectHandle, MobjectHandle, f64, f64),
        Diagnostic,
    > {
        let l = "Table";
        let h_buff = h_buff.unwrap_or(1.3);
        let v_buff = v_buff.unwrap_or(0.8);
        let rows = grouped(mob_table, &row_lengths)?;
        let without: Vec<Mob> = without_labels.iter().map(mobject::of).collect();
        let grid = wit_grid_options(grid, h_buff, v_buff);
        let line_style = mobject::style(line_style)?;
        let result = aula_mobject::tables::table(
            &rows,
            &original_row_lengths,
            &without,
            h_buff,
            v_buff,
            &grid,
            include_outer_lines.unwrap_or(false),
            include_inner_lines.unwrap_or(true),
            &line_style,
        )
        .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok((
            mobject::wrap(result.root)?,
            mobject::wrap(result.elements)?,
            mobject::wrap(result.elements_without_labels)?,
            mobject::wrap(result.horizontal_lines)?,
            mobject::wrap(result.vertical_lines)?,
            h_buff,
            v_buff,
        ))
    }
    fn table_cell(
        cells: Vec<MobjectHandleBorrow<'_>>,
        row_lengths: Vec<u32>,
        pos: (f64, f64),
        h_buff: f64,
        v_buff: f64,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let l = "getCell";
        let rows = grouped(cells, &row_lengths)?;
        let ps = aula_mobject::tables::table_cell_points(&rows, pos, h_buff, v_buff)
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok(points(ps))
    }
    fn matrix_arrange(
        entries: Vec<MobjectHandleBorrow<'_>>,
        row_lengths: Vec<u32>,
        h_buff: Option<f64>,
        v_buff: Option<f64>,
        alignment: Option<(f64, f64)>,
    ) -> Result<(MobjectHandle, f64, u32), Diagnostic> {
        let rows = grouped(entries, &row_lengths)?;
        let (elements, height, n) = aula_mobject::tables::matrix_arrange(
            &rows,
            h_buff.unwrap_or(1.3),
            v_buff.unwrap_or(0.8),
            xy(alignment.unwrap_or((1.0, -1.0))),
        );
        Ok((mobject::wrap(elements)?, height, n))
    }
    fn matrix_brackets(
        elements: MobjectHandleBorrow<'_>,
        left: MobjectHandleBorrow<'_>,
        right: MobjectHandleBorrow<'_>,
        brackets: MobjectHandleBorrow<'_>,
        height: f64,
        stretch: Option<bool>,
        bracket_v_buff: Option<f64>,
        bracket_h_buff: Option<f64>,
    ) -> Result<MobjectHandle, Diagnostic> {
        let root = aula_mobject::tables::matrix_brackets(
            &mobject::of(&elements),
            &mobject::of(&left),
            &mobject::of(&right),
            &mobject::of(&brackets),
            height,
            stretch.unwrap_or(true),
            bracket_v_buff.unwrap_or(aula_mobject::defaults::MED_SMALL_BUFF),
            bracket_h_buff.unwrap_or(aula_mobject::defaults::MED_SMALL_BUFF),
        );
        mobject::wrap(root)
    }
    fn always_redraw(make: u32) -> Result<MobjectHandle, Diagnostic> {
        run(|| mobject::wrap(mobject::always_redraw(make)))
    }
    fn redrawn(m: MobjectHandleBorrow<'_>) {
        REDRAWN.with(|r| *r.borrow_mut() = Some(mobject::of(&m)));
    }

    // animations
    fn animate_to(m: MobjectHandleBorrow<'_>, target: MobjectHandleBorrow<'_>) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::animate_to(&mobject::of(&m), mobject::of(&target)))
    }
    fn transform(m: MobjectHandleBorrow<'_>, t: MobjectHandleBorrow<'_>) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::transform(&mobject::of(&m), &mobject::of(&t)))
    }
    fn transform_from_copy(
        s: MobjectHandleBorrow<'_>,
        t: MobjectHandleBorrow<'_>,
    ) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::transform_from_copy(
            &mobject::of(&s),
            &mobject::of(&t),
        ))
    }
    fn move_to_target(m: MobjectHandleBorrow<'_>) -> Result<AnimationHandle, Diagnostic> {
        aula_mobject::anim::move_to_target(&mobject::of(&m)).map(AnimationRes::handle).ok_or_else(
            || {
                crate::convert::err_code(
                    "MoveToTarget: the Mobject has no target".into(),
                    Some("call mob.generateTarget() first, then change mob.target"),
                    "move-to-target-no-target",
                )
            },
        )
    }
    fn restore(m: MobjectHandleBorrow<'_>) -> Result<AnimationHandle, Diagnostic> {
        aula_mobject::anim::restore(&mobject::of(&m))
            .map(AnimationRes::handle)
            .ok_or_else(|| mobject::no_saved_state("Restore"))
    }
    fn change_camera_effect(
        effect: CameraEffect,
        change: CameraEffectChange<'_>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let effect = convert::camera_effect(effect);
        let change = convert::camera_effect_change(effect, &change)?;
        Ok(AnimationRes::handle(aula_mobject::camera_effect::change(effect, change)))
    }
    fn auto_camera_effect(
        effect: CameraEffect,
        mobs: Vec<MobjectHandleBorrow<'_>>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let name = match effect {
            CameraEffect::Light => "s.camera.autoLight",
            CameraEffect::Focus => "s.camera.autoFocus",
        };
        let objects: Vec<_> = mobs.iter().map(mobject::of).collect();
        aula_mobject::camera_effect::auto(convert::camera_effect(effect), &objects)
            .map(AnimationRes::handle)
            .ok_or_else(|| convert::no_size(name))
    }
    fn restore_camera_effect(effect: CameraEffect) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::camera_effect::restore(convert::camera_effect(effect)))
    }
    fn auto_zoom(
        frame: MobjectHandleBorrow<'_>,
        mobs: Vec<MobjectHandleBorrow<'_>>,
        margin: f64,
        only_in_frame: bool,
    ) -> Result<((f64, f64), f64), Diagnostic> {
        let objects: Vec<_> = mobs.iter().map(mobject::of).collect();
        let frame = mobject::of(&frame);
        aula_mobject::camera_frame::auto_zoom(&frame, &objects, margin, only_in_frame)
            .map(|([x, y], width)| ((x, y), width))
            .ok_or_else(|| {
                crate::convert::err_code(
                    "autoZoom: no object has a size in the picture".into(),
                    Some("give the objects that the camera must show, and a margin of 0 or more"),
                    "bad-argument",
                )
            })
    }
    fn replacement_transform(
        m: MobjectHandleBorrow<'_>,
        t: MobjectHandleBorrow<'_>,
    ) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::replacement_transform(
            &mobject::of(&m),
            &mobject::of(&t),
        ))
    }
    fn transform_matching(
        source: MobjectHandleBorrow<'_>,
        target: MobjectHandleBorrow<'_>,
        source_keys: Vec<String>,
        target_keys: Vec<String>,
        key_map: Option<Vec<(String, String)>>,
        mismatches: Mismatches,
    ) -> Result<AnimationHandle, Diagnostic> {
        let (s, t) = (mobject::of(&source), mobject::of(&target));
        let key_map = key_map.unwrap_or_default();
        for (param, m, keys) in [("source", &s, &source_keys), ("target", &t, &target_keys)] {
            let n = m.children().len();
            if keys.len() != n {
                return Err(wrong(
                    "TransformMatchingTex",
                    &format!("the keys of {param}"),
                    &format!("one for each of its {}", aula_diagnostic::plural(n, "part", "parts")),
                    aula_diagnostic::plural(keys.len(), "key", "keys"),
                ));
            }
        }
        let mismatches = mismatches_of(mismatches);
        matched(
            "TransformMatchingTex",
            aula_mobject::anim::transform_matching(
                &s,
                &t,
                &source_keys,
                &target_keys,
                &key_map,
                mismatches,
            ),
        )
    }
    fn fade_in(m: MobjectHandleBorrow<'_>) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::fade_in(&mobject::of(&m)))
    }
    fn fade_out(m: MobjectHandleBorrow<'_>) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::fade_out(&mobject::of(&m)))
    }
    fn fade_out_to(
        m: MobjectHandleBorrow<'_>,
        p: (f64, f64),
    ) -> Result<AnimationHandle, Diagnostic> {
        let p = xy(p);
        Ok(AnimationRes::handle(aula_mobject::motion::fade_out_to(&mobject::of(&m), p)))
    }
    fn fade_transform(
        a: MobjectHandleBorrow<'_>,
        b: MobjectHandleBorrow<'_>,
        stretch: Option<bool>,
        dim: Option<u32>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let (stretch, dim) = (stretch.unwrap_or(true), dim.unwrap_or(1));
        if dim > 1 {
            return Err(wrong(
                "FadeTransform",
                "dimToMatch",
                "0 (x) or 1 (y)",
                format!("the number {dim}"),
            ));
        }
        Ok(AnimationRes::handle(aula_mobject::motion::fade_transform(
            &mobject::of(&a),
            &mobject::of(&b),
            stretch,
            dim as usize,
        )))
    }
    fn fade_transform_pieces(
        a: MobjectHandleBorrow<'_>,
        b: MobjectHandleBorrow<'_>,
        stretch: Option<bool>,
        dim: Option<u32>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let (stretch, dim) = (stretch.unwrap_or(true), dim.unwrap_or(1));
        if dim > 1 {
            return Err(wrong(
                "FadeTransformPieces",
                "dimToMatch",
                "0 (x) or 1 (y)",
                format!("the number {dim}"),
            ));
        }
        Ok(AnimationRes::handle(aula_mobject::motion::fade_transform_pieces(
            &mobject::of(&a),
            &mobject::of(&b),
            stretch,
            dim as usize,
        )))
    }
    fn create(m: MobjectHandleBorrow<'_>) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::create(&mobject::of(&m)))
    }
    fn uncreate(m: MobjectHandleBorrow<'_>) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::uncreate(&mobject::of(&m)))
    }
    fn write(m: MobjectHandleBorrow<'_>, reverse: Option<bool>) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::effects::write(
            &mobject::of(&m),
            reverse.unwrap_or(false),
        ))
    }
    fn unwrite(m: MobjectHandleBorrow<'_>, reverse: Option<bool>) -> AnimationHandle {
        AnimationRes::handle(aula_mobject::effects::unwrite(
            &mobject::of(&m),
            reverse.unwrap_or(true),
        ))
    }
    fn transform_matching_shapes(
        source: MobjectHandleBorrow<'_>,
        target: MobjectHandleBorrow<'_>,
        key_map: Option<Vec<(String, String)>>,
        mismatches: Mismatches,
    ) -> Result<AnimationHandle, Diagnostic> {
        matched(
            "TransformMatchingShapes",
            aula_mobject::anim::transform_matching_shapes(
                &mobject::of(&source),
                &mobject::of(&target),
                &key_map.unwrap_or_default(),
                mismatches_of(mismatches),
            ),
        )
    }
    fn rate_at(name: RateName, t: f64, argument: Option<f64>) -> Result<f64, Diagnostic> {
        named(name)
            .at(t, argument)
            .map_err(|e| crate::convert::err_code(format!("rateFunc: {e}"), None, "bad-argument"))
    }
    fn sub_alpha(
        alpha: f64,
        index: f64,
        count: f64,
        lag_ratio: f64,
        reverse_rate_function: bool,
    ) -> f64 {
        let t = aula_mobject::anim::sub_alpha_clock(alpha, index, count, lag_ratio);
        if reverse_rate_function { 1.0 - t } else { t }
    }
    fn draw_border_then_fill(
        m: MobjectHandleBorrow<'_>,
        stroke_width: Option<f64>,
        stroke_color: Option<String>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let l = "DrawBorderThenFill";
        let w = stroke_width;
        let c = stroke_color.map(|c| color(l, "strokeColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::effects::draw_border_then_fill(
            &mobject::of(&m),
            w,
            c,
        )))
    }
    fn grow_from_point(
        m: MobjectHandleBorrow<'_>,
        p: (f64, f64),
        point_color: Option<String>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let p = xy(p);
        let c = point_color.map(|c| color("GrowFromPoint", "pointColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::anim::grow_from_point(&mobject::of(&m), p, c)))
    }
    fn grow_from_edge(
        m: MobjectHandleBorrow<'_>,
        e: (f64, f64),
        point_color: Option<String>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let e = xy(e);
        let c = point_color.map(|c| color("GrowFromEdge", "pointColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::anim::grow_from_edge(&mobject::of(&m), e, c)))
    }
    fn grow_from_center(
        m: MobjectHandleBorrow<'_>,
        point_color: Option<String>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let c = point_color.map(|c| color("GrowFromCenter", "pointColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::anim::grow_from_center(&mobject::of(&m), c)))
    }
    fn grow_arrow(
        a: MobjectHandleBorrow<'_>,
        point_color: Option<String>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let c = point_color.map(|c| color("GrowArrow", "pointColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::anim::grow_arrow(&mobject::of(&a), c)))
    }
    fn indicate(
        m: MobjectHandleBorrow<'_>,
        scale_factor: Option<f64>,
        c: Option<String>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let l = "Indicate";
        let k = scale_factor.unwrap_or(1.2);
        let c = match c {
            Some(c) => color(l, "color", &c)?,
            None => aula_mobject::color::PURE_YELLOW,
        };
        Ok(AnimationRes::handle(aula_mobject::anim::indicate(&mobject::of(&m), k, c)))
    }
    fn circumscribe(
        m: MobjectHandleBorrow<'_>,
        o: CircumscribeSettings,
    ) -> Result<AnimationHandle, Diagnostic> {
        use aula_mobject::effects::CircumscribeOpts;
        let l = "Circumscribe";
        let o = CircumscribeOpts {
            shape: match o.shape {
                CircumscribeFrame::Rectangle => aula_mobject::effects::CircumscribeFrame::Rectangle,
                CircumscribeFrame::Circle => aula_mobject::effects::CircumscribeFrame::Circle,
            },
            fade_in: o.fade_in.unwrap_or(false),
            fade_out: o.fade_out.unwrap_or(false),
            time_width: o.time_width.unwrap_or(0.3),
            buff: o.buff.unwrap_or(aula_mobject::defaults::SMALL_BUFF),
            color: match o.color {
                Some(c) => color(l, "color", &c)?,
                None => aula_mobject::color::PURE_YELLOW,
            },
            stroke_width: o.stroke_width.unwrap_or(aula_mobject::defaults::DEFAULT_STROKE_WIDTH),
        };
        Ok(AnimationRes::handle(aula_mobject::effects::circumscribe(&mobject::of(&m), o)))
    }
    fn flash(p: (f64, f64), o: FlashSettings) -> Result<AnimationHandle, Diagnostic> {
        let l = "Flash";
        let c = match o.color {
            Some(c) => color(l, "color", &c)?,
            None => aula_mobject::color::PURE_YELLOW,
        };
        Ok(AnimationRes::handle(aula_mobject::effects::flash(
            xy(p),
            o.line_length.unwrap_or(0.2),
            count(l, "numLines", o.num_lines.unwrap_or(12.0), 0)?,
            o.flash_radius.unwrap_or(0.1),
            o.line_stroke_width.unwrap_or(3.0),
            c,
            o.time_width.unwrap_or(1.0),
        )))
    }
    fn rotate(
        m: MobjectHandleBorrow<'_>,
        angle: f64,
        about: (f64, f64),
    ) -> Result<AnimationHandle, Diagnostic> {
        let (angle, about) = (angle, xy(about));
        Ok(AnimationRes::handle(aula_mobject::motion::rotate(&mobject::of(&m), angle, about)))
    }
    fn rotating(
        m: MobjectHandleBorrow<'_>,
        angle: f64,
        about: Option<(f64, f64)>,
        edge: (f64, f64),
    ) -> Result<AnimationHandle, Diagnostic> {
        use aula_mobject::motion::{Pivot, rotating};
        let pivot = match about {
            Some(p) => Pivot::Point(xy(p)),
            None => Pivot::Edge(xy(edge)),
        };
        Ok(AnimationRes::handle(rotating(&mobject::of(&m), angle, pivot)))
    }
    fn move_along_path(
        m: MobjectHandleBorrow<'_>,
        path: MobjectHandleBorrow<'_>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let route = mobject::of(&path);
        mobject::points_of_its_own(&route, "MoveAlongPath")?;
        Ok(AnimationRes::handle(aula_mobject::motion::move_along_path(&mobject::of(&m), &route)))
    }
    fn looped(a: AnimationHandleBorrow<'_>, start_at: f64) -> Result<MobjectHandle, Diagnostic> {
        mobject::loop_checks(start_at)?;
        let anim = take(a.get::<AnimationRes>(), "Loop", "this animation")?;
        let made = mobject::looped(anim, start_at)?;
        mobject::wrap(made)
    }
    fn driven(
        m: Option<MobjectHandleBorrow<'_>>,
        begin: u32,
        step: u32,
        finish: u32,
        run_time: f64,
    ) -> Result<AnimationHandle, Diagnostic> {
        let run_time =
            chapter::seconds("Animation", "runTime", run_time, 0.0, "a number of seconds >= 0")?;
        fn call(cb: &Callback, alpha: f64) {
            mobject::in_function(|| bindings::aula::engine::host::call_alpha(cb.id(), alpha));
        }
        let (b, s, f) = (Callback(begin), Callback(step), Callback(finish));
        Ok(AnimationRes::handle(aula_mobject::anim::driven(
            m.as_ref().map(mobject::of).as_ref(),
            move || call(&b, 0.0),
            move |alpha| call(&s, alpha),
            move || call(&f, 1.0),
            run_time,
        )))
    }
    fn animation_group(
        anims: Vec<AnimationHandleBorrow<'_>>,
    ) -> Result<AnimationHandle, Diagnostic> {
        Ok(AnimationRes::handle(aula_mobject::anim::group(nested("AnimationGroup", &anims)?)))
    }
    fn lagged_start(
        anims: Vec<AnimationHandleBorrow<'_>>,
        lag: Option<f64>,
    ) -> Result<AnimationHandle, Diagnostic> {
        let lag = lag.unwrap_or(0.05);
        Ok(AnimationRes::handle(aula_mobject::anim::lagged_start(
            nested("LaggedStart", &anims)?,
            lag,
        )))
    }
    fn succession(anims: Vec<AnimationHandleBorrow<'_>>) -> Result<AnimationHandle, Diagnostic> {
        Ok(AnimationRes::handle(aula_mobject::anim::succession(nested("Succession", &anims)?)))
    }
    fn wait() -> AnimationHandle {
        AnimationRes::handle(aula_mobject::anim::wait())
    }
    fn spiral_in(
        shapes: MobjectHandleBorrow<'_>,
        scale_factor: Option<f64>,
        fade_in_fraction: Option<f64>,
    ) -> Result<AnimationHandle, Diagnostic> {
        Ok(AnimationRes::handle(aula_mobject::anim::spiral_in(
            &mobject::of(&shapes),
            scale_factor.unwrap_or(8.0),
            fade_in_fraction.unwrap_or(0.3),
        )))
    }
    fn apply_wave(
        m: MobjectHandleBorrow<'_>,
        direction: Option<(f64, f64)>,
        amplitude: Option<f64>,
        wave_func: Option<Rate>,
        time_width: Option<f64>,
        ripples: Option<f64>,
    ) -> AnimationHandle {
        let direction = direction.unwrap_or((0.0, 1.0));
        let wave_func = match wave_func {
            Some(wave_func) => rate_of(wave_func),
            None => aula_mobject::rate::Rate::Named(aula_mobject::rate::Named::Smooth),
        };
        AnimationRes::handle(aula_mobject::anim::apply_wave(
            &mobject::of(&m),
            [direction.0, direction.1],
            amplitude.unwrap_or(0.2),
            wave_func,
            time_width.unwrap_or(1.0),
            ripples.unwrap_or(1.0),
        ))
    }
    fn homotopy_point(p: (f64, f64), about: (f64, f64), f: u32) -> Result<(f64, f64), Diagnostic> {
        let cb = Callback(f);
        run(|| {
            Ok(point(aula_mobject::motion::homotopy_point(
                [p.0, p.1],
                [about.0, about.1],
                |relative| cb.point(relative).unwrap_or(relative),
            )))
        })
    }
    fn phase_flow_dt(virtual_time: f64, t: f64, last: f64) -> f64 {
        aula_mobject::motion::phase_flow_dt(virtual_time, t, last)
    }
    fn phase_flow_point(p: (f64, f64), v: (f64, f64), dt: f64) -> (f64, f64) {
        point(aula_mobject::motion::phase_flow_point([p.0, p.1], [v.0, v.1], dt))
    }
    fn banner_expand(
        banner: MobjectHandleBorrow<'_>,
        m: MobjectHandleBorrow<'_>,
        anim: MobjectHandleBorrow<'_>,
        shapes: MobjectHandleBorrow<'_>,
        square: MobjectHandleBorrow<'_>,
        scale_factor: f64,
        run_time: f64,
        direction: ExpandDirection,
    ) -> Result<AnimationHandle, Diagnostic> {
        use aula_mobject::effects;
        let run_time =
            chapter::seconds("Animation", "runTime", run_time, 0.0, "a number of seconds >= 0")?;
        let direction = match direction {
            ExpandDirection::Left => effects::ExpandDirection::Left,
            ExpandDirection::Right => effects::ExpandDirection::Right,
            ExpandDirection::Center => effects::ExpandDirection::Center,
        };
        Ok(AnimationRes::handle(aula_mobject::effects::banner_expand(
            &mobject::of(&banner),
            &mobject::of(&m),
            &mobject::of(&anim),
            &mobject::of(&shapes),
            &mobject::of(&square),
            scale_factor,
            run_time,
            direction,
        )))
    }
    fn banner_spiral_in(
        shapes: MobjectHandleBorrow<'_>,
        run_time: f64,
    ) -> Result<AnimationHandle, Diagnostic> {
        let run_time =
            chapter::seconds("Animation", "runTime", run_time, 0.0, "a number of seconds >= 0")?;
        Ok(AnimationRes::handle(aula_mobject::effects::banner_spiral_in(
            &mobject::of(&shapes),
            run_time,
        )))
    }
    fn traced_path_update(points_: Vec<(f64, f64)>, p: (f64, f64)) -> Vec<(f64, f64)> {
        aula_mobject::effects::traced_path_update(&raw_points(&points_), [p.0, p.1])
            .into_iter()
            .map(point)
            .collect()
    }
    fn field_ranges(
        x: Option<(f64, f64, Option<f64>)>,
        y: Option<(f64, f64, Option<f64>)>,
    ) -> Result<(Vec<f64>, Vec<f64>), Diagnostic> {
        aula_mobject::motion::field_ranges(x, y).map_err(|e| bad_range("ArrowVectorField", &e))
    }
    fn vector_field_color(
        value: f64,
        min: f64,
        max: f64,
        colors: Vec<String>,
    ) -> Result<String, Diagnostic> {
        Ok(hex(aula_mobject::motion::vector_field_color(value, min, max, &field_colors(&colors)?)))
    }
    fn vectorized_rgba_gradient(
        values: Vec<f64>,
        start: f64,
        end: f64,
        colors: Vec<String>,
        opacity: Option<f64>,
    ) -> Result<Vec<(f64, f64, f64, f64)>, Diagnostic> {
        let rgba = aula_mobject::motion::vectorized_rgba_gradient(
            &values,
            start,
            end,
            &field_colors(&colors)?,
            opacity.unwrap_or(1.0),
        );
        Ok(rgba.into_iter().map(|[r, g, b, a]| (r, g, b, a)).collect())
    }
    fn stream_lines(
        field_func: u32,
        x_range: Option<(f64, f64, Option<f64>)>,
        y_range: Option<(f64, f64, Option<f64>)>,
        noise_factor: Option<f64>,
        n_repeats: Option<f64>,
        dt: Option<f64>,
        virtual_time: Option<f64>,
        max_anchors_per_line: Option<f64>,
        padding: Option<f64>,
    ) -> Result<(Vec<StreamLine>, f64), Diagnostic> {
        let l = "StreamLines";
        let dt = chapter::seconds(l, "dt", dt.unwrap_or(0.05), f64::MIN_POSITIVE, "a number > 0")?;
        let virtual_time = virtual_time.unwrap_or(3.0);
        let padding = padding.unwrap_or(3.0);
        let n_repeats = count(l, "nRepeats", n_repeats.unwrap_or(1.0), 0)?;
        let max_anchors_per_line =
            count(l, "maxAnchorsPerLine", max_anchors_per_line.unwrap_or(100.0), 1)?;
        let cb = Callback(field_func);
        run(|| {
            let lines = aula_mobject::motion::stream_lines(
                |p| cb.field(p),
                x_range,
                y_range,
                noise_factor,
                n_repeats,
                dt,
                virtual_time,
                max_anchors_per_line,
                padding,
            )
            .map_err(|e| bad_range(l, &e))?;
            let records: Vec<StreamLine> = lines
                .into_iter()
                .map(|l| StreamLine {
                    anchors: l.anchors.into_iter().map(point).collect(),
                    middle: point(l.middle),
                })
                .collect();
            Ok((records, virtual_time))
        })
    }

    // text rules
    fn estimate_narration(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        texts: Vec<bindings::aula::engine::types::ChapterText>,
        speak_title: bool,
        speak_headings: bool,
        paragraph_pause: f64,
        sentence_pause: f64,
    ) -> Vec<bindings::exports::aula::engine::engine::Narration> {
        let options = aula_script::narration::ScriptOptions {
            speak_title,
            speak_headings,
            paragraph_pause,
            sentence_pause,
        };
        text::estimate_narration(texts, options, language.into())
    }
    fn thrown_diagnostic(
        chain: Vec<bindings::exports::aula::engine::engine::Thrown>,
        chapter_file: String,
    ) -> Diagnostic {
        thrown::thrown_diagnostic(&chain, &chapter_file)
    }
    fn stack_frames(stack: String) -> Vec<bindings::aula::engine::types::CallFrame> {
        thrown::stack_frames(&stack)
    }
    fn ends_sentence(text: String) -> bool {
        aula_text_to_words::ends_sentence(&text)
    }
    fn matches_glob(pattern: String, path: String) -> bool {
        glob_match::glob_match(&pattern, &path)
    }
    fn count_text(number: u32) -> String {
        aula_diagnostic::count(number)
    }
    fn duration_text(seconds: f64, digits: u32) -> String {
        aula_diagnostic::duration_text(seconds, digits as usize)
    }
    fn memory_text(bytes: f64) -> String {
        aula_diagnostic::memory(bytes as u64, aula_diagnostic::Memory::Has)
    }
}

/// The Mobject that `call-redraw` handed back (an empty group when it threw).
fn redrawn() -> Mob {
    REDRAWN.with(|r| r.borrow_mut().take()).unwrap_or_else(|| Mob::group([]))
}
