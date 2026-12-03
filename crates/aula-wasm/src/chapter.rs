//! The `chapter` resource: one chapter on the narration clock, recorded as Lottie.

use std::cell::{RefCell, RefMut};
use std::rc::Rc;

use aula_core::Mob;
use aula_engine::{Chapter, Header, Options, Play, Trace};
use aula_lottie::{Recorder, Recording};
use serde_json::{Value as Json, json};

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic, Location, Note};
use crate::bindings::exports::aula::engine::engine::{
    AnimationBorrow, GuestChapter, LexiconEntry, MobjectBorrow, Narration, NarrationWait, SayPart,
    Screen,
};
use crate::convert::{diagnostic, narration_record, place, wit_screen, wit_text};
use crate::mobject::{Handle, of, wrap};
use crate::{Callback, color, err, num, run, take_all};

/// The engine parts of one part of a `say`. A reading in words becomes phonemes here, with the
/// front end of the narrator ([`crate::lexicon::reading_phonemes`]). So the spoken text has one
/// inline form for the written word, and the word times keep the written word as one word.
/// Plain text is split at the words of the project lexicon: each is a `pronounce` word.
fn say_parts(
    part: SayPart,
    lexicon: &crate::lexicon::Project,
) -> Result<Vec<aula_engine::SayPart>, Diagnostic> {
    let Some(reading) = part.reading else {
        return Ok(lexicon
            .split(&part.text)
            .into_iter()
            .map(|(text, phonemes)| match phonemes {
                Some(phonemes) => aula_engine::SayPart::Pronounce { written: text, phonemes },
                None => aula_engine::SayPart::Text(text),
            })
            .collect());
    };
    let phonemes = crate::lexicon::reading_phonemes(reading)?;
    Ok(vec![aula_engine::SayPart::Pronounce { written: part.text, phonemes }])
}

/// One chapter being built.
pub(crate) struct ChapterRes {
    inner: RefCell<Chapter>,
    recording: Rc<RefCell<Recording>>,
    trace: Rc<RefCell<Trace>>,
    name: String,
    /// The project lexicon (`defineProject({ lexicon })`).
    lexicon: RefCell<crate::lexicon::Project>,
}

/// Writes the Lottie recording and the scene trace from the same frames.
struct Sinks {
    recording: Rc<RefCell<Recording>>,
    trace: Rc<RefCell<Trace>>,
}

impl aula_engine::FrameSink for Sinks {
    fn frame(
        &mut self,
        mobjects: &[Mob],
        at: Option<i64>,
        held: &std::collections::HashSet<usize>,
    ) {
        Recorder(self.recording.clone()).frame(mobjects, at, held);
        self.trace.borrow_mut().frame(mobjects, at, held);
    }
}

