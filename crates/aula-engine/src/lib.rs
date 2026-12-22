//! The aula engine as one WebAssembly component. It puts the Rust crates of aula behind one
//! interface, which the CLI and the browser both load.
//!
//! It is a separate crate because it is the boundary between Rust and TypeScript. The TypeScript
//! layer gives the engine Manim's names, defaults and options. Here every argument is required and
//! checked, and every rule that a chapter breaks is an error with its diagnostic. The crates below
//! know nothing of WebAssembly or of JavaScript.

mod caption;
mod chapter;
mod check;
mod command;
mod convert;
mod cues;
mod files;
mod install;
mod lexicon;
mod mobject;
mod music;
mod parts;
mod paths;
mod plan;
mod scene;
mod sentences;
mod site;
mod speech;
mod text;
mod tts;
mod update;

pub use mobject::constants;

use std::cell::{Cell, RefCell};
use std::f64::consts::TAU;
use std::rc::Rc;

use aula_mobject::{Anim, Color, Mob, P};

/// The bindings that wit-bindgen generates from `wit/engine.wit`.
#[allow(unsafe_code, missing_docs, dead_code, clippy::all)]
mod bindings {
    wit_bindgen::generate!({
        world: "aula:engine/aula",
        path: ["../aula-voice-g2p/espeak/wit", "wit"],
        with: { "aula:espeak/espeak": generate },
    });
    use super::Component;
    export!(Component with_types_in self);
}

use bindings::aula::engine::types::Diagnostic;
use bindings::exports::aula::engine::engine::{
    AnimationBorrow, BarChartLayoutInfo, BooleanOp, CircumscribeFrame, CircumscribeSettings,
    CodeSettings, CommandPlan, ExpandDirection, FieldRange, FlashSettings, Glyph, GraphLayout,
    Guest, GuestAnimation, HostName, InputSampleType, LayoutOptions, MarkedText, Mismatches,
    PackageParts, PolarLabel, PolarPlaneSettings, Rate, RateName, RiemannRectangle, RiemannSamples,
    SecantSettings, ShapeStyleOptions, StreamLine as StreamLineRecord, TableGridOptions,
    TextSettings, TracedPathState,
};

/// The component.
pub(crate) struct Component;

thread_local! {
    /// Depth of nested export calls (a JS callback can call back in).
    static DEPTH: Cell<u32> = const { Cell::new(0) };
    /// True when a JS callback threw during the outermost export call.
    static THREW: Cell<bool> = const { Cell::new(false) };
    /// The Mobject that the last `call-redraw` handed back.
    static REDRAWN: RefCell<Option<Mob>> = const { RefCell::new(None) };
}

/// Runs an export: installs the panic hook, and turns a JS callback that threw during the
/// outermost call into an error (the JS side rethrows its own error).
///
/// JS callbacks (updaters, checks, `always-redraw`, `update-from-alpha`, `apply-points`) are
/// host calls by id. A callback that throws makes the host call return a failure; the engine
/// finishes its step with a neutral value, the export that ran it returns an error, and the JS
/// side rethrows the original error. A Rust panic is an engine bug: the hook reports it to the
/// host, then the instance traps.
pub(crate) fn run<T>(f: impl FnOnce() -> Result<T, Diagnostic>) -> Result<T, Diagnostic> {
    let depth = DEPTH.with(|d| {
        let n = d.get();
        d.set(n + 1);
        n
    });
    if depth == 0 {
        hook();
        THREW.with(|t| t.set(false));
    }
    let result = f();
    DEPTH.with(|d| d.set(depth));
    if depth == 0 && THREW.with(|t| t.replace(false)) {
        return Err(crate::convert::err_code(
            "a JS callback threw".into(),
            None,
            "js-callback-threw",
        ));
    }
    result
}

/// Ends the run of a chapter: drops the object that the last `call-redraw` handed back, and
/// frees the content of each object of the run ([`aula_mobject::close_run`]).
pub(crate) fn close_run() {
    let redrawn = REDRAWN.with(|r| r.borrow_mut().take());
    drop(redrawn);
    aula_mobject::close_run();
}

/// Records that a JS callback threw.
pub(crate) fn threw() {
    THREW.with(|t| t.set(true));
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
    pub(crate) fn id(&self) -> u32 {
        self.0
    }
}

impl Drop for Callback {
    fn drop(&mut self) {
        bindings::aula::engine::host::drop_callback(self.0);
    }
}

// --- argument checks -------------------------------------------------------------------

/// A number as JS prints it.
pub(crate) fn js_number(x: f64) -> String {
    if x.is_nan() {
        "NaN".into()
    } else if x.is_infinite() {
        if x > 0.0 { "Infinity".into() } else { "-Infinity".into() }
    } else {
        format!("{x}")
    }
}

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

/// A finite number.
pub(crate) fn num(label: &str, param: &str, x: f64) -> Result<f64, Diagnostic> {
    if x.is_finite() {
        Ok(x)
    } else {
        Err(wrong(label, param, "a finite number", format!("the number {}", js_number(x))))
    }
}

/// A finite number, or the Manim default when the option is absent.
pub(crate) fn num_or(
    label: &str,
    param: &str,
    x: Option<f64>,
    default: f64,
) -> Result<f64, Diagnostic> {
    Ok(x.map(|x| num(label, param, x)).transpose()?.unwrap_or(default))
}

/// A point of two finite numbers.
pub(crate) fn pt(label: &str, param: &str, p: (f64, f64)) -> Result<P, Diagnostic> {
    if p.0.is_finite() && p.1.is_finite() {
        Ok([p.0, p.1])
    } else {
        Err(wrong(
            label,
            param,
            "a point [x, y] of two finite numbers",
            format!("[{}, {}]", js_number(p.0), js_number(p.1)),
        ))
    }
}

