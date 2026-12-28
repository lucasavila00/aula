//! The `chapter` resource: one chapter on the narration clock, recorded as a scene.

use std::cell::{RefCell, RefMut};
use std::rc::Rc;

use aula_mobject::Mob;
use aula_mobject::geometry::js_number;
use aula_scene::{Recorder, Recording, Weight};
use aula_stage::{Chapter, Options, Play, Trace};
use serde_json::{Value, json};

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic, Location, Note, SayPart};
use crate::bindings::exports::aula::engine::engine::{
    AnimationHandleBorrow, CameraEffect, CameraEffectChange, ChapterHandle, ClipFile,
    FinishedChapter, GuestChapterHandle, GuestFinishedChapter, LineWeight, MobjectHandle,
    MobjectHandleBorrow, Narration, SceneFile, ScenePicture, SceneWeight, StageFacts, TimedMove,
    TimedParagraph,
};
use crate::convert::{diagnostic, engine_kind, place, say_part, wit_stage, wit_text};
use crate::mobject::{of, wrap};
use crate::{color, num, run, take_all};

/// One chapter being built.
pub(crate) struct ChapterRes {
    inner: RefCell<Chapter>,
    recording: Rc<RefCell<Recording>>,
    trace: Trace,
}

/// A chapter that ended: its results.
pub(crate) struct FinishedRes {
    chapter: Chapter,
    recording: Recording,
    /// The size of the scene of `recording`.
    weight: Weight,
    trace: Trace,
}

/// The trace as JSON: one list of leaves per frame.
fn trace_json(trace: &Trace) -> String {
    let frames: Vec<Vec<Value>> = trace
        .0
        .borrow()
        .iter()
        .map(|leaves| {
            leaves
                .iter()
                .map(|leaf| {
                    json!({
                        "points": leaf.points,
                        "fill": leaf.fill,
                        "fillOpacity": leaf.fill_opacity,
                        "stroke": leaf.stroke,
                        "strokeOpacity": leaf.stroke_opacity,
                        "strokeWidth": leaf.stroke_width,
                        "closed": leaf.closed,
                    })
                })
                .collect()
        })
        .collect();
    serde_json::to_string(&frames).expect("trace JSON")
}

impl ChapterRes {
    /// The chapter, unless one of its own updaters or animation functions is running.
    fn inner(&self, call: &str) -> Result<RefMut<'_, Chapter>, Diagnostic> {
        self.inner.try_borrow_mut().map_err(|_| {
            crate::convert::err_code(
                format!("s.{call}: called from inside an updater or an animation function"),
                Some("an updater or an animation function changes only its objects: call it in the move"),
                "chapter-reentrant",
            )
        })
    }

    /// Runs one call (`call`) on the chapter; an engine rule it breaks is the error.
    fn step(
        &self,
        call: &str,
        f: impl FnOnce(&mut Chapter) -> Result<(), aula_diagnostic::Diagnostic>,
    ) -> Result<(), Diagnostic> {
        run(|| {
            let mut s = self.inner(call)?;
            f(&mut s).map_err(|d| diagnostic(&d))?;
            // A text made with other fonts (outside the run) would show the wrong face.
            match s.mobjects().iter().find_map(Mob::text_of_other_fonts) {
                Some(text) => Err(crate::convert::err_code(
                    format!(
                        "{call}: the text {text:?} was made outside the chapter, before the fonts of the project were set"
                    ),
                    Some(
                        "make the text in the timeline of the chapter, or in a function that the timeline calls",
                    ),
                    "text-outside-chapter",
                )),
                None => Ok(()),
            }
        })
    }
}

pub(crate) fn seconds(
    label: &str,
    param: &str,
    x: f64,
    least: f64,
    expected: &str,
) -> Result<f64, Diagnostic> {
    let x = num(label, param, x)?;
    if x < least || (least > 0.0 && x <= 0.0) {
        return Err(crate::convert::err_code(
            format!("{label}: {param} must be {expected}; got the number {}", js_number(x)),
            None,
            "bad-argument",
        ));
    }
    Ok(x)
}

impl GuestChapterHandle for ChapterRes {
    fn text_pass(chapter: u32, count: u32) -> ChapterHandle {
        ChapterHandle::new(ChapterRes {
            inner: RefCell::new(Chapter::text_pass(chapter as usize, count as usize)),
            recording: Rc::default(),
            trace: Trace::default(),
        })
    }