/// The trace as JSON: one list of leaves per frame.
fn trace_json(trace: &Trace) -> String {
    let frames: Vec<Vec<Json>> = trace
        .frames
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
            err(
                format!("s.{call}: called from inside an updater or an animation function"),
                Some("an updater or an animation function changes only its objects: call it in the move"),
            )
        })
    }

    /// Runs row `call` on the chapter; an engine rule it breaks is the error.
    fn row(
        &self,
        call: &str,
        f: impl FnOnce(&mut Chapter) -> Result<(), aula_diagnostic::Diagnostic>,
    ) -> Result<(), Diagnostic> {
        run(|| {
            let mut s = self.inner(call)?;
            f(&mut s).map_err(|d| diagnostic(&d))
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
        return Err(err(
            format!("{label}: {param} must be {expected}; got the number {}", crate::js_number(x)),
            None,
        ));
    }
    Ok(x)
}

impl GuestChapter for ChapterRes {
    fn text_pass(
        chapter: u32,
        count: u32,
    ) -> Result<crate::bindings::exports::aula::engine::engine::Chapter, Diagnostic> {
        Ok(crate::bindings::exports::aula::engine::engine::Chapter::new(ChapterRes {
            inner: RefCell::new(Chapter::text_pass(chapter as usize, count as usize)),
            recording: Rc::default(),
            trace: Rc::default(),
            name: String::new(),
            lexicon: RefCell::default(),
        }))
    }

    fn order_pass(
        chapter: u32,
        count: u32,
    ) -> Result<crate::bindings::exports::aula::engine::engine::Chapter, Diagnostic> {
        Ok(crate::bindings::exports::aula::engine::engine::Chapter::new(ChapterRes {
            inner: RefCell::new(Chapter::order_pass(chapter as usize, count as usize)),
            recording: Rc::default(),
            trace: Rc::default(),
            name: String::new(),
            lexicon: RefCell::default(),
        }))
    }

    fn render(
        narration: Narration,
        background: crate::bindings::aula::engine::types::Color,
        chapter: u32,
        count: u32,
        name: String,
        lint: bool,
    ) -> Result<crate::bindings::exports::aula::engine::engine::Chapter, Diagnostic> {
        let narration = crate::convert::narration(narration);
        let recording = Rc::new(RefCell::new(Recording::default()));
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
        Ok(crate::bindings::exports::aula::engine::engine::Chapter::new(ChapterRes {
            inner: RefCell::new(chapter),
            recording,
            trace: Rc::default(),
            name,
            lexicon: RefCell::default(),
        }))
    }

    fn scene() -> Result<crate::bindings::exports::aula::engine::engine::Chapter, Diagnostic> {
        let recording = Rc::new(RefCell::new(Recording::default()));
        let trace = Rc::new(RefCell::new(Trace::default()));
        let sink = Box::new(Sinks { recording: recording.clone(), trace: trace.clone() });
        Ok(crate::bindings::exports::aula::engine::engine::Chapter::new(ChapterRes {
            inner: RefCell::new(Chapter::scene(Some(sink))),
            recording,
            trace,
            name: "scene".into(),
            lexicon: RefCell::default(),
        }))
    }

    fn header(&self, at: Location, heading: String, metaphor: String) -> Result<(), Diagnostic> {
        self.row("header", |s| {
            s.header(&place(&at), Header { heading: &heading, metaphor: &metaphor });
            Ok(())
        })
    }

    fn paragraph(&self, at: Location, notes: Vec<Note>) -> Result<(), Diagnostic> {
        let notes = notes.into_iter().map(|n| (n.key, n.values)).collect();
        self.row("paragraph", |c| c.paragraph(&place(&at), notes))
    }

    fn say(&self, at: Location, parts: Vec<SayPart>) -> Result<(), Diagnostic> {
        let lexicon = self.lexicon.borrow();
        let mut all = Vec::new();
        for part in parts {
            all.extend(say_parts(part, &lexicon)?);
        }
        self.row("say", |c| c.say_parts(&place(&at), &all))
    }

    fn lexicon(&self, entries: Vec<LexiconEntry>) {
        *self.lexicon.borrow_mut() = crate::lexicon::project(entries).0;
    }

    fn show(&self, at: Location, note: String, timing: Option<String>) -> Result<(), Diagnostic> {
        self.row("show", |c| c.show(&place(&at), &note, timing.as_deref()))
    }

    fn open(&self, at: Location, note: String, timing: Option<String>) -> Result<(), Diagnostic> {
        self.row("open", |c| c.open(&place(&at), &note, timing.as_deref()))
    }

    fn play(
        &self,
        at: Location,
        anims: Vec<AnimationBorrow<'_>>,
        run_time: Option<f64>,
    ) -> Result<(), Diagnostic> {
        // The engine checks `run_time`, at the line of the call.
        let anims = take_all("s.play", &anims)?;
        self.row("play", |s| s.play(&place(&at), Play { anims, run_time }))
    }

    fn add(&self, m: MobjectBorrow<'_>) -> Result<(), Diagnostic> {
        let m = of(&m);
        self.row("add", |s| {
            s.add(&m);
            Ok(())
        })
    }

    fn closed(&self) -> Vec<u32> {
        self.inner.borrow().closed().into_iter().map(|id| id as u32).collect()
    }

    fn remove(&self, m: MobjectBorrow<'_>) -> Result<(), Diagnostic> {
        let m = of(&m);
        self.row("remove", |s| {
            s.remove(&m);
            Ok(())
        })
    }

    fn bring_to_back(&self, ms: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<_> = ms.iter().map(of).collect();
        self.row("bringToBack", |s| {
            s.bring_to_back(&ms);
            Ok(())
        })
    }

    fn wait(&self, at: Location, duration: Option<f64>) -> Result<(), Diagnostic> {
        // The engine checks `duration`, at the line of the call.
        self.row("wait", |s| s.hold(&place(&at), duration))
    }

    fn fade_all(&self, at: Location, keep: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let keep: Vec<Mob> = keep.iter().map(of).collect();
        let keep: Vec<&Mob> = keep.iter().collect();
        self.row("fadeAll", |s| s.clear(&place(&at), &keep))
    }

    fn canvas(&self) -> Result<Handle, Diagnostic> {
        Ok(wrap(self.inner("canvas")?.canvas()))
    }

    fn mobjects(&self) -> Result<Vec<Handle>, Diagnostic> {
        Ok(self.inner("mobjects")?.mobjects().into_iter().map(wrap).collect())
    }

    fn clear(&self) -> Result<(), Diagnostic> {
        self.inner("clear")?.clear_stage();
        Ok(())
    }

    fn add_foreground(&self, ms: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<Mob> = ms.iter().map(of).collect();
        self.inner("addForegroundMobjects")?.add_foreground(&ms);
        Ok(())
    }

    fn remove_foreground(&self, ms: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<Mob> = ms.iter().map(of).collect();
        self.inner("removeForegroundMobjects")?.remove_foreground(&ms);
        Ok(())
    }

    fn replace(&self, old: MobjectBorrow<'_>, new: MobjectBorrow<'_>) -> Result<(), Diagnostic> {
        if self.inner("replace")?.replace(&of(&old), &of(&new)) {
            Ok(())
        } else {
            Err(err(
                "s.replace: the old Mobject is not on the stage".to_string(),
                Some("add it with s.add first, or call s.add(newMobject)"),
            ))
        }
    }

    fn add_updater(&self, f: u32) -> Result<(), Diagnostic> {
        let cb = Callback(f);
        let updater = move |dt: f64| {
            if !crate::bindings::aula::engine::host::call_updater(cb.id(), dt) {
                crate::threw();
            }
        };
        self.inner("addUpdater")?.add_updater(f, std::rc::Rc::new(updater));
        Ok(())
    }

    fn remove_updater(&self, f: u32) -> Result<(), Diagnostic> {
        self.inner("removeUpdater")?.remove_updater(f);
        Ok(())
    }

    fn time(&self) -> Result<f64, Diagnostic> {
        Ok(self.inner("time")?.time())
    }

    fn heading_cue(&self) -> Result<(f64, f64), Diagnostic> {
        self.inner("headingCue")?.heading_cue().ok_or_else(|| {
            err(
                "headingCue: the chapter has no narration".to_string(),
                Some("the card runs only when the chapter is drawn"),
            )
        })
    }

    fn chrome(&self, ms: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<Mob> = ms.iter().map(of).collect();
        self.inner("chrome")?.set_chrome(ms);
        Ok(())
    }

    fn finish(&self) -> Result<(), Diagnostic> {
        self.row("finish", Chapter::finish)
    }

    fn text(&self) -> ChapterText {
        wit_text(self.inner.borrow().text())
    }

    fn problems(&self) -> Vec<Diagnostic> {
        self.inner.borrow().problems().iter().map(diagnostic).collect()
    }

    fn report(&self) -> Vec<Diagnostic> {
        self.inner.borrow().report().iter().map(diagnostic).collect()
    }

    fn screens(&self) -> Vec<Screen> {
        self.inner.borrow().screens().iter().map(wit_screen).collect()
    }

    fn waits(&self) -> Vec<NarrationWait> {
        let waits = self.inner.borrow().waits();
        waits
            .into_iter()
            .map(|(sample, samples)| NarrationWait {
                sample: sample as u32,
                samples: samples as u32,
            })
            .collect()
    }

    fn narration(&self) -> Narration {
        narration_record(self.inner.borrow().narration())
    }

    fn lottie(&self) -> String {
        let bg = self.inner.borrow().background();
        let json = self.recording.borrow().lottie(&self.name, [bg.r, bg.g, bg.b]);
        serde_json::to_string(&json).expect("Lottie JSON")
    }

    fn trace(&self) -> String {
        trace_json(&self.trace.borrow())
    }

    fn frames(&self) -> u32 {
        self.recording.borrow().frames() as u32
    }

    fn chapter_seconds(&self) -> f64 {
        self.inner.borrow().chapter_seconds()
    }

    fn position(&self) -> (u32, u32) {
        let (chapter, count) = self.inner.borrow().position();
        (chapter as u32, count as u32)
    }
}
