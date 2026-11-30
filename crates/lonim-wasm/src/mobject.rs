//! The `mobject` and `value-tracker` resources, text, `always-redraw`, the arrow options
//! and the constants.

use std::any::Any;
use std::rc::Rc;

use lonim_core::color::{BLACK, WHITE, YELLOW};
use lonim_core::mobject::Component;
use lonim_core::shapes::ArrowOpts;
use lonim_core::{Kind, Mob, P, motion};
use lonim_engine::theme;

use crate::bindings::exports::lonim::engine::engine::{
    Animation, ArrowOptions, EngineConstants, Glyph, GuestMobject, GuestTracker, Mobject,
    MobjectBorrow,
};
use crate::bindings::lonim::engine::host;
use crate::bindings::lonim::engine::types::Diagnostic;
use crate::{AnimationRes, Callback, color, err, hex, num, pt, run, threw};

/// An owned `mobject` handle.
pub(crate) type Handle = Mobject;
/// A borrowed `mobject`.
pub(crate) type Borrow<'a> = MobjectBorrow<'a>;
/// An owned `animation` handle.
pub(crate) type AnimHandle = Animation;

/// A shared handle to one node.
pub struct MobjectRes(pub(crate) Mob);

/// A new handle of `m`.
pub(crate) fn wrap(m: Mob) -> Handle {
    Mobject::new(MobjectRes(m))
}

/// The node of a borrowed handle.
pub(crate) fn of(b: &Borrow<'_>) -> Mob {
    b.get::<MobjectRes>().0.clone()
}

fn point(p: P) -> (f64, f64) {
    (p[0], p[1])
}

/// House-font text (the theme's label).
pub(crate) fn text(
    content: String,
    size: f64,
    c: String,
    bold: bool,
) -> Result<Handle, Diagnostic> {
    let size = num("Text", "fontSize", size)?;
    let c = color("Text", "color", &c)?;
    Ok(wrap(theme::label(&content, size, c, bold)))
}

/// A formula from glyph paths (`m.MathTex`, `m.Tex`).
pub(crate) fn tex(name: String, parts: Vec<Vec<Glyph>>, c: String) -> Result<Handle, Diagnostic> {
    let c = color(&name, "color", &c)?;
    let mut paths = Vec::with_capacity(parts.len());
    for (i, glyphs) in parts.into_iter().enumerate() {
        let mut part = Vec::with_capacity(glyphs.len());
        for (j, g) in glyphs.into_iter().enumerate() {
            let (a, b, cc, d, e, f) = g.transform;
            let m = [a, b, cc, d, e, f];
            if m.iter().any(|x| !x.is_finite()) {
                return Err(err(
                    "E-JS-ARGUMENT",
                    format!(
                        "{name}: the map of glyph {j} of part {i} has a number that is not finite"
                    ),
                    None,
                ));
            }
            let path = lonim_core::svg::svg_path(&g.d, &m).map_err(|e| {
                err(
                    "E-JS-ARGUMENT",
                    format!("{name}: the path of glyph {j} of part {i}: {e}"),
                    None,
                )
            })?;
            part.push(path);
        }
        paths.push(part);
    }
    Ok(wrap(lonim_core::svg::tex(paths, c, intern(name))))
}

/// `always_redraw` with a JS make function.
pub(crate) fn always_redraw(make: u32) -> Mob {
    let cb = Callback(make);
    motion::always_redraw(move || {
        if !host::call_redraw(cb.id()) {
            threw();
        }
        crate::redrawn()
    })
}

/// Arrow options with checked values.
pub(crate) fn arrow_options(l: &str, o: ArrowOptions) -> Result<ArrowOpts, Diagnostic> {
    Ok(ArrowOpts {
        color: color(l, "color", &o.color)?,
        stroke_width: num(l, "strokeWidth", o.stroke_width)?,
        buff: num(l, "buff", o.buff)?,
        tip_length: num(l, "tipLength", o.tip_length)?,
        max_tip_length_to_length_ratio: num(
            l,
            "maxTipLengthToLengthRatio",
            o.max_tip_length_to_length_ratio,
        )?,
        max_stroke_width_to_length_ratio: num(
            l,
            "maxStrokeWidthToLengthRatio",
            o.max_stroke_width_to_length_ratio,
        )?,
    })
}