    fn order_pass(
        chapter: u32,
        count: u32,
        background: crate::bindings::aula::engine::types::Color,
    ) -> Result<ChapterHandle, Diagnostic> {
        Ok(ChapterHandle::new(ChapterRes {
            inner: RefCell::new(Chapter::order_pass(
                chapter as usize,
                count as usize,
                color("theme", "background", &background)?,
            )),
            recording: Rc::default(),
            trace: Trace::default(),
        }))
    }

    fn render(
        narration: Narration,
        background: crate::bindings::aula::engine::types::Color,
        chapter: u32,
        count: u32,
        lint: bool,
        oracle: bool,
    ) -> Result<ChapterHandle, Diagnostic> {
        let narration = crate::convert::narration(narration);
        let recording =
            Rc::new(RefCell::new(if oracle { Recording::oracle() } else { Recording::default() }));
        let options = Options { lint };
        let sink = Box::new(Recorder(recording.clone()));
        let chapter = Chapter::new(
            &narration,
            chapter as usize,
            count as usize,
            color("theme", "background", &background)?,
            options,
            Some(sink),
        );
        Ok(ChapterHandle::new(ChapterRes {
            inner: RefCell::new(chapter),
            recording,
            trace: Trace::default(),
        }))
    }

    fn scene(
        background: crate::bindings::aula::engine::types::Color,
    ) -> Result<ChapterHandle, Diagnostic> {
        let recording = Rc::new(RefCell::new(Recording::default()));
        let sink = Box::new(Recorder(recording.clone()));
        let background = color("theme", "background", &background)?;
        Ok(ChapterHandle::new(ChapterRes {
            inner: RefCell::new(Chapter::scene(background, Some(sink))),
            recording,
            trace: Trace::default(),
        }))
    }

    fn traced(
        background: crate::bindings::aula::engine::types::Color,
    ) -> Result<ChapterHandle, Diagnostic> {
        let trace = Trace::default();
        let background = color("theme", "background", &background)?;
        Ok(ChapterHandle::new(ChapterRes {
            inner: RefCell::new(Chapter::scene(background, Some(Box::new(trace.clone())))),
            recording: Rc::default(),
            trace,
        }))
    }

    fn header(
        &self,
        at: Location,
        heading: Vec<SayPart>,
        metaphor: String,
        ambient_motion: Option<String>,
    ) -> Result<(), Diagnostic> {
        let heading = heading.into_iter().map(say_part).collect();
        self.step("header", |s| {
            s.header_parts(&place(&at), heading, &metaphor, ambient_motion.as_deref());
            Ok(())
        })
    }

    fn paragraph(
        &self,
        at: Location,
        notes: Vec<Note>,
        lead: f64,
        pause: Option<f64>,
    ) -> Result<(), Diagnostic> {
        let notes = notes.into_iter().map(|n| (n.key, n.values)).collect();
        self.step("paragraph", |c| c.paragraph_with_lead(&place(&at), notes, lead, pause))
    }

    fn say(&self, at: Location, parts: Vec<SayPart>) -> Result<(), Diagnostic> {
        let parts = parts.into_iter().map(say_part).collect();
        self.step("say", |c| c.say_parts(&place(&at), parts))
    }

    fn show(&self, at: Location, note: String, timing: Option<String>) -> Result<(), Diagnostic> {
        self.step("show", |c| c.show(&place(&at), &note, timing.as_deref()))
    }

    fn embed(
        &self,
        at: Location,
        note: String,
        path: String,
        image: Option<String>,
        file: Result<ClipFile, String>,
    ) -> Result<(), Diagnostic> {
        let file = file.map(|f| (engine_kind(f.kind), f.seconds));
        self.step("embed", |c| c.embed(&place(&at), &note, &path, image.as_deref(), file))
    }

    fn open(&self, at: Location, note: String, timing: Option<String>) -> Result<(), Diagnostic> {
        self.step("open", |c| c.open(&place(&at), &note, timing.as_deref()))
    }

    fn play(
        &self,
        at: Location,
        anims: Vec<AnimationHandleBorrow<'_>>,
        run_time: Option<f64>,
    ) -> Result<(), Diagnostic> {
        // The engine checks `run_time`, at the line of the call.
        let anims = take_all("s.play", &anims)?;
        self.step("play", |s| s.play(&place(&at), Play { anims, run_time }))
    }

