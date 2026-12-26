//! The `chapter` resource: one chapter on the narration clock, recorded as a scene.

use std::cell::{RefCell, RefMut};
use std::rc::Rc;

use aula_mobject::Mob;
use aula_mobject::geometry::js_number;
use aula_narration::lexicon::{FrontEnd, Project};
use aula_scene::{Recorder, Recording};
use aula_stage::{Chapter, Options, Play, Trace};
use serde_json::{Value as Json, json};

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic, Location, Note};
use crate::bindings::exports::aula::engine::engine::{
    AnimationBorrow, ClipFile, GuestChapter, GuestProjectLexicon, LexiconEntry, LineWeight,
    MobjectBorrow, Narration, ProjectLexiconBorrow, SayPart, SceneFile, ScenePicture, SceneWeight,
    StageFacts, TimedMove, TimedParagraph,
};
use crate::convert::{diagnostic, engine_kind, place, wit_stage, wit_text};
use crate::mobject::{Handle, of, wrap};
use crate::{Callback, color, num, run, take_all};

/// One chapter being built.
pub(crate) struct ChapterRes {
    inner: RefCell<Chapter>,
    recording: Rc<RefCell<Recording>>,
    trace: Rc<RefCell<Trace>>,
    /// The project lexicon (`theme.narration.lexicon`) that the pass borrows.
    lexicon: Rc<Project>,
    /// The front end of the language of the narration.
    front_end: FrontEnd,
}

/// The project lexicon of a video, made one time for a run: each pass shares its words.
pub(crate) struct LexiconRes {
    project: Rc<Project>,
    /// The problems of its entries: a code, a message and a hint.
    problems: Vec<(String, String, String)>,
}

impl GuestProjectLexicon for LexiconRes {
    fn of(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        entries: Vec<LexiconEntry>,
    ) -> crate::bindings::exports::aula::engine::engine::ProjectLexicon {
        let (project, problems) =
            crate::text::project_lexicon(entries, FrontEnd::of(language.into()));
        crate::bindings::exports::aula::engine::engine::ProjectLexicon::new(LexiconRes {
            project: Rc::new(project),
            problems,
        })
    }

    fn written() -> crate::bindings::exports::aula::engine::engine::ProjectLexicon {
        crate::bindings::exports::aula::engine::engine::ProjectLexicon::new(LexiconRes {
            project: Rc::new(Project::written()),
            problems: Vec::new(),
        })
    }

    fn problems(&self, at: Location) -> Vec<Diagnostic> {
        let at = place(&at);
        self.problems
            .iter()
            .map(|(code, message, hint)| {
                let d = aula_diagnostic::Diagnostic::error(message.clone())
                    .code(code.clone())
                    .at(at.clone());
                diagnostic(&if hint.is_empty() { d } else { d.hint(hint.clone()) })
            })
            .collect()
    }
}

/// The words of the lexicon that a pass borrows, or none.
fn words(lexicon: Option<ProjectLexiconBorrow<'_>>) -> Rc<Project> {
    lexicon.map(|l| l.get::<LexiconRes>().project.clone()).unwrap_or_default()
}

/// Writes the recording and the scene trace from the same frames.
struct Sinks {
    recording: Rc<RefCell<Recording>>,
    trace: Rc<RefCell<Trace>>,
}

impl aula_stage::FrameSink for Sinks {
    fn frame(
        &mut self,
        mobjects: &[Mob],
        at: Option<i64>,
        held: &std::collections::HashSet<usize>,
    ) {
        Recorder(self.recording.clone()).frame(mobjects, at, held);
        self.trace.borrow_mut().frame(mobjects, at, held);
    }