/// Directions, frame size and the engine's colours.
pub(crate) fn constants() -> EngineConstants {
    use lonim_core::{DL, DOWN, DR, FRAME_HEIGHT, FRAME_WIDTH, LEFT, ORIGIN, RIGHT, UL, UP, UR};
    EngineConstants {
        origin: point(ORIGIN),
        up: point(UP),
        down: point(DOWN),
        left: point(LEFT),
        right: point(RIGHT),
        ul: point(UL),
        ur: point(UR),
        dl: point(DL),
        dr: point(DR),
        frame_width: FRAME_WIDTH,
        frame_height: FRAME_HEIGHT,
        white: hex(WHITE),
        black: hex(BLACK),
        yellow: hex(YELLOW),
    }
}

/// JS hooks of a component: the still check and the refit.
struct JsComponent {
    check: Option<Rc<Callback>>,
    refit: Option<Rc<Callback>>,
}

impl Component for JsComponent {
    fn still_problem(&self) -> Option<String> {
        let cb = self.check.as_ref()?;
        match host::call_check(cb.id()) {
            host::CheckResult::Fine => None,
            host::CheckResult::Problem(p) => Some(p),
            host::CheckResult::Threw => {
                threw();
                None
            }
        }
    }
    fn as_any(&self) -> &dyn Any {
        self
    }
    fn refit(&self, scale: f64, old: P, new: P) {
        if let Some(cb) = &self.refit
            && !host::call_refit(cb.id(), scale, point(old), point(new))
        {
            threw();
        }
    }
}

fn hooks(m: &Mob) -> (Option<Rc<Callback>>, Option<Rc<Callback>>) {
    m.component()
        .and_then(|c| {
            c.as_any().downcast_ref::<JsComponent>().map(|j| (j.check.clone(), j.refit.clone()))
        })
        .unwrap_or((None, None))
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
}

