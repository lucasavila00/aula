//! The `scene` resource: one section on the narration clock, recorded as Lottie.

use std::cell::{RefCell, RefMut};
use std::rc::Rc;

use lonim_core::Mob;
use lonim_engine::{Chapter, Meta, Options, Paragraph, Play, Scene, theme};
use lonim_lottie::{Recorder, Recording};

use crate::bindings::exports::lonim::engine::engine::{
    AnimationBorrow, GuestScene, MobjectBorrow, Theme,
};
use crate::bindings::lonim::engine::types::{Diagnostic, Location, SectionText};
use crate::convert::{diagnostic, place, section_text, wit_text};
use crate::mobject::{Handle, of, wrap};
use crate::{color, err, num, run, take_all};

/// One section being built.
pub struct SceneRes {
    scene: RefCell<Scene>,
    recording: Rc<RefCell<Recording>>,
    name: String,
    fps: f64,
}

impl SceneRes {
    /// The scene, unless a callback of one of its own rows is running.
    fn scene(&self, call: &str) -> Result<RefMut<'_, Scene>, Diagnostic> {
        self.scene.try_borrow_mut().map_err(|_| {
            err(
                "E-SCENE-REENTRANT",
                format!("s.{call}: called from inside an updater or an animation function"),
                Some("scene rows run in the scene function, not in callbacks"),
            )
        })
    }

    /// Runs row `call` on the scene; an engine rule it breaks is the error.
    fn row(
        &self,
        call: &str,
        f: impl FnOnce(&mut Scene) -> Result<(), lonim_diagnostic::Diagnostic>,
    ) -> Result<(), Diagnostic> {
        run(|| {
            let mut s = self.scene(call)?;
            f(&mut s).map_err(|d| diagnostic(&d))
        })
    }
}

fn seconds(
    label: &str,
    param: &str,
    x: f64,
    least: f64,
    expected: &str,
) -> Result<f64, Diagnostic> {
    let x = num(label, param, x)?;
    if x < least || (least > 0.0 && x <= 0.0) {
        return Err(err(
            "E-JS-ARGUMENT",
            format!("{label}: {param} must be {expected}; got the number {}", crate::js_number(x)),
            None,
        ));
    }
    Ok(x)
}

/// The engine form of a workspace theme, with checked values.
fn theme(t: Theme) -> Result<theme::Theme, Diagnostic> {
    let l = "theme";
    Ok(theme::Theme {
        background: color(l, "background", &t.background)?,
        heading: color(l, "heading", &t.heading)?,
        accent: color(l, "accent", &t.accent)?,
        docked: color(l, "docked", &t.docked)?,
        heading_size: num(l, "headingSize", t.heading_size)?,
        kicker_size: num(l, "kickerSize", t.kicker_size)?,
        docked_size: num(l, "dockedSize", t.docked_size)?,
        number_size: num(l, "numberSize", t.number_size)?,
    })
}

impl GuestScene for SceneRes {
    fn text_pass(
        section: u32,
        count: u32,
        t: Theme,
    ) -> Result<crate::bindings::exports::lonim::engine::engine::Scene, Diagnostic> {
        Ok(crate::bindings::exports::lonim::engine::engine::Scene::new(SceneRes {
            scene: RefCell::new(Scene::text_pass(section as usize, count as usize, theme(t)?)),
            recording: Rc::default(),
            name: String::new(),
            fps: lonim_lottie::FPS,
        }))
    }

    fn render(
        meta: String,
        t: Theme,
        section: u32,
        name: String,
        fps: f64,
        lint: bool,
        cues: Option<String>,
        text: Option<SectionText>,
    ) -> Result<crate::bindings::exports::lonim::engine::engine::Scene, Diagnostic> {
        let meta = Meta::parse(&meta).map_err(|e| {
            err(
                "E-NARRATION-PARSE",
                format!("narration.meta.json: {e}"),
                Some("run `lonim narrate <project>` again"),
            )
        })?;
        let index = section as usize;
        if meta.sections.get(index).is_none() {
            return Err(err(
                "E-NARRATION-MISSING",
                format!(
                    "the narration has {} sections; {name} is section {index}",
                    meta.sections.len()
                ),
                Some("run `lonim narrate <project>`"),
            ));
        }
        let fps = num("render", "fps", fps)?;
        let recording = Rc::new(RefCell::new(Recording::default()));
        let options = Options { fps, lint, cues, text: text.map(section_text) };
        let sink = Box::new(Recorder(recording.clone()));
        let scene =
            Scene::new(&meta, index, theme(t)?, options, Some(sink)).map_err(|d| diagnostic(&d))?;
        Ok(crate::bindings::exports::lonim::engine::engine::Scene::new(SceneRes {
            scene: RefCell::new(scene),
            recording,
            name,
            fps,
        }))
    }