    fn add(&self, m: MobjectHandleBorrow<'_>) -> Result<(), Diagnostic> {
        let m = of(&m);
        self.step("add", |s| {
            s.add(&m);
            Ok(())
        })
    }

    fn remove(&self, m: MobjectHandleBorrow<'_>) -> Result<(), Diagnostic> {
        let m = of(&m);
        self.step("remove", |s| {
            s.remove(&m);
            Ok(())
        })
    }

    fn bring_to_back(&self, ms: Vec<MobjectHandleBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<_> = ms.iter().map(of).collect();
        self.step("bringToBack", |s| {
            s.bring_to_back(&ms);
            Ok(())
        })
    }

    fn wait(&self, at: Location, duration: Option<f64>) -> Result<(), Diagnostic> {
        // The engine checks `duration`, at the line of the call.
        self.step("wait", |s| s.hold(&place(&at), duration))
    }

    fn fade_all(&self, at: Location, keep: Vec<MobjectHandleBorrow<'_>>) -> Result<(), Diagnostic> {
        let keep: Vec<Mob> = keep.iter().map(of).collect();
        let keep: Vec<&Mob> = keep.iter().collect();
        self.step("fadeAll", |s| s.clear(&place(&at), &keep))
    }

    fn mobjects(&self) -> Result<Vec<MobjectHandle>, Diagnostic> {
        Ok(self.inner("mobjects")?.mobjects().into_iter().map(wrap).collect())
    }

    fn clear(&self) -> Result<(), Diagnostic> {
        self.inner("clear")?.clear_stage();
        Ok(())
    }

    fn add_foreground(&self, ms: Vec<MobjectHandleBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<Mob> = ms.iter().map(of).collect();
        self.inner("addForegroundMobjects")?.add_foreground(&ms);
        Ok(())
    }

    fn remove_foreground(&self, ms: Vec<MobjectHandleBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<Mob> = ms.iter().map(of).collect();
        self.inner("removeForegroundMobjects")?.remove_foreground(&ms);
        Ok(())
    }

    fn replace(
        &self,
        old: MobjectHandleBorrow<'_>,
        new: MobjectHandleBorrow<'_>,
    ) -> Result<(), Diagnostic> {
        if self.inner("replace")?.replace(&of(&old), &of(&new)) {
            Ok(())
        } else {
            Err(crate::convert::err_code(
                "s.replace: the old Mobject is not on the stage".to_string(),
                Some("add it with s.add first, or call s.add(newMobject)"),
                "chapter-replace-not-on-stage",
            ))
        }
    }

    fn time(&self) -> Result<f64, Diagnostic> {
        Ok(self.inner("time")?.time())
    }

    fn heading_cue(&self) -> Result<(f64, f64), Diagnostic> {
        self.inner("headingCue")?.heading_cue().ok_or_else(|| {
            crate::convert::err_code(
                "headingCue: the chapter has no narration".to_string(),
                Some("the card runs only when the chapter is drawn"),
                "heading-cue-no-narration",
            )
        })
    }

    fn add_fixed_in_frame(&self, ms: Vec<MobjectHandleBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<Mob> = ms.iter().map(of).collect();
        self.inner("addFixedInFrameMobjects")?
            .add_fixed_in_frame(&ms)
            .map_err(crate::convert::breach)
    }

    fn camera_frame(&self) -> Result<MobjectHandle, Diagnostic> {
        Ok(wrap(self.inner("camera")?.camera_frame()))
    }

    fn set_camera_effect(
        &self,
        effect: CameraEffect,
        change: CameraEffectChange<'_>,
    ) -> Result<(), Diagnostic> {
        let effect = crate::convert::camera_effect(effect);
        let change = crate::convert::camera_effect_change(effect, &change)?;
        self.inner("camera")?.set_camera_effect(effect, change);
        Ok(())
    }

    fn zoomed_frame(&self) -> Result<MobjectHandle, Diagnostic> {
        Ok(wrap(self.inner("zoomedCamera")?.zoomed().frame.clone()))
    }

    fn zoomed_display(&self) -> Result<MobjectHandle, Diagnostic> {
        Ok(wrap(self.inner("zoomedDisplay")?.zoomed().display.clone()))
    }