impl GuestMobject for MobjectRes {
    fn children(&self) -> Vec<Handle> {
        self.m().children().into_iter().map(wrap).collect()
    }
    fn add(&self, m: Borrow<'_>) -> Result<(), Diagnostic> {
        self.m().add(&of(&m));
        Ok(())
    }
    fn remove(&self, m: Borrow<'_>) -> Result<(), Diagnostic> {
        self.m().remove(&of(&m));
        Ok(())
    }
    fn family(&self) -> Vec<Handle> {
        self.m().family().into_iter().map(wrap).collect()
    }
    fn contains(&self, m: Borrow<'_>) -> bool {
        self.m().contains(&of(&m))
    }
    fn has_points(&self) -> bool {
        self.m().has_points()
    }
    fn id(&self) -> u32 {
        self.m().id() as u32
    }
    fn copy(&self) -> Handle {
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
        Ok(point(self.m().start()))
    }
    fn end(&self) -> Result<(f64, f64), Diagnostic> {
        Ok(point(self.m().end()))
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
        Ok(point(self.m().point_from_proportion(num(
            label!("pointFromProportion"),
            "alpha",
            alpha,
        )?)))
    }
    fn apply_points(&self, f: u32) -> Result<(), Diagnostic> {
        let cb = Callback(f);
        run(|| {
            self.m().apply_points(|p| match host::call_point(cb.id(), point(p)) {
                Some((x, y)) => [x, y],
                None => {
                    threw();
                    p
                }
            });
            Ok(())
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
            return Err(err(
                "E-JS-ARGUMENT",
                format!("{l}: dim must be 0 (x) or 1 (y); got the number {dim}"),
                None,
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
    fn fit_width(&self, w: f64) -> Result<(), Diagnostic> {
        self.m().fit_width(num(label!("fitWidth"), "width", w)?);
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
    fn move_to_mobject(&self, other: Borrow<'_>) -> Result<(), Diagnostic> {
        self.m().move_to_mob(&of(&other));
        Ok(())
    }
    fn move_to_aligned(&self, p: (f64, f64), edge: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("moveTo");
        self.m().move_to_aligned(pt(l, "pointOrMobject", p)?, pt(l, "alignedEdge", edge)?);
        Ok(())
    }
    fn next_to(&self, other: Borrow<'_>, d: (f64, f64), buff: f64) -> Result<(), Diagnostic> {
        let l = label!("nextTo");
        self.m().next_to(&of(&other), pt(l, "direction", d)?, num(l, "buff", buff)?);
        Ok(())
    }
    fn next_to_point(&self, p: (f64, f64), d: (f64, f64), buff: f64) -> Result<(), Diagnostic> {
        let l = label!("nextTo");
        self.m().next_to_point(
            pt(l, "mobjectOrPoint", p)?,
            pt(l, "direction", d)?,
            num(l, "buff", buff)?,
        );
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
    fn align_to(&self, other: Borrow<'_>, d: (f64, f64)) -> Result<(), Diagnostic> {
        self.m().align_to(&of(&other), pt(label!("alignTo"), "direction", d)?);
        Ok(())
    }
    fn replace(&self, other: Borrow<'_>, dim: u32, stretch: bool) -> Result<(), Diagnostic> {
        let other = of(&other);
        if stretch {
            self.m().replace_stretched(&other);
        } else {
            match dim {
                0 => self.m().scale_to_fit_width(other.width()),
                1 => self.m().scale_to_fit_height(other.height()),
                _ => {
                    return Err(err(
                        "E-JS-ARGUMENT",
                        format!(
                            "{}: dimToMatch must be 0 (x) or 1 (y); got the number {dim}",
                            label!("replace")
                        ),
                        None,
                    ));
                }
            };
            self.m().move_to_mob(&other);
        }
        Ok(())
    }
    fn put_start_and_end_on(&self, s: (f64, f64), e: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("putStartAndEndOn");
        self.m().put_start_and_end_on(pt(l, "start", s)?, pt(l, "end", e)?);
        Ok(())
    }
    fn arrange(&self, d: (f64, f64), buff: f64) -> Result<(), Diagnostic> {
        let l = label!("arrange");
        self.m().arrange(pt(l, "direction", d)?, num(l, "buff", buff)?);
        Ok(())
    }
    fn arrange_in_grid(&self, rows: u32, cols: u32, buff: f64) -> Result<(), Diagnostic> {
        self.m().arrange_in_grid(
            rows as usize,
            cols as usize,
            num(label!("arrangeInGrid"), "buff", buff)?,
        );
        Ok(())
    }
    fn set_fill(&self, c: Option<String>, opacity: Option<f64>) -> Result<(), Diagnostic> {
        let l = label!("setFill");
        let c = c.map(|c| color(l, "color", &c)).transpose()?;
        let opacity = opacity.map(|o| num(l, "opacity", o)).transpose()?;
        self.m().set_fill_parts(c, opacity);
        Ok(())
    }
    fn set_stroke(
        &self,
        c: Option<String>,
        width: Option<f64>,
        opacity: Option<f64>,
    ) -> Result<(), Diagnostic> {
        let l = label!("setStroke");
        let c = c.map(|c| color(l, "color", &c)).transpose()?;
        let width = width.map(|w| num(l, "width", w)).transpose()?;
        let opacity = opacity.map(|o| num(l, "opacity", o)).transpose()?;
        self.m().set_stroke_parts(c, width, opacity);
        Ok(())
    }
    fn set_color(&self, c: String) -> Result<(), Diagnostic> {
        self.m().set_color(color(label!("setColor"), "color", &c)?);
        Ok(())
    }
    fn set_opacity(&self, o: f64) -> Result<(), Diagnostic> {
        self.m().set_opacity(num(label!("setOpacity"), "opacity", o)?);
        Ok(())
    }
    fn fade(&self, d: f64) -> Result<(), Diagnostic> {
        self.m().fade(num(label!("fade"), "darkness", d)?);
        Ok(())
    }
    fn fill_opacity(&self) -> f64 {
        self.m().fill_opacity()
    }
    fn drawn_fill_opacity(&self) -> f64 {
        self.m().drawn_fill_opacity()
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
    fn become_points_of(&self, other: Borrow<'_>) -> Result<(), Diagnostic> {
        self.m().become_points_of(&of(&other));
        Ok(())
    }
    fn become_copy_of(&self, other: Borrow<'_>) -> Result<(), Diagnostic> {
        self.m().become_copy_of(&of(&other));
        Ok(())
    }
    fn take_path(&self, other: Borrow<'_>) {
        let path = of(&other).node().path.clone();
        self.m().node_mut().path = path;
    }
    fn kind(&self) -> String {
        match self.m().kind() {
            Kind::Group => "group",
            Kind::Shape => "shape",
            Kind::Text(_) => "text",
            Kind::Arrow => "arrow",
        }
        .to_string()
    }
    fn is_text(&self) -> bool {
        self.m().is_text()
    }
    fn is_arrow(&self) -> bool {
        self.m().is_arrow()
    }
    fn text(&self) -> String {
        self.m().text()
    }
    fn font_size(&self) -> f64 {
        self.m().font_size()
    }
    fn class_name(&self) -> String {
        self.m().class_name().to_string()
    }
    fn named(&self, name: String) {
        self.m().named(intern(name));
    }
    fn mark_exempt(&self) {
        self.m().mark_exempt();
    }
    fn mark_dim_ok(&self) {
        self.m().mark_dim_ok();
    }
    fn mark_node(&self, on: bool) {
        self.m().mark_node(on);
    }
    fn mark_strike(&self) {
        self.m().mark_strike();
    }
    fn add_updater(&self, f: u32, call_now: bool) -> Result<(), Diagnostic> {
        let cb = Callback(f);
        let updater = move |_: &Mob, dt: f64| {
            if !host::call_updater(cb.id(), dt) {
                threw();
            }
        };
        run(|| {
            if call_now {
                self.m().add_updater(updater);
            } else {
                self.m().push_updater(updater);
            }
            Ok(())
        })
    }
    fn clear_updaters(&self) {
        self.m().clear_updaters();
    }
    fn has_updaters(&self) -> bool {
        self.m().has_updaters()
    }
    fn update(&self, dt: f64) -> Result<(), Diagnostic> {
        let dt = num(label!("update"), "dt", dt)?;
        run(|| {
            self.m().update(dt);
            Ok(())
        })
    }
    fn suspend_updating(&self) {
        self.m().suspend_updating();
    }
    fn resume_updating(&self) {
        self.m().resume_updating();
    }
    fn set_check(&self, f: u32) {
        let (_, refit) = hooks(self.m());
        self.m().set_component(Rc::new(JsComponent { check: Some(Rc::new(Callback(f))), refit }));
    }
    fn set_refit(&self, f: u32) {
        let (check, _) = hooks(self.m());
        self.m().set_component(Rc::new(JsComponent { check, refit: Some(Rc::new(Callback(f))) }));
    }
    fn refit(&self, scale: f64, old: (f64, f64), new: (f64, f64)) -> Result<(), Diagnostic> {
        let l = label!("refit");
        let (scale, old, new) =
            (num(l, "scale", scale)?, pt(l, "oldCenter", old)?, pt(l, "newCenter", new)?);
        run(|| {
            if let Some(c) = self.m().component() {
                c.refit(scale, old, new);
            }
            Ok(())
        })
    }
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

impl GuestTracker for TrackerRes {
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
    fn animate_to(&self, v: f64) -> Result<AnimHandle, Diagnostic> {
        Ok(AnimationRes::handle(self.0.animate_to(num(
            "ValueTracker.animate.setValue",
            "value",
            v,
        )?)))
    }
    fn animate_by(&self, d: f64) -> Result<AnimHandle, Diagnostic> {
        Ok(AnimationRes::handle(self.0.animate_by(num(
            "ValueTracker.animate.incrementValue",
            "delta",
            d,
        )?)))
    }
}