    fn title_card(&self) -> Result<(), Diagnostic> {
        self.row("titleCard", |s| {
            s.title_card();
            Ok(())
        })
    }

    fn chapter(&self, at: Location, heading: String, metaphor: String) -> Result<(), Diagnostic> {
        self.row("chapter", |s| {
            s.chapter(&place(&at), Chapter { heading: &heading, metaphor: &metaphor });
            Ok(())
        })
    }

    fn paragraph(
        &self,
        at: Location,
        sources: Vec<String>,
        mechanism: String,
        labels: Vec<String>,
    ) -> Result<(), Diagnostic> {
        let sources: Vec<&str> = sources.iter().map(String::as_str).collect();
        let labels: Vec<&str> = labels.iter().map(String::as_str).collect();
        self.row("paragraph", |s| {
            s.paragraph(
                &place(&at),
                Paragraph { sources: &sources, mechanism: &mechanism, labels: &labels },
            )
        })
    }

    fn say(&self, at: Location, text: String) -> Result<(), Diagnostic> {
        self.row("say", |s| s.say(&place(&at), &text))
    }

    fn show(&self, at: Location, note: String) -> Result<(), Diagnostic> {
        self.row("show", |s| s.show(&place(&at), &note))
    }

    fn todo(&self, at: Location, note: String) -> Result<(), Diagnostic> {
        self.row("todo", |s| s.todo(&place(&at), &note))
    }

    fn play(
        &self,
        at: Location,
        anims: Vec<AnimationBorrow<'_>>,
        run_time: f64,
    ) -> Result<(), Diagnostic> {
        let run_time =
            seconds("s.play", "runTime", run_time, f64::MIN_POSITIVE, "a number of seconds > 0")?;
        let anims = take_all("s.play", &anims)?;
        self.row("play", |s| {
            s.play(&place(&at), Play { anims, run_time });
            Ok(())
        })
    }

    fn add(&self, m: MobjectBorrow<'_>) -> Result<(), Diagnostic> {
        let m = of(&m);
        self.row("add", |s| {
            s.add(&m);
            Ok(())
        })
    }

    fn remove(&self, m: MobjectBorrow<'_>) -> Result<(), Diagnostic> {
        let m = of(&m);
        self.row("remove", |s| {
            s.remove(&m);
            Ok(())
        })
    }

    fn wait(&self, at: Location, duration: f64) -> Result<(), Diagnostic> {
        let duration = seconds("s.wait", "duration", duration, 0.0, "a number of seconds >= 0")?;
        self.row("wait", |s| {
            s.hold(&place(&at), duration);
            Ok(())
        })
    }

    fn fade_all(&self, at: Location, keep: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let keep: Vec<Mob> = keep.iter().map(of).collect();
        let keep: Vec<&Mob> = keep.iter().collect();
        self.row("fadeAll", |s| {
            s.clear(&place(&at), &keep);
            Ok(())
        })
    }

    fn canvas(&self) -> Result<Handle, Diagnostic> {
        Ok(wrap(self.scene("canvas")?.canvas()))
    }

    fn time(&self) -> Result<f64, Diagnostic> {
        Ok(self.scene("time")?.time())
    }

    fn finish(&self) -> Result<(), Diagnostic> {
        self.row("finish", Scene::finish)
    }

    fn text(&self) -> SectionText {
        wit_text(self.scene.borrow().text())
    }

    fn problems(&self) -> Vec<Diagnostic> {
        self.scene.borrow().problems().iter().map(diagnostic).collect()
    }

    fn report(&self) -> Vec<Diagnostic> {
        self.scene.borrow().report().iter().map(diagnostic).collect()
    }

    fn lottie(&self) -> String {
        let bg = self.scene.borrow().background();
        let json = self.recording.borrow().lottie(&self.name, self.fps, [bg.r, bg.g, bg.b]);
        serde_json::to_string(&json).expect("Lottie JSON")
    }

    fn frames(&self) -> u32 {
        self.recording.borrow().frames() as u32
    }

    fn window_start(&self) -> Option<f64> {
        self.scene.borrow().window_start()
    }

    fn section_seconds(&self) -> f64 {
        self.scene.borrow().section_seconds()
    }
}