    fn over(&mut self) -> Option<aula_mobject::limits::Breach> {
        Recorder(self.recording.clone()).over()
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

impl GuestChapter for ChapterRes {
    fn text_pass(
        chapter: u32,
        count: u32,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        lexicon: Option<ProjectLexiconBorrow<'_>>,
    ) -> Result<crate::bindings::exports::aula::engine::engine::Chapter, Diagnostic> {
        Ok(crate::bindings::exports::aula::engine::engine::Chapter::new(ChapterRes {
            inner: RefCell::new(Chapter::text_pass(chapter as usize, count as usize)),
            recording: Rc::default(),
            trace: Rc::default(),
            lexicon: words(lexicon),
            front_end: FrontEnd::of(language.into()),
        }))
    }

    fn order_pass(
        chapter: u32,
        count: u32,
        background: crate::bindings::aula::engine::types::Color,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        lexicon: Option<ProjectLexiconBorrow<'_>>,
    ) -> Result<crate::bindings::exports::aula::engine::engine::Chapter, Diagnostic> {
        Ok(crate::bindings::exports::aula::engine::engine::Chapter::new(ChapterRes {
            inner: RefCell::new(Chapter::order_pass(
                chapter as usize,
                count as usize,
                color("theme", "background", &background)?,
            )),
            recording: Rc::default(),
            trace: Rc::default(),
            lexicon: words(lexicon),
            front_end: FrontEnd::of(language.into()),
        }))
    }

    fn render(
        narration: Narration,
        background: crate::bindings::aula::engine::types::Color,
        chapter: u32,
        count: u32,
        lint: bool,
        oracle: bool,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        lexicon: Option<ProjectLexiconBorrow<'_>>,
    ) -> Result<crate::bindings::exports::aula::engine::engine::Chapter, Diagnostic> {
        let narration = crate::convert::narration(narration);
        let recording =
            Rc::new(RefCell::new(if oracle { Recording::oracle() } else { Recording::new(true) }));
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
            lexicon: words(lexicon),
            front_end: FrontEnd::of(language.into()),
        }))
    }

    fn scene() -> Result<crate::bindings::exports::aula::engine::engine::Chapter, Diagnostic> {
        let recording = Rc::new(RefCell::new(Recording::new(false)));
        let trace = Rc::new(RefCell::new(Trace::default()));
        let sink = Box::new(Sinks { recording: recording.clone(), trace: trace.clone() });
        Ok(crate::bindings::exports::aula::engine::engine::Chapter::new(ChapterRes {
            inner: RefCell::new(Chapter::scene(Some(sink))),
            recording,
            trace,
            lexicon: Rc::default(),
            // A Manim construct has no narration: it has no `say` to read.
            front_end: FrontEnd::British,
        }))
    }

    fn header(
        &self,
        at: Location,
        heading: Vec<SayPart>,
        metaphor: String,
        camera: Option<String>,
    ) -> Result<(), Diagnostic> {
        let all = crate::text::say_parts(heading, &self.lexicon, self.front_end)?;
        self.step("header", |s| {
            s.header_parts(&place(&at), &all, &metaphor, camera.as_deref());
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
        let all = crate::text::say_parts(parts, &self.lexicon, self.front_end)?;
        self.step("say", |c| c.say_parts(&place(&at), &all))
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
        anims: Vec<AnimationBorrow<'_>>,
        run_time: Option<f64>,
    ) -> Result<(), Diagnostic> {
        // The engine checks `run_time`, at the line of the call.
        let anims = take_all("s.play", &anims)?;
        self.step("play", |s| s.play(&place(&at), Play { anims, run_time }))
    }

    fn add(&self, m: MobjectBorrow<'_>) -> Result<(), Diagnostic> {
        let m = of(&m);
        self.step("add", |s| {
            s.add(&m);
            Ok(())
        })
    }

    fn closed(&self) -> Vec<u32> {
        self.inner.borrow().closed().into_iter().map(|id| id as u32).collect()
    }

    fn remove(&self, m: MobjectBorrow<'_>) -> Result<(), Diagnostic> {
        let m = of(&m);
        self.step("remove", |s| {
            s.remove(&m);
            Ok(())
        })
    }

    fn bring_to_back(&self, ms: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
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

    fn fade_all(&self, at: Location, keep: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let keep: Vec<Mob> = keep.iter().map(of).collect();
        let keep: Vec<&Mob> = keep.iter().collect();
        self.step("fadeAll", |s| s.clear(&place(&at), &keep))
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
            Err(crate::convert::err_code(
                "s.replace: the old Mobject is not on the stage".to_string(),
                Some("add it with s.add first, or call s.add(newMobject)"),
                "chapter-replace-not-on-stage",
            ))
        }
    }

    fn add_updater(&self, f: u32) -> Result<(), Diagnostic> {
        let cb = Callback(f);
        let updater = move |dt: f64| {
            crate::mobject::in_function(|| {
                crate::bindings::aula::engine::host::call_updater(cb.id(), dt);
            });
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
            crate::convert::err_code(
                "headingCue: the chapter has no narration".to_string(),
                Some("the card runs only when the chapter is drawn"),
                "heading-cue-no-narration",
            )
        })
    }

    fn chrome(&self, ms: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<Mob> = ms.iter().map(of).collect();
        self.inner("chrome")?.set_chrome(ms);
        Ok(())
    }

    fn notice(&self, ms: Vec<MobjectBorrow<'_>>) -> Result<(), Diagnostic> {
        let ms: Vec<Mob> = ms.iter().map(of).collect();
        self.inner("notice")?.set_notice(ms);
        Ok(())
    }

    fn finish(&self) -> Result<(), Diagnostic> {
        self.step("finish", Chapter::finish)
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
        if let Ok(mut trace) = self.trace.try_borrow_mut() {
            *trace = Trace::default();
        }
        crate::close_run();
    }

    fn text(&self) -> Result<ChapterText, Diagnostic> {
        if self.lexicon.is_written() {
            return Err(crate::convert::err_code(
                "the chapter is only drawn: it has no text to speak".to_string(),
                Some("read the saved script of the video"),
                "written-lexicon",
            ));
        }
        Ok(wit_text(self.inner.borrow().text()))
    }

    /// The text problems, and the sentence limits of each text (`text_limits`): not those of a chapter that is
    /// only drawn, which does not have the words to speak.
    fn problems(&self) -> Vec<Diagnostic> {
        let inner = self.inner.borrow();
        if self.lexicon.is_written() {
            return inner.problems().iter().map(diagnostic).collect();
        }
        let limits = crate::text::text_limits(inner.text(), self.front_end);
        inner.problems().iter().chain(&limits).map(diagnostic).collect()
    }

    fn report(&self) -> Vec<Diagnostic> {
        self.inner.borrow().report().iter().map(diagnostic).collect()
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

    fn timed_moves(&self) -> Vec<TimedMove> {
        let inner = self.inner.borrow();
        inner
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
        let inner = self.inner.borrow();
        inner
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
        crate::plan::stills::drawn_timeline(&self.inner.borrow())
    }

    fn pace(&self) -> Option<crate::bindings::exports::aula::engine::engine::Pace> {
        self.inner.borrow().pace().map(crate::convert::pace_record)
    }

    fn scene_file(&self) -> SceneFile {
        let bg = self.inner.borrow().background();
        let (bytes, pictures) = self.recording.borrow().scene_file([bg.r, bg.g, bg.b]);
        let pictures = pictures
            .iter()
            .map(|p| ScenePicture { name: p.name(), bytes: p.file.bytes.clone() })
            .collect();
        SceneFile { bytes, pictures }
    }

    fn scene_weight(&self) -> SceneWeight {
        let bg = self.inner.borrow().background();
        let weight = self.recording.borrow().weigh([bg.r, bg.g, bg.b]);
        let over = weight.over().map(|(place, breach)| {
            diagnostic(
                &aula_diagnostic::Diagnostic::error(breach.message)
                    .code(breach.code)
                    .at_opt(place)
                    .hint(breach.hint),
            )
        });
        let lines = weight
            .lines
            .into_iter()
            .map(|l| LineWeight {
                place: crate::convert::location(&l.place),
                bytes: l.bytes as u32,
                cause: l.cause,
                fix: l.fix.to_string(),
            })
            .collect();
        SceneWeight { bytes: weight.bytes as u32, lines, over }
    }

    fn trace(&self) -> String {
        trace_json(&self.trace.borrow())
    }

    fn position(&self) -> (u32, u32) {
        let (chapter, count) = self.inner.borrow().position();
        (chapter as u32, count as u32)
    }
}