/// Points of two finite numbers each.
pub(crate) fn pts(label: &str, param: &str, ps: &[(f64, f64)]) -> Result<Vec<P>, Diagnostic> {
    ps.iter().enumerate().map(|(i, p)| pt(label, &format!("{param}[{i}]"), *p)).collect()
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
    let c = pts(label, "points", curve)?;
    if c.is_empty() {
        return Err(bad_curve(label, 0));
    }
    Ok((c, num(label, "t", t)?))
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
    pub(crate) fn handle(a: Anim) -> bindings::exports::aula::engine::engine::Animation {
        bindings::exports::aula::engine::engine::Animation::new(AnimationRes(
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
    anims: &[AnimationBorrow<'_>],
) -> Result<Vec<Anim>, Diagnostic> {
    anims
        .iter()
        .enumerate()
        .map(|(i, a)| take(a.get::<AnimationRes>(), label, &format!("animation {i}")))
        .collect()
}

/// The animations of a group or a succession `label`, when the group is not nested deeper than
/// the limit ([`aula_mobject::limits::ANIMATION_DEPTH`]).
fn nested(label: &str, anims: &[AnimationBorrow<'_>]) -> Result<Vec<Anim>, Diagnostic> {
    let anims = take_all(label, anims)?;
    aula_mobject::limits::animation_depth(&anims).map_err(crate::convert::breach)?;
    Ok(anims)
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
            let rate: Rc<dyn Fn(f64) -> f64> = Rc::new(move |t| {
                bindings::aula::engine::host::call_rate(cb.id(), t).unwrap_or_else(|| {
                    threw();
                    t
                })
            });
            aula_mobject::rate::Rate::Custom(rate)
        }
    }
}

/// Puts rate function `r` on `a`. A JS function that throws or returns no number counts as
/// a callback that threw (`run` turns it into an error) and gives `t`.
fn with_rate(a: Anim, r: Rate) -> Anim {
    a.rate(rate_of(r))
}

impl GuestAnimation for AnimationRes {
    fn used(&self) -> bool {
        self.0.borrow().is_none()
    }
    fn set_rate_func(&self, r: Rate) -> Result<(), Diagnostic> {
        self.edit("rateFunc", |a| with_rate(a, r))
    }
    fn set_lag_ratio(&self, x: f64) -> Result<(), Diagnostic> {
        let x = num("lagRatio", "lagRatio", x)?;
        self.edit("lagRatio", |a| a.lag_ratio(x))
    }
    fn set_shift(&self, v: (f64, f64)) -> Result<(), Diagnostic> {
        let v = pt("shift", "shift", v)?;
        self.edit("shift", |a| a.shift(v))
    }
    fn set_scale(&self, k: f64) -> Result<(), Diagnostic> {
        let k = num("scale", "scale", k)?;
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
                    _ => {
                        threw();
                        starts.to_vec()
                    }
                }
            }))
        })
    }
    fn set_suspend_updating(&self, suspend: bool) -> Result<(), Diagnostic> {
        self.edit("suspendMobjectUpdating", |a| a.suspend_updating(suspend))
    }
    fn set_path_arc(&self, angle: f64) -> Result<(), Diagnostic> {
        let angle = num("pathArc", "pathArc", angle)?;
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
        let alpha = num("interpolate", "alpha", alpha)?;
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
    handles: Vec<mobject::Borrow<'_>>,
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

fn wit_style_options(
    l: &str,
    s: ShapeStyleOptions,
) -> Result<aula_mobject::tables::StyleOptions, Diagnostic> {
    let opt_color = |c: Option<String>, name: &str| -> Result<Option<Color>, Diagnostic> {
        c.as_deref().map(|c| color(l, name, c)).transpose()
    };
    Ok(aula_mobject::tables::StyleOptions {
        color: opt_color(s.color, "color")?,
        fill_color: opt_color(s.fill_color, "fillColor")?,
        fill_opacity: s.fill_opacity.map(|x| num(l, "fillOpacity", x)).transpose()?,
        stroke_color: opt_color(s.stroke_color, "strokeColor")?,
        stroke_width: s.stroke_width.map(|x| num(l, "strokeWidth", x)).transpose()?,
        stroke_opacity: s.stroke_opacity.map(|x| num(l, "strokeOpacity", x)).transpose()?,
    })
}

fn wit_line_style(
    l: &str,
    o: bindings::exports::aula::engine::engine::GraphLineStyle,
) -> Result<aula_mobject::graphing::LineStyle, Diagnostic> {
    Ok(aula_mobject::graphing::LineStyle {
        stroke_color: o.stroke_color.as_deref().map(|c| color(l, "strokeColor", c)).transpose()?,
        stroke_width: o.stroke_width.map(|x| num(l, "strokeWidth", x)).transpose()?,
        stroke_opacity: o.stroke_opacity.map(|x| num(l, "strokeOpacity", x)).transpose()?,
    })
}

fn wit_grid_options(
    o: TableGridOptions,
    h_buff: f64,
    v_buff: f64,
) -> aula_mobject::tables::GridOptions {
    aula_mobject::tables::GridOptions {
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
    type Mobject = mobject::MobjectRes;
    type Animation = AnimationRes;
    type Tracker = mobject::TrackerRes;
    type Chapter = chapter::ChapterRes;
    type ProjectLexicon = chapter::LexiconRes;
    type CheckRun = check::CheckRunRes;

    // shapes, animations and constants: see mobject.rs; text rules: text.rs
    fn text(content: String, settings: TextSettings) -> Result<mobject::Handle, Diagnostic> {
        mobject::text(content, settings)
    }
    fn set_fonts(
        files: Vec<bindings::exports::aula::engine::engine::LoadedFont>,
        defaults: bindings::exports::aula::engine::engine::FontDefaults,
    ) -> Vec<String> {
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
    fn caption_picture(
        lines: Vec<String>,
        size: bindings::exports::aula::engine::engine::CaptionSize,
        colors: bindings::exports::aula::engine::engine::CaptionColors,
        mark: Option<u32>,
        height: f64,
    ) -> Result<bindings::exports::aula::engine::engine::Overlay, Diagnostic> {
        use bindings::exports::aula::engine::engine::{CaptionColors, CaptionSize};
        let size = match size {
            CaptionSize::Small => caption::Size::Small,
            CaptionSize::Medium => caption::Size::Medium,
            CaptionSize::Large => caption::Size::Large,
        };
        let colors = match colors {
            CaptionColors::WhiteOnDark => caption::Colors::WhiteOnDark,
            CaptionColors::YellowOnDark => caption::Colors::YellowOnDark,
        };
        let drawn = caption::picture(&lines, size, colors, mark, height).map_err(caption_error)?;
        Ok(bindings::exports::aula::engine::engine::Overlay {
            commands: drawn.commands,
            geometry: drawn.geometry,
        })
    }
    fn read_scene(
        scene: Vec<u8>,
    ) -> Result<bindings::exports::aula::engine::engine::SceneParts, Diagnostic> {
        scene::parts(&scene)
    }
    fn video_timeline(
        chapters: Vec<bindings::exports::aula::engine::engine::ChapterSource>,
        fps: f64,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
    ) -> Result<bindings::exports::aula::engine::engine::TimedVideo, Diagnostic> {
        let chapters: Vec<_> = chapters.into_iter().map(convert::timed).collect();
        let video = aula_stage::timeline::video(&chapters, fps);
        let front_end = crate::lexicon::FrontEnd::of(language.into());
        let captions = chapters
            .iter()
            .zip(&video.chapters)
            .map(|(c, v)| caption::blocks(c.narration(), v, &video.clock, front_end))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(convert::video_record(video, captions))
    }
    fn run_videos(
        run: bindings::exports::aula::engine::engine::VideoRun,
        videos: Vec<bindings::exports::aula::engine::engine::ListedVideo>,
    ) -> Result<Vec<bindings::exports::aula::engine::engine::RunVideo>, Diagnostic> {
        plan::videos::run_videos(run, videos)
    }
    fn run_targets(
        names: Vec<String>,
        given: Vec<String>,
    ) -> Result<bindings::exports::aula::engine::engine::RunPlan, Diagnostic> {
        plan::videos::run_targets(names, given)
    }
    fn preview_targets(
        names: Vec<String>,
        given: Vec<String>,
    ) -> Result<bindings::exports::aula::engine::engine::PreviewTargetPlan, Diagnostic> {
        plan::videos::preview_targets(names, given)
    }
    fn preview_thumbnail_file(out: String) -> String {
        plan::preview::preview_thumbnail_file(&out)
    }
    fn preview_jobs(
        names: Vec<String>,
        given: Vec<String>,
        texts: Vec<bindings::aula::engine::types::ChapterText>,
    ) -> Result<bindings::exports::aula::engine::engine::PreviewRun, Diagnostic> {
        plan::videos::preview_jobs(names, given, texts)
    }
    fn paragraph_cue(
        text: bindings::aula::engine::types::ChapterText,
        name: String,
        line: u32,
    ) -> Result<u32, Diagnostic> {
        plan::videos::paragraph_cue(text, name, line)
    }
    fn preview_plan(
        timeline: bindings::exports::aula::engine::engine::DrawnTimeline,
        paragraph: Option<u32>,
    ) -> Vec<bindings::exports::aula::engine::engine::Sheet> {
        plan::preview::preview_plan(timeline, paragraph)
    }
    fn preview_end(
        checked: bindings::exports::aula::engine::engine::PreviewCheck,
        timing: Vec<bindings::exports::aula::engine::engine::PreviewTiming>,
        written: Vec<String>,
        thumbnail: Option<String>,
        notes: u32,
    ) -> bindings::exports::aula::engine::engine::CheckEnd {
        plan::preview::preview_end(checked, timing, written, thumbnail, notes)
    }
    fn export_format(
        height: Option<u32>,
        fps: Option<u32>,
    ) -> bindings::exports::aula::engine::engine::VideoFormat {
        plan::export::export_format(height, fps)
    }
    fn export_scenes(work: String, chapters: Vec<String>) -> Vec<String> {
        plan::export::export_scenes(work, chapters)
    }
    fn export_path(cwd: String, out: String) -> Result<String, Diagnostic> {
        plan::export::export_path(&cwd, &out)
    }
    fn export_plan(
        video: bindings::exports::aula::engine::engine::TimedVideo,
        options: bindings::exports::aula::engine::engine::ExportOptions,
    ) -> Result<bindings::exports::aula::engine::engine::ExportSteps, Diagnostic> {
        plan::export::export_plan(video, options)
    }
    fn export_chapter_hash(
        chapter: bindings::exports::aula::engine::engine::ExportChapter,
        scene: Vec<u8>,
        renderer: Vec<u8>,
        ffmpeg: String,
    ) -> String {
        plan::export::export_chapter_hash(&chapter, &scene, &renderer, &ffmpeg)
    }
    fn export_line(event: bindings::exports::aula::engine::engine::ExportEvent) -> String {
        plan::export::export_line(event)
    }
    fn export_check(name: String, ok: bool) -> bindings::exports::aula::engine::engine::CheckEnd {
        plan::export::export_check(name, ok)
    }
    fn export_drawn_stop(drawn: Vec<bindings::exports::aula::engine::engine::ExportDrawn>) -> bool {
        plan::export::export_drawn_stop(drawn)
    }
    fn export_sync(out: String, video: f64, narration: f64, fps: u32) -> Result<(), Diagnostic> {
        plan::export::export_sync(out, video, narration, fps)
    }
    fn slide_layout(
        paragraphs: Vec<String>,
        face: bindings::exports::aula::engine::engine::FaceStyle,
    ) -> Result<bindings::exports::aula::engine::engine::SlideText, Diagnostic> {
        plan::slides::slide_layout(paragraphs, face)
    }
    fn sound_start(start: u32, sample_rate: f64, sound_rate: u32, speed: f64) -> u32 {
        aula_stage::timeline::sound_start(
            i64::from(start),
            sample_rate,
            f64::from(sound_rate),
            speed,
        ) as u32
    }
    fn shape_text(
        content: String,
        face: bindings::exports::aula::engine::engine::FaceStyle,
    ) -> Result<bindings::exports::aula::engine::engine::ShapedText, Diagnostic> {
        mobject::shape_text(content, face)
    }
    fn image(path: String, bytes: Vec<u8>) -> Result<mobject::Handle, Diagnostic> {
        let picture = aula_media::probe_picture(&bytes).map_err(|problem| {
            convert::err_code(
                format!("m.Image: {} {problem}", check::quoted(&path)),
                None,
                "asset-file",
            )
        })?;
        let (mime, width, height) = (picture.mime, picture.width, picture.height);
        let bytes = picture.bytes.into_owned();
        mobject::image(path, mime.into(), width as u32, height as u32, bytes)
    }
    fn check_file(used: String, path: String, found: bool) -> Option<Diagnostic> {
        check::check_file(&used, &path, found).err()
    }
    fn probe_clip(
        path: String,
        bytes: Vec<u8>,
        with_image: bool,
    ) -> Result<bindings::exports::aula::engine::engine::ClipFile, Diagnostic> {
        use bindings::exports::aula::engine::engine::ClipFile;
        let quoted = check::quoted(&path);
        let kind = |message: String| convert::err_code(message, None, "asset-kind");
        match aula_media::probe_clip(&bytes) {
            Err(problem) => {
                Err(convert::err_code(format!("embed: {quoted} {problem}"), None, "asset-file"))
            }
            Ok(aula_media::Clip::Image { .. }) => Err(kind(format!(
                "embed: {quoted} is a picture, and a picture goes with a sound: embed`note`(sound, {{ image: picture }})"
            ))),
            Ok(aula_media::Clip::Video { .. }) if with_image => Err(kind(format!(
                "embed: {quoted} is a video, which has its own picture: leave out {{ image }}"
            ))),
            Ok(aula_media::Clip::Video { seconds, .. }) => {
                Ok(ClipFile { kind: bindings::aula::engine::types::EmbedKind::Video, seconds })
            }
            Ok(aula_media::Clip::Sound { seconds, .. }) => {
                Ok(ClipFile { kind: bindings::aula::engine::types::EmbedKind::Sound, seconds })
            }
        }
    }
    fn probe_clip_image(path: String, bytes: Vec<u8>) -> Result<(), Diagnostic> {
        let quoted = check::quoted(&path);
        match aula_media::probe_clip(&bytes) {
            Err(problem) => {
                Err(convert::err_code(format!("embed: {quoted} {problem}"), None, "asset-file"))
            }
            Ok(aula_media::Clip::Image { .. }) => Ok(()),
            Ok(_) => Err(convert::err_code(
                format!("embed: the image {quoted} is not a PNG or JPEG file"),
                None,
                "asset-kind",
            )),
        }
    }
    fn code(code: String, settings: CodeSettings) -> Result<mobject::Handle, Diagnostic> {
        mobject::code(code, settings)
    }
    fn tex(
        name: String,
        parts: Vec<Vec<Glyph>>,
        c: Option<String>,
    ) -> Result<mobject::Handle, Diagnostic> {
        mobject::tex(name, parts, c)
    }
    fn v_group(children: Vec<mobject::Borrow<'_>>) -> Result<mobject::Handle, Diagnostic> {
        let children: Vec<Mob> = children.iter().map(mobject::of).collect();
        aula_mobject::limits::group_depth("VGroup", &children).map_err(crate::convert::breach)?;
        Ok(mobject::wrap(Mob::group(children)))
    }
    fn polygon(points: Vec<(f64, f64)>) -> Result<mobject::Handle, Diagnostic> {
        let m = aula_mobject::shapes::polygon(&pts("Polygon", "vertices", &points)?);
        aula_mobject::limits::curves(&m, "Polygon").map_err(crate::convert::breach)?;
        Ok(mobject::wrap(m))
    }
    fn polygram(groups: Vec<Vec<(f64, f64)>>) -> Result<mobject::Handle, Diagnostic> {
        let l = "Polygram";
        let groups = groups
            .iter()
            .enumerate()
            .map(|(i, g)| pts(l, &format!("vertexGroups[{i}]"), g))
            .collect::<Result<Vec<_>, _>>()?;
        let m = aula_mobject::shapes::polygram(&groups);
        aula_mobject::limits::curves(&m, l).map_err(crate::convert::breach)?;
        Ok(mobject::wrap(m))
    }
    fn polyline(points: Vec<(f64, f64)>) -> Result<mobject::Handle, Diagnostic> {
        let m = aula_mobject::shapes::polyline(&pts("Polyline", "points", &points)?);
        aula_mobject::limits::curves(&m, "Polyline").map_err(crate::convert::breach)?;
        Ok(mobject::wrap(m))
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
        let shapes = shapes
            .iter()
            .map(|members| members.iter().map(|ps| pts(label, "points", ps)).collect())
            .collect::<Result<Vec<Vec<Vec<P>>>, Diagnostic>>()?;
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
        let a = pts("getSmoothCubicBezierHandlePoints", "anchors", &anchors)?;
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
        Ok(points(aula_mobject::path::curve_partial(&c, t0, num(l, "b", t1)?)))
    }
    fn curves_remap(
        curves: Vec<Vec<(f64, f64)>>,
        n: u32,
    ) -> Result<Vec<Vec<(f64, f64)>>, Diagnostic> {
        let l = "bezierRemap";
        let c = curves
            .iter()
            .enumerate()
            .map(|(i, c)| curve_of(l, c, 0.0).map(|(c, _)| c).map_err(|_| bad_curve(l, i)))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(aula_mobject::path::remap(&c, n as usize).into_iter().map(points).collect())
    }
    fn path_part(points_: Vec<(f64, f64)>, a: f64, b: f64) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let l = "pointwiseBecomePartial";
        let ps = pts(l, "points", &points_)?;
        Ok(points(aula_mobject::path::path_part(&ps, num(l, "a", a)?, num(l, "b", b)?)))
    }
    fn path_length(points_: Vec<(f64, f64)>) -> Result<f64, Diagnostic> {
        Ok(aula_mobject::path::path_length(&pts("arcLength", "points", &points_)?))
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
                |x| match bindings::aula::engine::host::call_number(cb.id(), x) {
                    Some(v) => v,
                    None => {
                        threw();
                        f64::NAN
                    }
                },
                target,
                lower_bound,
                upper_bound,
                tolerance,
            ))
        })
    }
    fn choose(n: f64, k: f64) -> f64 {
        aula_mobject::geometry::choose(n, k)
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
    ) -> Vec<(f64, f64)> {
        points(aula_mobject::geometry::find_intersection(
            &raw_points(&p0s),
            &raw_points(&v0s),
            &raw_points(&p1s),
            &raw_points(&v1s),
            threshold,
        ))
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
    fn shape_key(m: mobject::Borrow<'_>) -> String {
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
        use aula_mobject::graph::{Layout, LayoutOptions as Options, positions};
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
        let options = Options {
            scale: num_or(l, "layoutScale", o.scale, 2.0)?,
            shells,
            rotate: o.rotate.map(|r| num(l, "rotate", r)).transpose()?,
            resolution: num_or(l, "resolution", o.resolution, 0.35)?,
            up: o.up,
            vertex_spacing: o.vertex_spacing.map(|p| pt(l, "vertexSpacing", p)).transpose()?,
            partitions: sets(o.partitions.unwrap_or_default()),
            root: o.root.map(|r| r as usize),
            iterations: o.iterations.unwrap_or(50) as usize,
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
    fn implicit_curves(
        values: Vec<f64>,
        side: u32,
        x: (f64, f64),
        y: (f64, f64),
    ) -> Result<Vec<Vec<(f64, f64)>>, Diagnostic> {
        let l = "plotImplicitCurve";
        let (x, y) = (pt(l, "xRange", x)?, pt(l, "yRange", y)?);
        aula_mobject::implicit::implicit_curves(
            &values,
            side as usize,
            (x[0], x[1]),
            (y[0], y[1]),
            None,
        )
        .map(|curves| curves.into_iter().map(points).collect())
        .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))
    }
    fn implicit_function(
        values: Vec<f64>,
        centers: Vec<f64>,
        side: u32,
        x: (f64, f64),
        y: (f64, f64),
        smooth: bool,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let l = "ImplicitFunction";
        let (x, y) = (pt(l, "xRange", x)?, pt(l, "yRange", y)?);
        let curves = aula_mobject::implicit::implicit_curves(
            &values,
            side as usize,
            (x[0], x[1]),
            (y[0], y[1]),
            Some(&centers),
        )
        .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok(points(aula_mobject::implicit::implicit_function_points(&curves, smooth)))
    }
    fn implicit_function_grid(
        min_depth: f64,
        max_quads: f64,
        x: (f64, f64),
        y: (f64, f64),
    ) -> (u32, Vec<(f64, f64)>, Vec<(f64, f64)>) {
        let grid = aula_mobject::implicit::implicit_function_grid(min_depth, max_quads, x, y);
        (grid.side as u32, points(grid.corners), points(grid.centers))
    }
    fn label_point(
        rings: Vec<Vec<(f64, f64)>>,
        precision: Option<f64>,
    ) -> Result<(f64, f64), Diagnostic> {
        let l = "LabeledPolygram";
        let rings = rings.iter().map(|r| pts(l, "vertices", r)).collect::<Result<Vec<_>, _>>()?;
        let precision = num_or(l, "precision", precision, 0.01)?;
        aula_mobject::geometry::label_point(&rings, precision)
            .map(point)
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))
    }
    fn real_roots(coefficients: Vec<f64>) -> Vec<f64> {
        aula_mobject::path::real_roots(&coefficients)
    }
    fn markup(text: String) -> Result<MarkedText, Diagnostic> {
        let m = aula_mobject::markup::markup(&text).map_err(|e| {
            crate::convert::err_code(format!("MarkupText: {}", e.message), e.hint, "markup-bad")
        })?;
        Ok(MarkedText {
            text: m.text,
            colors: m.colors,
            weights: m.weights,
            slants: m.slants,
            gradients: m.gradients.into_iter().map(|(k, c)| (k, c.to_vec())).collect(),
        })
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
        let alpha = num(l, "alpha", alpha)?;
        let [r, g, b, a] =
            aula_mobject::color::channels(&c, alpha).map_err(|e| bad_color(l, &e))?;
        Ok((r, g, b, a))
    }
    fn color_hex(c: (f64, f64, f64, f64), with_alpha: bool) -> Result<String, Diagnostic> {
        let l = "toHex";
        let c = [num(l, "r", c.0)?, num(l, "g", c.1)?, num(l, "b", c.2)?, num(l, "alpha", c.3)?];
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
        Ok(a.lerp(b, num(l, "alpha", alpha)?).to_hex())
    }
    fn color_gradient(colors: Vec<String>, n: u32) -> Result<Vec<String>, Diagnostic> {
        let l = "colorGradient";
        let c = colors.iter().map(|c| parsed(l, c)).collect::<Result<Vec<_>, _>>()?;
        let g = aula_mobject::color::gradient(&c, n as usize).map_err(|e| {
            crate::convert::err_code(format!("{l}: {e}; got 0"), None, "bad-argument")
        })?;
        Ok(g.into_iter().map(Color::to_hex).collect())
    }
    fn color_contrast(a: String, b: String) -> Result<f64, Diagnostic> {
        let l = "colorContrast";
        Ok(aula_mobject::color::contrast(parsed(l, &a)?, parsed(l, &b)?))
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
    fn insert_curves(points: Vec<(f64, f64)>, n: u32) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let ps = pts("insertNCurves", "points", &points)?;
        Ok(aula_mobject::path::insert_n_curves(&ps, n as usize)
            .into_iter()
            .map(|p| (p[0], p[1]))
            .collect())
    }
    fn point_squares(points: Vec<(f64, f64)>, side: f64) -> Result<mobject::Handle, Diagnostic> {
        let l = "PMobject";
        let side = num(l, "strokeWidth", side)?;
        Ok(mobject::wrap(aula_mobject::shapes::point_squares(&pts(l, "points", &points)?, side)))
    }
    fn square_centres(points_: Vec<(f64, f64)>) -> Vec<(f64, f64)> {
        points(aula_mobject::effects::square_centres(&raw_points(&points_)))
    }
    fn arange(start: f64, stop: f64, step: f64) -> Vec<f64> {
        aula_mobject::effects::arange(start, stop, step)
    }
    fn point_cloud_dot_points(epsilon: f64, radius: f64) -> Vec<(f64, f64)> {
        points(aula_mobject::effects::point_cloud_dot_points(epsilon, radius))
    }
    fn rectangle(w: Option<f64>, h: Option<f64>) -> Result<mobject::Handle, Diagnostic> {
        let l = "Rectangle";
        let w = num_or(l, "width", w, 4.0)?;
        let h = num_or(l, "height", h, 2.0)?;
        Ok(mobject::wrap(aula_mobject::shapes::rectangle(w, h)))
    }
    fn rounded_rectangle(
        w: Option<f64>,
        h: Option<f64>,
        r: Option<f64>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "RoundedRectangle";
        let w = num_or(l, "width", w, 4.0)?;
        let h = num_or(l, "height", h, 2.0)?;
        let r = num_or(l, "cornerRadius", r, 0.5)?;
        Ok(mobject::wrap(aula_mobject::shapes::rounded_rectangle(w, h, r)))
    }
    fn square(side: Option<f64>) -> Result<mobject::Handle, Diagnostic> {
        let l = "Square";
        let side = num_or(l, "sideLength", side, 2.0)?;
        Ok(mobject::wrap(aula_mobject::shapes::square(side)))
    }
    fn arc(
        r: Option<f64>,
        start: Option<f64>,
        angle: Option<f64>,
        n: Option<u32>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "Arc";
        let n = n.unwrap_or(aula_mobject::shapes::ARC_COMPONENTS as u32) as usize;
        Ok(mobject::wrap(aula_mobject::shapes::arc(
            num_or(l, "radius", r, 1.0)?,
            num_or(l, "startAngle", start, 0.0)?,
            num_or(l, "angle", angle, TAU / 4.0)?,
            n,
        )))
    }
    fn circle(r: Option<f64>) -> Result<mobject::Handle, Diagnostic> {
        let l = "Circle";
        let r = num_or(l, "radius", r, 1.0)?;
        Ok(mobject::wrap(aula_mobject::shapes::circle(r)))
    }
    fn dot(p: (f64, f64), r: Option<f64>, c: String) -> Result<mobject::Handle, Diagnostic> {
        let l = "Dot";
        Ok(mobject::wrap(aula_mobject::shapes::dot(
            pt(l, "point", p)?,
            num_or(l, "radius", r, 0.08)?,
            color(l, "color", &c)?,
        )))
    }
    fn ellipse(w: Option<f64>, h: Option<f64>) -> Result<mobject::Handle, Diagnostic> {
        let l = "Ellipse";
        let w = num_or(l, "width", w, 2.0)?;
        let h = num_or(l, "height", h, 1.0)?;
        Ok(mobject::wrap(aula_mobject::shapes::ellipse(w, h)))
    }
    fn annular_sector(
        inner: Option<f64>,
        outer: Option<f64>,
        angle: Option<f64>,
        start: Option<f64>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "AnnularSector";
        let inner = num_or(l, "innerRadius", inner, 1.0)?;
        let outer = num_or(l, "outerRadius", outer, 2.0)?;
        let angle = num_or(l, "angle", angle, TAU / 4.0)?;
        let start = num_or(l, "startAngle", start, 0.0)?;
        Ok(mobject::wrap(aula_mobject::shapes::annular_sector(inner, outer, angle, start)))
    }
    fn regular_polygon(
        n: u32,
        radius: Option<f64>,
        start_angle: Option<f64>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "RegularPolygon";
        if n < 3 {
            return Err(wrong(l, "n", "a whole number >= 3", format!("the number {n}")));
        }
        let start = start_angle.map(|a| num(l, "startAngle", a)).transpose()?;
        let radius = num_or(l, "radius", radius, 1.0)?;
        let m = aula_mobject::shapes::regular_polygon(n as usize, radius, start);
        Ok(mobject::wrap(m))
    }
    fn triangle(
        radius: Option<f64>,
        start_angle: Option<f64>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "Triangle";
        let start = start_angle.map(|a| num(l, "startAngle", a)).transpose()?;
        let radius = num_or(l, "radius", radius, 1.0)?;
        Ok(mobject::wrap(aula_mobject::shapes::triangle(radius, start)))
    }
    fn star(
        n: u32,
        outer: Option<f64>,
        inner: Option<f64>,
        density: Option<f64>,
        start_angle: Option<f64>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "Star";
        if n < 2 {
            return Err(wrong(l, "n", "a whole number >= 2", format!("the number {n}")));
        }
        let outer = num_or(l, "outerRadius", outer, 1.0)?;
        let inner = inner.map(|r| num(l, "innerRadius", r)).transpose()?;
        let density = num_or(l, "density", density, 2.0)?;
        let start_angle = num_or(l, "startAngle", start_angle, TAU / 4.0)?;
        let m = aula_mobject::shapes::star(n as usize, outer, inner, density, start_angle)
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok(mobject::wrap(m))
    }
    fn line(
        start: (f64, f64),
        end: (f64, f64),
        buff: Option<f64>,
        path_arc: Option<f64>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "Line";
        Ok(mobject::wrap(aula_mobject::shapes::line_with(
            pt(l, "start", start)?,
            pt(l, "end", end)?,
            num_or(l, "buff", buff, 0.0)?,
            num_or(l, "pathArc", path_arc, 0.0)?,
        )))
    }
    fn cubic_bezier(
        s: (f64, f64),
        h1: (f64, f64),
        h2: (f64, f64),
        e: (f64, f64),
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "CubicBezier";
        Ok(mobject::wrap(aula_mobject::shapes::cubic_bezier(
            pt(l, "startAnchor", s)?,
            pt(l, "startHandle", h1)?,
            pt(l, "endHandle", h2)?,
            pt(l, "endAnchor", e)?,
        )))
    }
    fn dashed(
        m: mobject::Borrow<'_>,
        n: Option<u32>,
        ratio: Option<f64>,
        offset: Option<f64>,
        equal_lengths: Option<bool>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "DashedVMobject";
        Ok(mobject::wrap(aula_mobject::shapes::dashed_pattern(
            &mobject::of(&m),
            n.unwrap_or(15) as usize,
            num(l, "dashedRatio", ratio.unwrap_or(0.5))?,
            num(l, "dashOffset", offset.unwrap_or(0.0))?,
            equal_lengths.unwrap_or(true),
        )))
    }
    fn arrow(
        s: (f64, f64),
        e: (f64, f64),
        o: bindings::exports::aula::engine::engine::ArrowOptions,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "Arrow";
        Ok(mobject::wrap(aula_mobject::shapes::arrow(
            pt(l, "start", s)?,
            pt(l, "end", e)?,
            mobject::arrow_options(l, o)?,
        )))
    }
    fn double_arrow(
        s: (f64, f64),
        e: (f64, f64),
        o: bindings::exports::aula::engine::engine::ArrowOptions,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "DoubleArrow";
        Ok(mobject::wrap(aula_mobject::shapes::double_arrow(
            pt(l, "start", s)?,
            pt(l, "end", e)?,
            mobject::arrow_options(l, o)?,
        )))
    }
    fn background_rectangle(
        m: mobject::Borrow<'_>,
        c: Option<String>,
        opacity: Option<f64>,
        buff: Option<f64>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "BackgroundRectangle";
        let c = match c {
            Some(c) => color(l, "color", &c)?,
            None => aula_mobject::color::BLACK,
        };
        Ok(mobject::wrap(aula_mobject::shapes::background_rectangle(
            &mobject::of(&m),
            c,
            num(l, "fillOpacity", opacity.unwrap_or(0.75))?,
            num(l, "buff", buff.unwrap_or(0.0))?,
        )))
    }
    fn surrounding_rectangle(
        m: mobject::Borrow<'_>,
        c: Option<String>,
        buff: Option<f64>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "SurroundingRectangle";
        Ok(mobject::wrap(aula_mobject::shapes::surrounding_rectangle(
            &mobject::of(&m),
            color_or(l, "color", c, aula_mobject::color::YELLOW)?,
            num_or(l, "buff", buff, aula_mobject::shapes::SMALL_BUFF)?,
        )))
    }
    fn arc_between_points(
        start: (f64, f64),
        end: (f64, f64),
        radius: Option<f64>,
        angle: f64,
        num_components: u32,
    ) -> Result<bindings::exports::aula::engine::engine::ArcShape, Diagnostic> {
        let l = "ArcBetweenPoints";
        let start = pt(l, "start", start)?;
        let end = pt(l, "end", end)?;
        let radius = radius.map(|r| num("Arc", "radius", r)).transpose()?;
        let angle = if radius.is_none() { num("Arc", "angle", angle)? } else { angle };
        let (m, turned) = aula_mobject::shapes::arc_between_points(
            start,
            end,
            radius,
            angle,
            num_components as usize,
        )
        .map_err(|e| crate::convert::err_code(e, None, "bad-argument"))?;
        let turned = num("Arc", "angle", turned)?;
        Ok(bindings::exports::aula::engine::engine::ArcShape {
            mobject: mobject::wrap(m),
            angle: turned,
        })
    }
    fn tangential_arc(
        line1: mobject::Borrow<'_>,
        line2: mobject::Borrow<'_>,
        radius: f64,
        corner: Option<(f64, f64)>,
        num_components: u32,
    ) -> Result<bindings::exports::aula::engine::engine::ArcShape, Diagnostic> {
        let l = "TangentialArc";
        let radius = num("Arc", "radius", radius)?;
        let corner = pt(l, "corner", corner.unwrap_or((1.0, 1.0)))?;
        let a = mobject::of(&line1);
        let b = mobject::of(&line2);
        if !a.has_points() {
            return Err(no_points("Mobject.getStart", &a));
        }
        if !b.has_points() {
            return Err(no_points("Mobject.getStart", &b));
        }
        let (m, angle) =
            aula_mobject::shapes::tangential_arc(&a, &b, radius, corner, num_components as usize)
                .map_err(|e| crate::convert::err_code(e, None, "bad-argument"))?;
        let angle = num("Arc", "angle", angle)?;
        Ok(bindings::exports::aula::engine::engine::ArcShape { mobject: mobject::wrap(m), angle })
    }
    fn surround(
        m: mobject::Borrow<'_>,
        other: mobject::Borrow<'_>,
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
        let buffer_factor = num("Mobject.scale", "scaleFactor", buffer_factor.unwrap_or(1.2))?;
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
    fn point_at_angle(m: mobject::Borrow<'_>, angle: f64) -> Result<(f64, f64), Diagnostic> {
        let l = "Mobject.pointFromProportion";
        let m = mobject::of(&m);
        if !m.has_points() {
            return Err(no_points(l, &m));
        }
        let p = angle / std::f64::consts::TAU;
        let alpha = p - p.floor();
        num(l, "alpha", alpha)?;
        Ok(point(aula_mobject::geometry::point_at_angle(&m, angle)))
    }
    fn arc_polygon_from_arcs(
        arcs: Vec<mobject::Borrow<'_>>,
    ) -> Result<mobject::Handle, Diagnostic> {
        let arcs: Vec<Mob> = arcs.iter().map(mobject::of).collect();
        let m = aula_mobject::shapes::arc_polygon_from_arcs(&arcs);
        aula_mobject::limits::curves(&m, m.class_name()).map_err(crate::convert::breach)?;
        Ok(mobject::wrap(m))
    }
    fn angle(
        line1: mobject::Borrow<'_>,
        line2: mobject::Borrow<'_>,
        options: bindings::exports::aula::engine::engine::AngleOptions,
    ) -> Result<bindings::exports::aula::engine::engine::AngleShape, Diagnostic> {
        let l = "Angle";
        let a = mobject::of(&line1);
        let b = mobject::of(&line2);
        if !a.has_points() {
            return Err(no_points("Mobject.getStart", &a));
        }
        if !b.has_points() {
            return Err(no_points("Mobject.getStart", &b));
        }
        let quadrant = pt(l, "quadrant", options.quadrant.unwrap_or((1.0, 1.0)))?;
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
            num(l, "dotDistance", options.dot_distance.unwrap_or(0.55))?,
            dot_color,
            options.elbow.unwrap_or(false),
            &style,
        );
        Ok(bindings::exports::aula::engine::engine::AngleShape { mobject: mobject::wrap(m), value })
    }
    fn round_corners(
        m: mobject::Borrow<'_>,
        radii: Option<Vec<f64>>,
        evenly_distribute_anchors: Option<bool>,
        components_per_rounded_corner: Option<u32>,
    ) -> Result<(), Diagnostic> {
        let m = mobject::of(&m);
        let radii = radii.unwrap_or_else(|| vec![0.5]);
        let ps = aula_mobject::shapes::round_corners(
            &m,
            &radii,
            evenly_distribute_anchors.unwrap_or(false),
            components_per_rounded_corner.unwrap_or(2) as usize,
        );
        if m.set_points(&ps).is_none() {
            return Err(crate::convert::err_code(
                format!(
                    "Mobject.setPoints: points must be one point or four points for each curve (a multiple of 4); got {}",
                    ps.len()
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
        num_vertices: u32,
        density: Option<u32>,
        radius: Option<f64>,
        start_angle: Option<f64>,
    ) -> Result<Vec<Vec<(f64, f64)>>, Diagnostic> {
        let l = "RegularPolygram";
        let radius = num_or(l, "radius", radius, 1.0)?;
        let start = start_angle.map(|a| num(l, "startAngle", a)).transpose()?;
        let groups = aula_mobject::geometry::regular_groups(
            num_vertices as usize,
            density.unwrap_or(2) as usize,
            radius,
            start,
        );
        Ok(groups.into_iter().map(points).collect())
    }
    fn add_grid(
        m: mobject::Borrow<'_>,
        width: f64,
        height: f64,
        grid_xstep: Option<f64>,
        grid_ystep: Option<f64>,
        c: Option<String>,
    ) -> Result<(), Diagnostic> {
        let color = c.map(|c| color("Mobject.setColor", "color", &c)).transpose()?;
        aula_mobject::shapes::add_grid(
            &mobject::of(&m),
            width,
            height,
            grid_xstep,
            grid_ystep,
            color,
        );
        Ok(())
    }
    fn box_around(
        mobjects: Vec<mobject::Borrow<'_>>,
        buff: (f64, f64),
        corner_radius: f64,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let mobjects: Vec<Mob> = mobjects.iter().map(mobject::of).collect();
        Ok(points(aula_mobject::shapes::box_around(&mobjects, [buff.0, buff.1], corner_radius)))
    }
    fn brace(
        m: mobject::Borrow<'_>,
        direction: (f64, f64),
        buff: Option<f64>,
        sharpness: Option<f64>,
    ) -> Result<bindings::exports::aula::engine::engine::BraceShape, Diagnostic> {
        let l = "Brace";
        let direction = pt(l, "direction", direction)?;
        let buff = num(l, "buff", buff.unwrap_or(0.2))?;
        let sharpness = num(l, "sharpness", sharpness.unwrap_or(2.0))?;
        let (m, tip) = aula_mobject::shapes::brace(&mobject::of(&m), direction, buff, sharpness)
            .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok(bindings::exports::aula::engine::engine::BraceShape {
            mobject: mobject::wrap(m),
            tip: tip as u32,
        })
    }
    fn arc_brace(
        arc: Option<mobject::Borrow<'_>>,
        direction: (f64, f64),
        buff: Option<f64>,
        sharpness: Option<f64>,
    ) -> Result<bindings::exports::aula::engine::engine::BraceShape, Diagnostic> {
        let l = "ArcBrace";
        let direction = pt(l, "direction", direction)?;
        let buff = num(l, "buff", buff.unwrap_or(0.2))?;
        let sharpness = num(l, "sharpness", sharpness.unwrap_or(2.0))?;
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
            mobject: mobject::wrap(m),
            tip: tip as u32,
        })
    }
    fn decimal_number(
        value: f64,
        settings: bindings::exports::aula::engine::engine::NumberSettings,
    ) -> Result<mobject::Handle, Diagnostic> {
        mobject::decimal_number(value, settings)
    }
    fn number_line(
        settings: bindings::exports::aula::engine::engine::NumberLineSettings,
    ) -> Result<mobject::Handle, Diagnostic> {
        mobject::number_line(settings)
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
        graph: mobject::Borrow<'_>,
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
    fn implicit_grid(
        min_depth: Option<f64>,
        max_quads: Option<f64>,
        x: (f64, f64),
        y: (f64, f64),
    ) -> (u32, Vec<(f64, f64)>) {
        let min_depth = min_depth.unwrap_or(5.0);
        let max_quads = max_quads.unwrap_or(1500.0);
        let (side, ps) = aula_mobject::graphing::implicit_grid(min_depth, max_quads, x, y);
        (side as u32, points(ps))
    }
    fn input_to_graph_point(
        x: f64,
        graph: mobject::Borrow<'_>,
        alpha_x: u32,
        point_x: u32,
    ) -> Result<(f64, f64), Diagnostic> {
        let graph = mobject::of(&graph);
        let alpha = Callback(alpha_x);
        let point_cb = Callback(point_x);
        fn x_of(cb: &Callback, input: (f64, f64)) -> Option<f64> {
            match bindings::aula::engine::host::call_point(cb.id(), input) {
                Some((v, _)) => Some(v),
                None => {
                    threw();
                    None
                }
            }
        }
        run(|| {
            let result = aula_mobject::graphing::input_to_graph_point(
                &graph,
                x,
                |a| x_of(&alpha, (a, 0.0)),
                |p| x_of(&point_cb, (p[0], p[1])),
            );
            match result {
                Ok(p) => Ok(point(p)),
                Err(aula_mobject::graphing::GraphPointError::Threw) => {
                    threw();
                    Err(crate::convert::err_code(
                        "a JS callback threw".into(),
                        None,
                        "js-callback-threw",
                    ))
                }
                Err(aula_mobject::graphing::GraphPointError::NotInRange(v)) => {
                    Err(crate::convert::err_code(
                        format!(
                            "inputToGraphPoint: x={} is not in the range of the graph",
                            js_number(v)
                        ),
                        None,
                        "bad-argument",
                    ))
                }
            }
        })
    }
    fn riemann_sample_positions(
        range: (f64, f64),
        dx: Option<f64>,
        sample_type: Option<InputSampleType>,
        width_scale_factor: Option<f64>,
    ) -> RiemannSamples {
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
        );
        RiemannSamples { lefts, samples, rights }
    }
    fn riemann_rectangles(
        rects: Vec<RiemannRectangle>,
        colors: Option<Vec<String>>,
        stroke_color: Option<String>,
        stroke_width: Option<f64>,
        fill_opacity: Option<f64>,
        blend: Option<bool>,
    ) -> Result<mobject::Handle, Diagnostic> {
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
            num_or(l, "strokeWidth", stroke_width, 1.0)?,
            num_or(l, "fillOpacity", fill_opacity, 1.0)?,
            blend.unwrap_or(false),
        )
        .map_err(|e| {
            crate::convert::err_code(format!("colorGradient: {e}; got 0"), None, "bad-argument")
        })?;
        Ok(mobject::wrap(m))
    }
    fn plot_antiderivative(
        x: f64,
        y_intercept: Option<f64>,
        samples: Option<u32>,
        f: u32,
    ) -> Result<f64, Diagnostic> {
        let y_intercept = y_intercept.unwrap_or(0.0);
        let samples = samples.unwrap_or(50) as usize;
        let cb = Callback(f);
        run(|| {
            let v = aula_mobject::graphing::antiderivative(x, y_intercept, samples, |t| {
                match bindings::aula::engine::host::call_point(cb.id(), (t, 0.0)) {
                    Some((v, _)) => Some(v),
                    None => {
                        threw();
                        None
                    }
                }
            });
            match v {
                Some(v) => Ok(v),
                None => {
                    threw();
                    Err(crate::convert::err_code(
                        "a JS callback threw".into(),
                        None,
                        "js-callback-threw",
                    ))
                }
            }
        })
    }
    fn secant_slope_group(
        p1: (f64, f64),
        p2: (f64, f64),
        dx: f64,
        dx_label: Option<mobject::Borrow<'_>>,
        dy_label: Option<mobject::Borrow<'_>>,
        settings: SecantSettings,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "getSecantSlopeGroup";
        let p1 = pt(l, "p1", p1)?;
        let p2 = pt(l, "p2", p2)?;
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
            secant_line_length: num_or(l, "secantLineLength", settings.secant_line_length, 10.0)?,
        };
        let dx_mob = dx_label.as_ref().map(mobject::of);
        let dy_mob = dy_label.as_ref().map(mobject::of);
        let group = aula_mobject::graphing::secant_slope_group(
            p1,
            p2,
            num(l, "dx", dx)?,
            dx_mob.as_ref(),
            dy_mob.as_ref(),
            &s,
        );
        Ok(mobject::wrap(group))
    }
    fn evenly_spaced(start: f64, stop: f64, count: f64) -> Vec<f64> {
        aula_mobject::graphing::evenly_spaced(start, stop, count)
    }
    fn parallel_line_shifts(
        x_range: (f64, f64),
        freq: f64,
        ratio: Option<f64>,
        unit: (f64, f64),
    ) -> Vec<((f64, f64), bool)> {
        aula_mobject::graphing::parallel_line_shifts(
            x_range,
            freq,
            ratio.unwrap_or(1.0),
            [unit.0, unit.1],
        )
        .into_iter()
        .map(|(p, bright)| ((p[0], p[1]), bright))
        .collect()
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
    ) -> Vec<PolarLabel> {
        aula_mobject::graphing::polar_label_specs(
            a_values.as_deref(),
            azimuth_step,
            clockwise,
            azimuth_offset,
            radius,
            value_scale,
        )
        .into_iter()
        .map(|s| PolarLabel { turn: s.turn, point: point(s.point), value: s.value })
        .collect()
    }
    fn polar_plane(
        x_axis: mobject::Borrow<'_>,
        y_axis: mobject::Borrow<'_>,
        settings: PolarPlaneSettings,
    ) -> Result<mobject::Handle, Diagnostic> {
        let l = "PolarPlane";
        let o = aula_mobject::graphing::PolarPlaneSettings {
            radius_max: num(l, "radiusMax", settings.radius_max)?,
            radius_step: num(l, "radiusStep", settings.radius_step)?,
            azimuth_step: num(l, "azimuthStep", settings.azimuth_step)?,
            azimuth_offset: num(l, "azimuthOffset", settings.azimuth_offset)?,
            faded_line_ratio: num_or(l, "fadedLineRatio", settings.faded_line_ratio, 1.0)?,
            unit_size: num(l, "unitSize", settings.unit_size)?,
            x_axis_end: pt(l, "axisEnd", settings.x_axis_end)?,
            background_line_style: wit_line_style(l, settings.background_line_style)?,
            faded_line_style: wit_line_style(l, settings.faded_line_style)?,
        };
        let x = mobject::of(&x_axis);
        let y = mobject::of(&y_axis);
        Ok(mobject::wrap(aula_mobject::graphing::polar_plane(&x, &y, &o)))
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
            y_length.map(|x| num(l, "yLength", x)).transpose()?,
            y_range.as_deref(),
            x_length.map(|x| num(l, "xLength", x)).transpose()?,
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
        mob_table: Vec<mobject::Borrow<'_>>,
        row_lengths: Vec<u32>,
        original_row_lengths: Vec<u32>,
        without_labels: Vec<mobject::Borrow<'_>>,
        h_buff: Option<f64>,
        v_buff: Option<f64>,
        grid: TableGridOptions,
        include_outer_lines: Option<bool>,
        include_inner_lines: Option<bool>,
        line_style: ShapeStyleOptions,
    ) -> Result<
        (
            mobject::Handle,
            mobject::Handle,
            mobject::Handle,
            mobject::Handle,
            mobject::Handle,
            f64,
            f64,
        ),
        Diagnostic,
    > {
        let l = "Table";
        let h_buff = num_or(l, "hBuff", h_buff, 1.3)?;
        let v_buff = num_or(l, "vBuff", v_buff, 0.8)?;
        let rows = grouped(mob_table, &row_lengths)?;
        let without: Vec<Mob> = without_labels.iter().map(mobject::of).collect();
        let grid = wit_grid_options(grid, h_buff, v_buff);
        let line_style = wit_style_options(l, line_style)?;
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
            mobject::wrap(result.root),
            mobject::wrap(result.elements),
            mobject::wrap(result.elements_without_labels),
            mobject::wrap(result.horizontal_lines),
            mobject::wrap(result.vertical_lines),
            h_buff,
            v_buff,
        ))
    }
    fn table_cell(
        cells: Vec<mobject::Borrow<'_>>,
        row_lengths: Vec<u32>,
        pos: (f64, f64),
        h_buff: f64,
        v_buff: f64,
    ) -> Result<Vec<(f64, f64)>, Diagnostic> {
        let l = "getCell";
        let rows = grouped(cells, &row_lengths)?;
        let ps = aula_mobject::tables::table_cell_points(
            &rows,
            pos,
            num(l, "hBuff", h_buff)?,
            num(l, "vBuff", v_buff)?,
        )
        .map_err(|e| crate::convert::err_code(format!("{l}: {e}"), None, "bad-argument"))?;
        Ok(points(ps))
    }
    fn matrix_arrange(
        entries: Vec<mobject::Borrow<'_>>,
        row_lengths: Vec<u32>,
        h_buff: Option<f64>,
        v_buff: Option<f64>,
        alignment: Option<(f64, f64)>,
    ) -> Result<(mobject::Handle, f64, u32), Diagnostic> {
        let l = "Matrix";
        let rows = grouped(entries, &row_lengths)?;
        let (elements, height, n) = aula_mobject::tables::matrix_arrange(
            &rows,
            num_or(l, "hBuff", h_buff, 1.3)?,
            num_or(l, "vBuff", v_buff, 0.8)?,
            pt(l, "elementAlignmentCorner", alignment.unwrap_or((1.0, -1.0)))?,
        );
        Ok((mobject::wrap(elements), height, n))
    }
    fn matrix_brackets(
        elements: mobject::Borrow<'_>,
        left: mobject::Borrow<'_>,
        right: mobject::Borrow<'_>,
        brackets: mobject::Borrow<'_>,
        height: f64,
        stretch: Option<bool>,
        bracket_v_buff: Option<f64>,
        bracket_h_buff: Option<f64>,
    ) -> mobject::Handle {
        let root = aula_mobject::tables::matrix_brackets(
            &mobject::of(&elements),
            &mobject::of(&left),
            &mobject::of(&right),
            &mobject::of(&brackets),
            height,
            stretch.unwrap_or(true),
            bracket_v_buff.unwrap_or(0.25),
            bracket_h_buff.unwrap_or(0.25),
        );
        mobject::wrap(root)
    }
    fn always_redraw(make: u32) -> Result<mobject::Handle, Diagnostic> {
        run(|| Ok(mobject::wrap(mobject::always_redraw(make))))
    }
    fn redrawn(m: mobject::Borrow<'_>) {
        REDRAWN.with(|r| *r.borrow_mut() = Some(mobject::of(&m)));
    }

    // animations
    fn animate_to(m: mobject::Borrow<'_>, target: mobject::Borrow<'_>) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::animate_to(&mobject::of(&m), mobject::of(&target)))
    }
    fn transform(m: mobject::Borrow<'_>, t: mobject::Borrow<'_>) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::transform(&mobject::of(&m), &mobject::of(&t)))
    }
    fn transform_from_copy(s: mobject::Borrow<'_>, t: mobject::Borrow<'_>) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::transform_from_copy(
            &mobject::of(&s),
            &mobject::of(&t),
        ))
    }
    fn move_to_target(m: mobject::Borrow<'_>) -> Result<mobject::AnimHandle, Diagnostic> {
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
    fn restore(m: mobject::Borrow<'_>) -> Result<mobject::AnimHandle, Diagnostic> {
        aula_mobject::anim::restore(&mobject::of(&m))
            .map(AnimationRes::handle)
            .ok_or_else(|| mobject::no_saved_state("Restore"))
    }
    fn replacement_transform(
        m: mobject::Borrow<'_>,
        t: mobject::Borrow<'_>,
    ) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::replacement_transform(
            &mobject::of(&m),
            &mobject::of(&t),
        ))
    }
    fn transform_matching(
        source: mobject::Borrow<'_>,
        target: mobject::Borrow<'_>,
        source_keys: Vec<String>,
        target_keys: Vec<String>,
        key_map: Option<Vec<(String, String)>>,
        mismatches: Mismatches,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let (s, t) = (mobject::of(&source), mobject::of(&target));
        let key_map = key_map.unwrap_or_default();
        for (param, m, keys) in [("source", &s, &source_keys), ("target", &t, &target_keys)] {
            let n = m.children().len();
            if keys.len() != n {
                return Err(wrong(
                    "TransformMatchingTex",
                    &format!("the keys of {param}"),
                    &format!("one for each of its {n} parts"),
                    format!("{} keys", keys.len()),
                ));
            }
        }
        Ok(AnimationRes::handle(aula_mobject::anim::transform_matching(
            &s,
            &t,
            &source_keys,
            &target_keys,
            &key_map,
            mismatches_of(mismatches),
        )))
    }
    fn fade_in(m: mobject::Borrow<'_>) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::fade_in(&mobject::of(&m)))
    }
    fn fade_out(m: mobject::Borrow<'_>) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::fade_out(&mobject::of(&m)))
    }
    fn fade_out_to(
        m: mobject::Borrow<'_>,
        p: (f64, f64),
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let p = pt("FadeOut", "targetPosition", p)?;
        Ok(AnimationRes::handle(aula_mobject::motion::fade_out_to(&mobject::of(&m), p)))
    }
    fn fade_transform(
        a: mobject::Borrow<'_>,
        b: mobject::Borrow<'_>,
        stretch: Option<bool>,
        dim: Option<u32>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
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
        a: mobject::Borrow<'_>,
        b: mobject::Borrow<'_>,
        stretch: Option<bool>,
        dim: Option<u32>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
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
    fn create(m: mobject::Borrow<'_>) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::create(&mobject::of(&m)))
    }
    fn uncreate(
        m: mobject::Borrow<'_>,
        reverse_rate_function: Option<bool>,
    ) -> mobject::AnimHandle {
        let m = mobject::of(&m);
        let a = if reverse_rate_function.unwrap_or(true) {
            aula_mobject::anim::uncreate(&m)
        } else {
            aula_mobject::anim::create(&m)
        };
        AnimationRes::handle(a)
    }
    fn write(m: mobject::Borrow<'_>, reverse: Option<bool>) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::effects::write(
            &mobject::of(&m),
            reverse.unwrap_or(false),
        ))
    }
    fn unwrite(m: mobject::Borrow<'_>, reverse: Option<bool>) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::effects::unwrite(
            &mobject::of(&m),
            reverse.unwrap_or(true),
        ))
    }
    fn transform_matching_shapes(
        source: mobject::Borrow<'_>,
        target: mobject::Borrow<'_>,
        key_map: Option<Vec<(String, String)>>,
        mismatches: Mismatches,
    ) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::transform_matching_shapes(
            &mobject::of(&source),
            &mobject::of(&target),
            &key_map.unwrap_or_default(),
            mismatches_of(mismatches),
        ))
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
        m: mobject::Borrow<'_>,
        stroke_width: Option<f64>,
        stroke_color: Option<String>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let l = "DrawBorderThenFill";
        let w = stroke_width.map(|w| num(l, "strokeWidth", w)).transpose()?;
        let c = stroke_color.map(|c| color(l, "strokeColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::effects::draw_border_then_fill(
            &mobject::of(&m),
            w,
            c,
        )))
    }
    fn grow_from_point(
        m: mobject::Borrow<'_>,
        p: (f64, f64),
        point_color: Option<String>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let p = pt("GrowFromPoint", "point", p)?;
        let c = point_color.map(|c| color("GrowFromPoint", "pointColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::anim::grow_from_point(&mobject::of(&m), p, c)))
    }
    fn grow_from_edge(
        m: mobject::Borrow<'_>,
        e: (f64, f64),
        point_color: Option<String>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let e = pt("GrowFromEdge", "edge", e)?;
        let c = point_color.map(|c| color("GrowFromEdge", "pointColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::anim::grow_from_edge(&mobject::of(&m), e, c)))
    }
    fn grow_from_center(
        m: mobject::Borrow<'_>,
        point_color: Option<String>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let c = point_color.map(|c| color("GrowFromCenter", "pointColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::anim::grow_from_center(&mobject::of(&m), c)))
    }
    fn grow_arrow(
        a: mobject::Borrow<'_>,
        point_color: Option<String>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let c = point_color.map(|c| color("GrowArrow", "pointColor", &c)).transpose()?;
        Ok(AnimationRes::handle(aula_mobject::anim::grow_arrow(&mobject::of(&a), c)))
    }
    fn indicate(
        m: mobject::Borrow<'_>,
        scale_factor: Option<f64>,
        c: Option<String>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let l = "Indicate";
        let k = num(l, "scaleFactor", scale_factor.unwrap_or(1.2))?;
        let c = match c {
            Some(c) => color(l, "color", &c)?,
            None => aula_mobject::color::YELLOW,
        };
        Ok(AnimationRes::handle(aula_mobject::anim::indicate(&mobject::of(&m), k, c)))
    }
    fn circumscribe(
        m: mobject::Borrow<'_>,
        o: CircumscribeSettings,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        use aula_mobject::effects::{CircumscribeOpts, Frame};
        let l = "Circumscribe";
        let o = CircumscribeOpts {
            shape: match o.shape {
                CircumscribeFrame::Rectangle => Frame::Rectangle,
                CircumscribeFrame::Circle => Frame::Circle,
            },
            fade_in: o.fade_in.unwrap_or(false),
            fade_out: o.fade_out.unwrap_or(false),
            time_width: num(l, "timeWidth", o.time_width.unwrap_or(0.3))?,
            buff: num(l, "buff", o.buff.unwrap_or(0.1))?,
            color: match o.color {
                Some(c) => color(l, "color", &c)?,
                None => aula_mobject::color::YELLOW,
            },
            stroke_width: num(l, "strokeWidth", o.stroke_width.unwrap_or(4.0))?,
        };
        Ok(AnimationRes::handle(aula_mobject::effects::circumscribe(&mobject::of(&m), o)))
    }
    fn flash(p: (f64, f64), o: FlashSettings) -> Result<mobject::AnimHandle, Diagnostic> {
        let l = "Flash";
        let c = match o.color {
            Some(c) => color(l, "color", &c)?,
            None => aula_mobject::color::YELLOW,
        };
        Ok(AnimationRes::handle(aula_mobject::effects::flash(
            pt(l, "point", p)?,
            num(l, "lineLength", o.line_length.unwrap_or(0.2))?,
            o.num_lines.unwrap_or(12) as usize,
            num(l, "flashRadius", o.flash_radius.unwrap_or(0.1))?,
            num(l, "lineStrokeWidth", o.line_stroke_width.unwrap_or(3.0))?,
            c,
            num(l, "timeWidth", o.time_width.unwrap_or(1.0))?,
        )))
    }
    fn rotate(
        m: mobject::Borrow<'_>,
        angle: f64,
        about: (f64, f64),
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let (angle, about) = (num("Rotate", "angle", angle)?, pt("Rotate", "aboutPoint", about)?);
        Ok(AnimationRes::handle(aula_mobject::motion::rotate(&mobject::of(&m), angle, about)))
    }
    fn driven(
        m: Option<mobject::Borrow<'_>>,
        begin: u32,
        step: u32,
        finish: u32,
        run_time: f64,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let run_time =
            chapter::seconds("Animation", "runTime", run_time, 0.0, "a number of seconds >= 0")?;
        fn call(cb: &Callback, alpha: f64) {
            if !bindings::aula::engine::host::call_alpha(cb.id(), alpha) {
                threw();
            }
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
    fn animation_group(anims: Vec<AnimationBorrow<'_>>) -> Result<mobject::AnimHandle, Diagnostic> {
        Ok(AnimationRes::handle(aula_mobject::anim::group(nested("AnimationGroup", &anims)?)))
    }
    fn lagged_start(
        anims: Vec<AnimationBorrow<'_>>,
        lag: Option<f64>,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let lag = num("LaggedStart", "lagRatio", lag.unwrap_or(0.05))?;
        Ok(AnimationRes::handle(aula_mobject::anim::lagged_start(
            nested("LaggedStart", &anims)?,
            lag,
        )))
    }
    fn succession(anims: Vec<AnimationBorrow<'_>>) -> Result<mobject::AnimHandle, Diagnostic> {
        Ok(AnimationRes::handle(aula_mobject::anim::succession(nested("Succession", &anims)?)))
    }
    fn wait() -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::wait())
    }
    fn spiral_in(
        shapes: mobject::Borrow<'_>,
        scale_factor: Option<f64>,
        fade_in_fraction: Option<f64>,
    ) -> mobject::AnimHandle {
        AnimationRes::handle(aula_mobject::anim::spiral_in(
            &mobject::of(&shapes),
            scale_factor.unwrap_or(8.0),
            fade_in_fraction.unwrap_or(0.3),
        ))
    }
    fn apply_wave(
        m: mobject::Borrow<'_>,
        direction: Option<(f64, f64)>,
        amplitude: Option<f64>,
        wave_func: Option<Rate>,
        time_width: Option<f64>,
        ripples: Option<f64>,
    ) -> mobject::AnimHandle {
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
                |relative| match bindings::aula::engine::host::call_point(cb.id(), point(relative))
                {
                    Some((x, y)) => [x, y],
                    None => {
                        threw();
                        relative
                    }
                },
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
        banner: mobject::Borrow<'_>,
        m: mobject::Borrow<'_>,
        anim: mobject::Borrow<'_>,
        shapes: mobject::Borrow<'_>,
        square: mobject::Borrow<'_>,
        scale_factor: f64,
        run_time: f64,
        direction: ExpandDirection,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        use aula_mobject::effects::ExpandDirection as BannerDirection;
        let run_time =
            chapter::seconds("Animation", "runTime", run_time, 0.0, "a number of seconds >= 0")?;
        let direction = match direction {
            ExpandDirection::Left => BannerDirection::Left,
            ExpandDirection::Right => BannerDirection::Right,
            ExpandDirection::Center => BannerDirection::Center,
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
        shapes: mobject::Borrow<'_>,
        run_time: f64,
    ) -> Result<mobject::AnimHandle, Diagnostic> {
        let run_time =
            chapter::seconds("Animation", "runTime", run_time, 0.0, "a number of seconds >= 0")?;
        Ok(AnimationRes::handle(aula_mobject::effects::banner_spiral_in(
            &mobject::of(&shapes),
            run_time,
        )))
    }
    fn animated_boundary_alpha(total_time: f64, cycle_rate: f64) -> f64 {
        aula_mobject::effects::animated_boundary_alpha(total_time, cycle_rate)
    }
    fn animated_boundary_update(
        total_time: f64,
        cycle_rate: f64,
        dt: f64,
        back_and_forth: bool,
        colors: Vec<String>,
        max_stroke_width: f64,
        draw: f64,
        fade: f64,
        growing: mobject::Borrow<'_>,
        fading: mobject::Borrow<'_>,
        vmobject: mobject::Borrow<'_>,
    ) -> Result<f64, Diagnostic> {
        let l = "AnimatedBoundary";
        let colors = colors
            .iter()
            .enumerate()
            .map(|(i, c)| color(l, &format!("colors[{i}]"), c))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(aula_mobject::effects::animated_boundary_update(
            total_time,
            cycle_rate,
            dt,
            back_and_forth,
            &colors,
            max_stroke_width,
            draw,
            fade,
            &mobject::of(&growing),
            &mobject::of(&fading),
            &mobject::of(&vmobject),
        ))
    }
    fn traced_path_update(
        points_: Vec<(f64, f64)>,
        p: (f64, f64),
        dissipating_time: Option<f64>,
        time: Option<f64>,
        dt: f64,
    ) -> TracedPathState {
        let (points, time) = aula_mobject::effects::traced_path_update(
            &raw_points(&points_),
            [p.0, p.1],
            dissipating_time,
            time,
            dt,
        );
        TracedPathState { points: points.into_iter().map(point).collect(), time }
    }
    fn field_ranges(x: Option<FieldRange>, y: Option<FieldRange>) -> (Vec<f64>, Vec<f64>) {
        let range = |r: Option<FieldRange>| r.map(|r| (r.lo, r.hi, r.step));
        aula_mobject::motion::field_ranges(range(x), range(y))
    }
    fn vector_field_color(
        value: f64,
        min: f64,
        max: f64,
        colors: Vec<String>,
    ) -> Result<String, Diagnostic> {
        let l = "VectorField";
        let colors = colors
            .iter()
            .enumerate()
            .map(|(i, c)| color(l, &format!("colors[{i}]"), c))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(hex(aula_mobject::motion::vector_field_color(value, min, max, &colors)))
    }
    fn vectorized_rgba_gradient(
        values: Vec<f64>,
        start: f64,
        end: f64,
        colors: Vec<String>,
        opacity: Option<f64>,
    ) -> Result<Vec<(f64, f64, f64, f64)>, Diagnostic> {
        let l = "VectorField";
        let colors = colors
            .iter()
            .enumerate()
            .map(|(i, c)| color(l, &format!("colors[{i}]"), c))
            .collect::<Result<Vec<_>, _>>()?;
        let rgba = aula_mobject::motion::vectorized_rgba_gradient(
            &values,
            start,
            end,
            &colors,
            opacity.unwrap_or(1.0),
        );
        Ok(rgba.into_iter().map(|[r, g, b, a]| (r, g, b, a)).collect())
    }
    fn stream_lines_lag(lag_ratio: Option<f64>, time: f64, count: f64) -> f64 {
        aula_mobject::motion::stream_lines_lag(lag_ratio, time, count)
    }
    fn stream_lines_order(count: u32, randoms: Vec<f64>) -> Vec<u32> {
        aula_mobject::motion::stream_lines_order(count as usize, &randoms)
    }
    fn stream_line_start_time(random: f64, virtual_time: f64, warm_up: bool) -> f64 {
        aula_mobject::motion::stream_line_start_time(random, virtual_time, warm_up)
    }
    fn stream_lines_flow_ratio(time: f64, duration: f64, flow_speed: f64) -> f64 {
        aula_mobject::motion::stream_lines_flow_ratio(time, duration, flow_speed)
    }
    fn passing_flash_bounds(alpha: f64, time_width: f64) -> (f64, f64) {
        let (lo, hi) = aula_mobject::motion::passing_flash_bounds(alpha, time_width);
        (lo, hi)
    }
    fn stream_lines_advance(time: f64, dt: f64, flow_speed: f64, virtual_time: f64) -> f64 {
        aula_mobject::motion::stream_lines_advance(time, dt, flow_speed, virtual_time)
    }
    fn stream_lines_end_settings(virtual_time: f64, flow_speed: f64, time_width: f64) -> f64 {
        aula_mobject::motion::stream_lines_end_settings(virtual_time, flow_speed, time_width)
    }
    fn stream_lines_end_times(t0: f64, virtual_time: f64, flow_speed: f64) -> (f64, f64) {
        aula_mobject::motion::stream_lines_end_times(t0, virtual_time, flow_speed)
    }
    fn stream_lines_end_time(t0: f64, alpha: f64, virtual_time: f64) -> f64 {
        aula_mobject::motion::stream_lines_end_time(t0, alpha, virtual_time)
    }
    fn stream_lines_end_ratio(time: f64, duration: f64, flow_speed: f64) -> f64 {
        aula_mobject::motion::stream_lines_end_ratio(time, duration, flow_speed)
    }
    fn stream_lines(
        field_func: u32,
        x_range: Option<FieldRange>,
        y_range: Option<FieldRange>,
        noise_factor: Option<f64>,
        n_repeats: Option<f64>,
        dt: Option<f64>,
        virtual_time: Option<f64>,
        max_anchors_per_line: Option<f64>,
        padding: Option<f64>,
    ) -> Result<(Vec<StreamLineRecord>, f64), Diagnostic> {
        let n_repeats = n_repeats.unwrap_or(1.0);
        let dt = dt.unwrap_or(0.05);
        let virtual_time = virtual_time.unwrap_or(3.0);
        let max_anchors_per_line = max_anchors_per_line.unwrap_or(100.0);
        let padding = padding.unwrap_or(3.0);
        let cb = Callback(field_func);
        let range = |r: Option<FieldRange>| r.map(|r| (r.lo, r.hi, r.step));
        run(|| {
            let lines = aula_mobject::motion::stream_lines(
                |p| match bindings::aula::engine::host::call_point(cb.id(), point(p)) {
                    Some((x, y)) => [x, y],
                    None => {
                        threw();
                        [0.0, 0.0]
                    }
                },
                range(x_range),
                range(y_range),
                noise_factor,
                n_repeats,
                dt,
                virtual_time,
                max_anchors_per_line,
                padding,
            );
            let records: Vec<StreamLineRecord> = lines
                .into_iter()
                .map(|l| StreamLineRecord {
                    anchors: l.anchors.into_iter().map(point).collect(),
                    middle: point(l.middle),
                    duration: l.duration,
                })
                .collect();
            Ok((records, virtual_time))
        })
    }

    // text rules
    fn script_markdown(
        title: String,
        texts: Vec<bindings::aula::engine::types::ChapterText>,
    ) -> String {
        text::script_markdown(title, texts)
    }
    fn video_markdown(
        title: String,
        texts: Vec<bindings::aula::engine::types::ChapterText>,
        notice: Option<String>,
    ) -> String {
        text::video_markdown(title, texts, notice)
    }
    fn paragraph_texts(text: bindings::aula::engine::types::ChapterText) -> Vec<String> {
        convert::chapter_text(text).paragraphs.iter().map(|p| p.text()).collect()
    }
    fn narration_script(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        title: Vec<bindings::exports::aula::engine::engine::SayPart>,
        lexicon: Vec<bindings::exports::aula::engine::engine::LexiconEntry>,
        texts: Vec<bindings::aula::engine::types::ChapterText>,
        paragraph_pause: f64,
        sentence_pause: f64,
    ) -> Result<Vec<Vec<bindings::exports::aula::engine::engine::ScriptCue>>, Diagnostic> {
        let pauses = aula_script::narration::Pauses {
            paragraphs: paragraph_pause,
            sentences: sentence_pause,
        };
        text::narration_script(
            title,
            lexicon,
            texts,
            pauses,
            crate::lexicon::FrontEnd::of(language.into()),
        )
    }
    fn chapter_narration(
        cues: Vec<bindings::exports::aula::engine::engine::ScriptCue>,
        spoken: Vec<bindings::exports::aula::engine::engine::SpokenCue>,
        sample_rate: f64,
    ) -> Result<bindings::exports::aula::engine::engine::Narration, Diagnostic> {
        text::chapter_narration(cues, spoken, sample_rate)
    }
    fn check(
        language: bindings::aula::engine::types::NarrationLanguage,
        t: bindings::aula::engine::types::ChapterText,
    ) -> Vec<Diagnostic> {
        text::check(t, crate::lexicon::FrontEnd::of(language.into()))
    }
    fn timeline(
        narration: Option<bindings::exports::aula::engine::engine::Narration>,
        t: bindings::aula::engine::types::ChapterText,
        starts: Vec<u32>,
    ) -> Vec<bindings::exports::aula::engine::engine::TimelineEntry> {
        text::timeline(narration, t, starts)
    }
    fn video_pace(
        chapters: Vec<bindings::exports::aula::engine::engine::Pace>,
    ) -> bindings::exports::aula::engine::engine::Pace {
        let paces: Vec<aula_stage::Pace> = chapters.iter().map(convert::engine_pace).collect();
        convert::pace_record(&aula_stage::Pace::video(&paces))
    }
    fn paragraph_frames(
        narration: bindings::exports::aula::engine::engine::Narration,
        t: bindings::aula::engine::types::ChapterText,
    ) -> Vec<u32> {
        text::paragraph_frames(narration, t)
    }
    fn estimate_narration(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        cues: Vec<bindings::exports::aula::engine::engine::ScriptCue>,
    ) -> bindings::exports::aula::engine::engine::Narration {
        text::estimate_narration(cues, crate::lexicon::FrontEnd::of(language.into()))
    }
    fn words(text: String) -> Vec<String> {
        text::words(&text)
    }
    fn paragraph_at(t: bindings::aula::engine::types::ChapterText, line: u32) -> Option<u32> {
        convert::chapter_text(t).paragraph_at(line).map(|i| i as u32)
    }
    fn render_diagnostic(d: Diagnostic) -> String {
        convert::from_wit(d).render()
    }
    fn render_diagnostics(findings: Vec<Diagnostic>) -> String {
        check::render_diagnostics_text(&findings)
    }
    fn thrown_diagnostic(
        chain: Vec<bindings::exports::aula::engine::engine::Thrown>,
        chapter_file: String,
    ) -> Diagnostic {
        let frame = |f: &bindings::aula::engine::types::Frame| aula_diagnostic::Frame {
            function: f.function.clone(),
            location: convert::place(&f.location),
        };
        let chain: Vec<aula_diagnostic::thrown::Thrown> = chain
            .into_iter()
            .map(|t| aula_diagnostic::thrown::Thrown {
                error: t.error,
                name: t.name,
                message: t.message,
                hint: t.hint,
                frames: t.frames.iter().map(frame).collect(),
                place: t.place.as_ref().map(convert::place),
                own: t.diagnostic.map(convert::from_wit),
                defined: t.defined.as_ref().map(convert::place),
            })
            .collect();
        convert::diagnostic(&aula_diagnostic::thrown::thrown_diagnostic(&chain, &chapter_file))
    }
    fn stack_frames(stack: String) -> Vec<bindings::aula::engine::types::Frame> {
        aula_diagnostic::thrown::stack_frames(&stack)
            .iter()
            .map(|f| bindings::aula::engine::types::Frame {
                function: f.function.clone(),
                location: convert::location(&f.location),
            })
            .collect()
    }
    fn syntax_place(stack: String) -> Option<bindings::aula::engine::types::Location> {
        aula_diagnostic::thrown::syntax_place(&stack).as_ref().map(convert::location)
    }
    fn ends_sentence(text: String) -> bool {
        aula_script::sentences::ends_sentence(&text)
    }
    fn video_check(
        chapters: Vec<bindings::exports::aula::engine::engine::CheckedChapter>,
        options: bindings::exports::aula::engine::engine::CheckOptions,
    ) -> Result<bindings::exports::aula::engine::engine::CheckedVideo, Diagnostic> {
        check::video_check(chapters, options)
    }
    fn check_findings(v: bindings::exports::aula::engine::engine::CheckedVideo) -> Vec<Diagnostic> {
        check::findings(&v)
    }
    fn static_chapters(
        graph: bindings::exports::aula::engine::engine::BundleGraph,
        videos: Vec<bindings::exports::aula::engine::engine::BundleVideo>,
    ) -> Vec<Vec<Diagnostic>> {
        parts::static_chapters(&graph, &videos)
    }
    fn repository_warnings(
        graph: bindings::exports::aula::engine::engine::BundleGraph,
        videos: Vec<bindings::exports::aula::engine::engine::BundleVideo>,
        info: bindings::exports::aula::engine::engine::RepositoryInfo,
    ) -> Vec<Diagnostic> {
        parts::repository_warnings(&graph, &videos, &info)
    }
    fn part_findings(
        parts: Vec<Diagnostic>,
        module: Vec<Diagnostic>,
        scene: Vec<Diagnostic>,
        tree_root: String,
        host_repository: String,
        folder: String,
    ) -> Vec<Diagnostic> {
        self::parts::part_findings(parts, module, scene, &tree_root, &host_repository, &folder)
    }
    fn order_check(
        video: Vec<Diagnostic>,
        title_card: bindings::exports::aula::engine::engine::ChapterFindings,
        chapters: Vec<bindings::exports::aula::engine::engine::CheckedChapter>,
    ) -> bindings::exports::aula::engine::engine::OrderChecked {
        check::order_check(video, title_card, chapters)
    }
    fn cue_no_spoken(
        cue: bindings::exports::aula::engine::engine::ScriptCue,
        chapter: u32,
    ) -> Diagnostic {
        check::cue_no_spoken(&cue, chapter)
    }
    fn check_report(report: bindings::exports::aula::engine::engine::CheckReportInput) -> String {
        check::check_report(
            &report.label,
            &report.videos,
            report.skipped,
            &report.series,
            report.site,
        )
    }
    fn word_notes(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        script: Vec<Vec<bindings::exports::aula::engine::engine::ScriptCue>>,
        scope: Option<Vec<u32>>,
        unclear: Vec<Vec<Vec<bindings::exports::aula::engine::engine::UnclearWord>>>,
    ) -> Vec<bindings::exports::aula::engine::engine::WordNote> {
        check::check_notes(language, script, scope, unclear)
    }
    fn check_json(v: bindings::exports::aula::engine::engine::CheckedVideo) -> String {
        check::check_json(&v)
    }
    fn check_error_json(name: String, findings: Vec<Diagnostic>) -> String {
        check::check_error_json(name, findings)
    }
    fn check_snapshot(
        aula: String,
        videos: Vec<bindings::exports::aula::engine::engine::SnapshotVideo>,
    ) -> String {
        check::snapshot(&aula, &videos)
    }
    fn diff_snapshots(base: Option<String>, head: String) -> Result<String, Diagnostic> {
        aula_site::snapshot::diff_snapshots(base.as_deref(), &head)
            .map_err(|error| convert::diagnostic(&error))
    }
    fn timeline_text(v: bindings::exports::aula::engine::engine::CheckedVideo) -> String {
        check::timeline_text(&v)
    }
    fn timeline_json(v: bindings::exports::aula::engine::engine::CheckedVideo) -> String {
        check::timeline_json(&v)
    }
    fn count_line(name: String, errors: u32, warnings: u32, open_moves: u32, notes: u32) -> String {
        check::count_line(&name, errors, warnings, open_moves, notes)
    }
    fn phonemize(
        text: String,
        lexicon: Vec<bindings::exports::aula::engine::engine::LexiconEntry>,
    ) -> Result<String, Diagnostic> {
        let british = crate::lexicon::FrontEnd::British;
        let project = crate::lexicon::project(lexicon, british).0;
        text::phonemize(&crate::lexicon::say(&project.apply(&text), british))
    }
    fn load_g2p_data(
        gold: Vec<u8>,
        silver: Vec<u8>,
        spacy: Vec<u8>,
        tagger: Vec<u8>,
        symbols: Vec<u8>,
    ) -> Result<(), Diagnostic> {
        text::load_g2p_data(gold, silver, spacy, tagger, symbols)
    }
    fn load_tagger(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        spacy: Vec<u8>,
        tagger: Vec<u8>,
        labels: Vec<u8>,
        symbols: Vec<u8>,
    ) -> Result<(), Diagnostic> {
        text::load_tagger(language.into(), spacy, tagger, labels, symbols)
    }
    fn check_title(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        at: bindings::aula::engine::types::Location,
        parts: Vec<bindings::exports::aula::engine::engine::SayPart>,
    ) -> Vec<Diagnostic> {
        text::check_title(
            crate::convert::place(&at),
            parts,
            crate::lexicon::FrontEnd::of(language.into()),
        )
    }
    fn unclear_words(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        words: Vec<String>,
    ) -> Result<Vec<bindings::exports::aula::engine::engine::UnclearWord>, Diagnostic> {
        text::unclear_words(&words, crate::lexicon::FrontEnd::of(language.into()))
    }
    fn unclear_words_from(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        words: Vec<String>,
        unknowns: Vec<String>,
        alone_phonemes: Vec<String>,
    ) -> Result<Vec<bindings::exports::aula::engine::engine::UnclearWord>, Diagnostic> {
        let front_end = crate::lexicon::FrontEnd::of(language.into());
        text::unclear_words_from(&words, &unknowns, Some(&alone_phonemes), front_end)
    }
    fn misaki(text: String) -> Result<String, Diagnostic> {
        text::phonemize(&text)
    }
    fn update_notice(
        command: String,
        file: String,
        installed: String,
    ) -> Result<Option<String>, Diagnostic> {
        update::notice(&command, &file, &installed)
    }
    fn update_due(file: String, now: f64) -> bool {
        update::due(&file, now)
    }
    fn keep_latest(file: String, now: f64, latest: String) -> Result<(), Diagnostic> {
        update::keep_latest(&file, now, &latest)
    }
    fn plan_command(command: String) -> CommandPlan {
        command::plan_command(&command)
    }
    fn tokens_language(
        language: Option<String>,
        video: Option<String>,
    ) -> Result<Option<bindings::aula::engine::types::NarrationLanguage>, Diagnostic> {
        command::tokens_language(language, video)
    }
    fn one_version(
        cli: String,
        aula: Option<String>,
        method: Option<String>,
    ) -> Option<Diagnostic> {
        command::one_version(&cli, aula.as_deref(), method.as_deref())
    }
    fn package_path(path: String) -> Option<PackageParts> {
        command::package_path(&path)
    }
    fn host_file_name(repository: String, file: String, glue: Vec<String>) -> HostName {
        command::host_file_name(&repository, &file, &glue)
    }
}

/// The Mobject that `call-redraw` handed back (an empty group when it threw).
pub(crate) fn redrawn() -> Mob {
    REDRAWN.with(|r| r.borrow_mut().take()).unwrap_or_else(|| Mob::group([]))
}

/// The diagnostic of a font error of the captions.
pub(crate) fn caption_error(e: aula_mobject::text::FontError) -> Diagnostic {
    convert::err_code(format!("caption: {e}"), Some(&e.hint()), e.code())
}