    fn finish(&self) -> Result<FinishedChapter, Diagnostic> {
        self.step("finish", Chapter::finish)?;
        let chapter = std::mem::replace(&mut *self.inner("finish")?, Chapter::text_pass(0, 1));
        let recording = self.recording.take();
        let bg = chapter.background();
        let weight = recording.weigh([bg.r, bg.g, bg.b]);
        let trace = Trace(Rc::new(RefCell::new(self.trace.0.take())));
        Ok(FinishedChapter::new(FinishedRes { chapter, recording, weight, trace }))
    }

    fn close(&self) {
        // An empty chapter takes the place of this one: the handle stays valid, and holds
        // nothing.
        if let Ok(mut inner) = self.inner.try_borrow_mut() {
            drop(std::mem::replace(&mut *inner, Chapter::text_pass(0, 1)));
        }
        if let Ok(mut recording) = self.recording.try_borrow_mut() {
            *recording = Recording::default();
        }
        self.trace.0.take();
        crate::close_run();
    }

    fn stage(&self) -> StageFacts {
        wit_stage(self.inner.borrow_mut().stage_facts())
    }

    fn near(&self, b: crate::bindings::exports::aula::engine::engine::Rect, gap: f64) -> Vec<u32> {
        let inner = self.inner.borrow();
        inner
            .last_facts()
            .near(&crate::convert::bounds(&b), gap)
            .into_iter()
            .map(|k| k as u32)
            .collect()
    }

    fn text_pairs(&self, gap: f64) -> Vec<(u32, u32)> {
        let inner = self.inner.borrow();
        inner.last_facts().text_pairs(gap).into_iter().map(|(i, j)| (i as u32, j as u32)).collect()
    }

    fn position(&self) -> (u32, u32) {
        let (chapter, count) = self.inner.borrow().position();
        (chapter as u32, count as u32)
    }
}

impl GuestFinishedChapter for FinishedRes {
    fn text(&self) -> ChapterText {
        wit_text(self.chapter.text())
    }

    fn problems(&self) -> Vec<Diagnostic> {
        let over = self.weight.over().map(|(place, breach)| {
            aula_diagnostic::Diagnostic::error(breach.message)
                .code(breach.code)
                .at_opt(place)
                .hint(breach.hint)
        });
        self.chapter
            .problems()
            .iter()
            .chain(self.chapter.report())
            .chain(&over)
            .map(diagnostic)
            .collect()
    }

    fn timed_moves(&self) -> Vec<TimedMove> {
        self.chapter
            .timed_moves()
            .iter()
            .map(|m| TimedMove {
                place: crate::convert::location(&m.place),
                seconds: m.seconds,
                manim: m.manim,
                at_floor: m.at_floor,
                narration_waits: m.narration_waits,
            })
            .collect()
    }

    fn timed_paragraphs(&self) -> Vec<TimedParagraph> {
        self.chapter
            .timed_paragraphs()
            .into_iter()
            .map(|p| TimedParagraph {
                spoken_words: p.spoken_words.map(|n| n as u32),
                seconds: p.seconds,
                word_times: p.word_times,
                says: p.says,
            })
            .collect()
    }

    fn timeline(&self) -> crate::bindings::exports::aula::engine::engine::DrawnTimeline {
        crate::plan::stills::drawn_timeline(&self.chapter)
    }

    fn pace(&self) -> Option<crate::bindings::exports::aula::engine::engine::Pace> {
        self.chapter.pace().map(crate::convert::pace_record)
    }

    fn scene_file(&self) -> SceneFile {
        let bg = self.chapter.background();
        let (bytes, pictures) = self.recording.scene_file([bg.r, bg.g, bg.b]);
        let pictures = pictures
            .iter()
            .map(|p| ScenePicture { name: p.name(), bytes: p.file.bytes.clone() })
            .collect();
        SceneFile { bytes, pictures }
    }

    fn scene_weight(&self) -> SceneWeight {
        let lines = self
            .weight
            .lines
            .iter()
            .map(|l| LineWeight {
                place: crate::convert::location(&l.place),
                bytes: l.bytes as u32,
                cause: l.cause.clone(),
                fix: l.fix.to_string(),
            })
            .collect();
        SceneWeight { bytes: self.weight.bytes as u32, lines }
    }

    fn trace(&self) -> String {
        trace_json(&self.trace)
    }
}
