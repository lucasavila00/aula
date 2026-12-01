//! The narration clock.
//!
//! A [`Chapter`] is one narration chapter, written in rows, in time order. The JS runner
//! gives it the rows of a chapter module and, after each `show`, the calls of its move:
//!
//! ```ignore
//! c.header(Header { heading: "A square and a circle", metaphor: "…" });
//! c.paragraph(vec![]);
//! c.say("Picture a square. Next to it,");
//! c.show("a square appears on the left");
//! c.play(create(&square));
//! c.say("a circle of the same width.");
//! c.open("a circle grows on the right");
//! c.finish();
//! ```
//!
//! `say` gives the next words of the narration: the move after it starts on its first
//! word. A paragraph's `say` texts are joined with one space. `open` is an open move (a
//! `show` with no animation yet); `show` is a move with its calls after it. A chapter is
//! written twice:
//!
//! 1. **Text** ([`Chapter::text_pass`]): the rows only, with no narration and no timing.
//!    It collects the [`ChapterText`]: the chapter's narration script and storyboard.
//! 2. **Render** ([`Chapter::new`] with that text in [`Options::text`]): the rows and the
//!    calls of the moves, with the narration word times. Each `say` waits for its first word.
//!
//! Every row takes its place in the chapter file (the JS binding passes the line and
//! column of the call), so errors and warnings name it. A rule that the chapter breaks
//! stops it with a [`Diagnostic`] ([`aula_diagnostic::fail`]); a text rule that
//! does not stop it is recorded in [`Chapter::problems`], so one run reports them all. Time is counted in whole frames from the chapter start, and the chapter
//! starts on its narration boundary snapped to the global frame grid, so the joined
//! video never drifts from the audio.

use std::collections::HashMap;

use aula_diagnostic::Diagnostic;

use aula_core::anim::fade_out;
use aula_core::{Anim, Color, Mob, Stage, UP};

use crate::audit::Layout;
use crate::narration::{Cue, Meta, sample_at};
use crate::screen::Screen;
use crate::text::{ChapterText, Move, ParagraphText, Place, Say};

/// Code that starts this many seconds after the first word of its `say` is LATE.
pub(crate) const LATE: f64 = 0.6;
/// The least seconds between two moves of one paragraph (`aula check`).
pub const MIN_GAP: f64 = 1.2;

/// The chapter header: `c.header(Header { heading, metaphor })`.
pub struct Header<'a> {
    /// The `##` heading, spoken first.
    pub heading: &'a str,
    /// The one recurring picture this chapter is built on.
    pub metaphor: &'a str,
}

/// Receives each drawn frame (the CLI rasterizes and encodes it).
pub trait FrameSink {
    /// Called once per output frame with the stage's top-level objects.
    fn frame(&mut self, mobjects: &[Mob]);
}

pub use crate::theme::Theme;

/// How a chapter runs.
pub struct Options {
    /// Frames per second (15 final, 5 draft).
    pub fps: f64,
    /// Lint: run every check, draw no frames (animations jump to their end).
    pub lint: bool,
    /// The chapter's text from its text pass (`None` only for the title card).
    pub text: Option<ChapterText>,
    /// Accept a narration of the first cues only (the web app narrates one cue at a time).
    /// The runner then stops before the first paragraph that is not narrated
    /// ([`Chapter::narrated_paragraphs`]), and [`Chapter::finish`] holds the picture to the
    /// narrated end. Without it, a narration with fewer cues than the text is an error.
    pub partial: bool,
}

/// Animations played together (Manim `self.play`).
pub struct Play {
    /// The animations.
    pub anims: Vec<Anim>,
    /// Seconds, the run time of every animation (Manim's `run_time=` of `play`):
    /// [`DEFAULT_RUN_TIME`] unless set with [`Timed::run_time`]. With `None`, each animation
    /// has its own run time.
    pub run_time: Option<f64>,
}

/// The default run time of a beat.
pub const DEFAULT_RUN_TIME: f64 = 0.7;

impl From<Vec<Anim>> for Play {
    fn from(anims: Vec<Anim>) -> Play {
        Play { anims, run_time: Some(DEFAULT_RUN_TIME) }
    }
}
impl From<Anim> for Play {
    fn from(a: Anim) -> Play {
        Play { anims: vec![a], run_time: Some(DEFAULT_RUN_TIME) }
    }
}
impl From<()> for Play {
    fn from(_: ()) -> Play {
        Play { anims: vec![], run_time: Some(DEFAULT_RUN_TIME) }
    }
}

/// `.run_time(seconds)` on animations, for `beat` and `play`.
pub trait Timed {
    /// The animations with run time `seconds`.
    fn run_time(self, seconds: f64) -> Play;
}
impl<T: Into<Play>> Timed for T {
    fn run_time(self, seconds: f64) -> Play {
        Play { run_time: Some(seconds), ..self.into() }
    }
}

/// Anything that is one or several animations (for [`anims!`](crate::anims)).
pub trait IntoAnims {
    /// The animations as a list.
    fn into_anims(self) -> Vec<Anim>;
}
impl IntoAnims for Anim {
    fn into_anims(self) -> Vec<Anim> {
        vec![self]
    }
}
impl IntoAnims for Vec<Anim> {
    fn into_anims(self) -> Vec<Anim> {
        self
    }
}

/// Joins animations and lists of animations: `anims![fade_in(&a), sheet.to(...)]`.
#[macro_export]
macro_rules! anims {
    ($($a:expr),* $(,)?) => {{
        let mut all: Vec<$crate::Anim> = Vec::new();
        $( all.extend($crate::IntoAnims::into_anims($a)); )*
        all
    }};
}

/// One narration chapter being built. See the module documentation.
pub struct Chapter {
    /// The objects on screen.
    pub(crate) stage: Stage,
    pub(crate) cues: Vec<Cue>,
    rate: f64,
    pub(crate) fps: f64,
    f0: i64,
    chapter_frames: i64,
    /// Index of this chapter in the project.
    pub(crate) chapter: usize,
    chapter_count: usize,
    frame: i64,
    pub(crate) lint: bool,
    pub(crate) header: Vec<Mob>,
    lags: Vec<(Place, f64, Place)>,
    pub(crate) layout: Layout,
    pub(crate) shown_at: HashMap<usize, (f64, Mob)>,
    pub(crate) text_since: Vec<(usize, f64, String)>,
    pub(crate) last_play_start: f64,
    /// What was on screen while each paragraph played (the render pass).
    pub(crate) screens: Vec<Screen>,
    /// The chapter line that first showed each text or dashed shape, by mobject id and text.
    pub(crate) first_shown: HashMap<(usize, String), Place>,
    theme: Theme,
    sink: Option<Box<dyn FrameSink>>,
    frames_drawn: usize,
    /// True when the narration has fewer cues than the text (a [`Options::partial`] render):
    /// the chapter is drawn up to the narrated end.
    prefix: bool,
    finished: bool,
    report: Vec<Diagnostic>,
    problems: Vec<Diagnostic>,
    /// True in the text pass: no clock, no frames, no checks.
    text_pass: bool,
    /// The text written so far in this pass.
    pub(crate) written: ChapterText,
    /// The last `say` when it started late: its place and lateness, reported if code
    /// plays before the next `say`.
    late: Option<(Place, f64)>,
    /// The scene's own updaters (Manim `Scene.add_updater`), each with its key: they run on
    /// every frame after the updaters of the objects.
    updaters: Vec<(u32, SceneUpdater)>,
}

/// A function of the seconds since the last frame (Manim's scene updater).
pub type SceneUpdater = std::rc::Rc<dyn Fn(f64)>;

/// Smooth progress over the first half of an animation, then held.
fn first_half(t: f64) -> f64 {
    aula_core::rate::smooth((2.0 * t).min(1.0))
}

/// Held, then smooth progress over the second half of an animation.
fn second_half(t: f64) -> f64 {
    aula_core::rate::smooth((2.0 * t - 1.0).max(0.0))
}

fn round(x: f64) -> i64 {
    x.round_ties_even() as i64
}

/// The first two animations (counted from 1) whose objects share a member, as a group and
/// one of its members do. Each frame sets them in order, so the later one wins for the
/// shared members (as in Manim).
fn shared_object(anims: &[Anim]) -> Option<(usize, usize)> {
    let families: Vec<Vec<usize>> = anims
        .iter()
        .map(|a| {
            a.0.mobject().map(|m| m.family().iter().map(Mob::id).collect()).unwrap_or_default()
        })
        .collect();
    for (j, later) in families.iter().enumerate() {
        for (i, earlier) in families[..j].iter().enumerate() {
            if later.iter().any(|id| earlier.contains(id)) {
                return Some((i + 1, j + 1));
            }
        }
    }
    None
}

impl Chapter {
    fn blank(chapter: usize, chapter_count: usize, theme: Theme) -> Chapter {
        Chapter {
            stage: Stage::default(),
            updaters: vec![],
            cues: vec![],
            rate: 1.0,
            fps: 1.0,
            f0: 0,
            chapter_frames: 0,
            chapter,
            chapter_count,
            frame: 0,
            lint: true,
            header: vec![],
            lags: vec![],
            layout: Layout::default(),
            shown_at: HashMap::new(),
            text_since: vec![],
            last_play_start: 0.0,
            screens: vec![],
            first_shown: HashMap::new(),
            theme,
            sink: None,
            frames_drawn: 0,
            prefix: false,
            finished: false,
            report: vec![],
            problems: vec![],
            text_pass: false,
            written: ChapterText::default(),
            late: None,
        }
    }

    /// The render pass of chapter `chapter` of the narration `meta`. An error for a
    /// chapter that is not narrated, a narration that is not the chapter's text, or a cue
    /// window outside the chapter.
    pub fn new(
        meta: &Meta,
        chapter: usize,
        theme: Theme,
        options: Options,
        sink: Option<Box<dyn FrameSink>>,
    ) -> Result<Chapter, Diagnostic> {
        let rate = meta.sample_rate;
        let fps = options.fps;
        let not_narrated = || {
            Diagnostic::error(format!(
                "the narration is older than the text: chapter {chapter} has no narration"
            ))
            .hint("narrate the current text: run the command again")
        };
        let info = meta.chapters.get(chapter).ok_or_else(not_narrated)?;
        let start = info.start_frame.ok_or_else(not_narrated)?;
        let end = info.end_frame.ok_or_else(not_narrated)?;
        let frame_of = |sample: i64| round(sample as f64 / rate * fps);
        let cues = meta.chapter_cues(chapter);
        let prefix = match &options.text {
            Some(text) => {
                check_narration(cues, text, chapter, options.partial)?;
                cues.len() < text.paragraphs.len() + 1
            }
            None => false,
        };
        Ok(Chapter {
            prefix,
            cues: cues.to_vec(),
            rate,
            fps,
            f0: frame_of(start),
            chapter_frames: frame_of(end) - frame_of(start),
            lint: options.lint,
            sink,
            ..Chapter::blank(chapter, meta.chapters.len(), theme)
        })
    }

    /// The text pass of chapter `chapter` of `chapter_count`: the chapter runs with no
    /// narration, no frames and no checks, and [`Chapter::text`] gives what it wrote.
    pub fn text_pass(chapter: usize, chapter_count: usize, theme: Theme) -> Chapter {
        Chapter { text_pass: true, ..Chapter::blank(chapter, chapter_count, theme) }
    }

    /// The paragraphs that the narration covers: the runner stops before the next one. All
    /// of them unless the render is [`Options::partial`].
    pub fn narrated_paragraphs(&self) -> usize {
        self.cues.len().saturating_sub(1)
    }

    /// The chapter number (0 is the title card) and the number of chapters with the title
    /// card.
    pub fn position(&self) -> (usize, usize) {
        (self.chapter, self.chapter_count)
    }

    /// What the chapter wrote: heading, metaphor and paragraphs.
    pub fn text(&self) -> &ChapterText {
        &self.written
    }

    /// Records the chapter line of the current call: lint findings point at it.
    fn here(&mut self, place: &Place) -> Place {
        self.layout.place = place.clone();
        place.clone()
    }

    /// The text problems recorded so far (each one did not stop the chapter).
    pub fn problems(&self) -> &[Diagnostic] {
        &self.problems
    }

    fn problem(&mut self, message: String, place: &Place, hint: &str) {
        self.problems.push(Diagnostic::error(message).at(place.clone()).hint(hint));
    }

    fn current(&mut self, call: &str, place: &Place) -> Result<&mut ParagraphText, Diagnostic> {
        if self.written.paragraphs.is_empty() {
            return Err(Diagnostic::error(format!("{call}: called before the first paragraph()"))
                .at(place.clone())
                .hint("start the paragraph first: paragraph()"));
        }
        Ok(self.written.paragraphs.last_mut().unwrap())
    }

    // --- the rows ------------------------------------------------------------

    /// The chapter header: its heading (spoken first, shown big, then docked as the
    /// chapter label) and its metaphor. The runner calls it once, before the chapter body.
    pub fn header(&mut self, place: &Place, header: Header) {
        let place = self.here(place);
        if header.heading.trim().is_empty() {
            self.problem(
                "defineChapter: empty heading".into(),
                &place,
                "the heading is spoken first: give it a few words",
            );
        }
        self.written.place = Some(place);
        self.written.heading = header.heading.to_string();
        self.written.metaphor = header.metaphor.to_string();
        if !self.text_pass {
            self.chapter_card(header.heading);
        }
    }

    /// Starts a paragraph (one narration cue) with its notes.
    pub fn paragraph(
        &mut self,
        place: &Place,
        notes: Vec<(String, Vec<String>)>,
    ) -> Result<(), Diagnostic> {
        let place = self.here(place);
        if let Some(before) = self.written.paragraphs.last().filter(|p| p.says.is_empty()) {
            let at = before.place.clone().unwrap_or_default();
            return Err(Diagnostic::error("the paragraph before has no say")
                .at(at)
                .related("next paragraph", place)
                .hint("each paragraph is one narration cue: give it at least one say"));
        }
        self.written.paragraphs.push(ParagraphText {
            place: Some(place),
            notes,
            says: vec![],
            moves: vec![],
        });
        if !self.text_pass {
            let cue = self.written.paragraphs.len();
            let Some(item) = self.cues.get(cue) else {
                return Err(Diagnostic::error(format!(
                    "paragraph {cue} is not narrated: the runner stops before it"
                ))
                .at(self.layout.place.clone()));
            };
            let time = self.seconds(item.speech_start_frame.unwrap_or(item.start_frame));
            self.late = None;
            if time > self.time() {
                self.wait(time - self.time());
            }
        }
        Ok(())
    }

    /// The next words of the narration, on one line. The move after it starts on its
    /// first word.
    pub fn say(&mut self, place: &Place, text: &str) -> Result<(), Diagnostic> {
        let place = self.here(place);
        if text.trim().is_empty() {
            self.problem(
                "say: empty text".into(),
                &place,
                "give the next words of the narration, or delete the row",
            );
        } else if let Some(found) = latex_in(text) {
            self.problem(
                format!("say: the text has LaTeX ({found}); the narration speaks say text as it is"),
                &place,
                "write the math as words (\"P at time t\", \"a over b\"), and draw the formula with m.MathTex",
            );
        } else if text.trim() != text {
            self.problem(
                format!("say: text has spaces at its start or end: {text:?}"),
                &place,
                "says are joined with one space: remove the outer spaces",
            );
        }
        let p = self.current("say", &place)?;
        p.says.push(Say { place: place.clone(), text: text.to_string() });
        if self.text_pass {
            return Ok(());
        }
        let p = self.written.paragraphs.last().unwrap();
        let start = p.say_start(p.says.len() - 1);
        let cue = self.written.paragraphs.len();
        let time = self.seconds(sample_at(&self.cues[cue], start));
        let delta = time - self.time();
        self.late = None;
        if delta > 0.0 {
            self.wait(delta);
        } else if delta < -LATE {
            self.late = Some((place, -delta));
        }
        Ok(())
    }

    fn note(&mut self, place: Place, note: &str, done: bool) -> Result<(), Diagnostic> {
        if note.trim().is_empty() {
            self.problem(
                "show: empty note".into(),
                &place,
                "the note says what changes on screen, in one line",
            );
        }
        let p = self.current("show", &place)?;
        let Some(say) = p.says.len().checked_sub(1) else {
            return Err(Diagnostic::error("show: called before the first say of its paragraph")
            .at(place)
            .hint("a move starts on the first word of the say above it: put this show below the first say"));
        };
        p.moves.push(Move { place, note: note.to_string(), done, say });
        Ok(())
    }

    /// An open move (a `show` with no move function): its text is the storyboard note.
    /// It runs as a hold; `aula render` stops while one is open.
    pub fn open(&mut self, place: &Place, note: &str) -> Result<(), Diagnostic> {
        let place = self.here(place);
        self.note(place, note, false)
    }

    /// A move: its storyboard note; the calls of its move function follow (none for a
    /// hold).
    pub fn show(&mut self, place: &Place, note: &str) -> Result<(), Diagnostic> {
        let place = self.here(place);
        self.note(place, note, true)
    }

    // --- frames ---------------------------------------------------------------

    fn frame_of(&self, sample: i64) -> i64 {
        round(sample as f64 / self.rate * self.fps)
    }

    /// Chapter-relative seconds of an audio sample, on the frame grid.
    pub(crate) fn seconds(&self, sample: i64) -> f64 {
        (self.frame_of(sample) - self.f0) as f64 / self.fps
    }

    /// Seconds since the chapter start.
    pub fn time(&self) -> f64 {
        self.frame as f64 / self.fps
    }

    /// The chapter's length in seconds.
    pub fn chapter_seconds(&self) -> f64 {
        self.chapter_frames as f64 / self.fps
    }

    /// Frames handed to the sink so far.
    pub fn frames_drawn(&self) -> usize {
        self.frames_drawn
    }

    /// The lint findings, after [`Chapter::finish`].
    pub fn report(&self) -> &[Diagnostic] {
        &self.report
    }

    fn advance(&mut self, draw: bool) {
        self.stage.update(1.0 / self.fps);
        self.update_self(1.0 / self.fps);
        if draw
            && !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            sink.frame(&self.stage.mobjects);
            self.frames_drawn += 1;
        }
        self.frame += 1;
    }

    /// Holds the picture for `seconds` (rounded to whole frames).
    pub fn hold(&mut self, place: &Place, seconds: f64) {
        self.here(place);
        self.wait(seconds);
    }

    /// [`Chapter::hold`] without moving the chapter line (the engine's own waits).
    fn wait(&mut self, seconds: f64) {
        let frames = round(seconds * self.fps);
        if frames <= 0 || self.text_pass {
            return;
        }
        for _ in 0..frames {
            self.advance(true);
        }
    }

    /// Adds objects to the stage now (Manim `add`).
    pub fn add(&mut self, m: &Mob) {
        self.stage.add(m);
    }

    /// Removes an object from the stage now (Manim `remove`).
    pub fn remove(&mut self, m: &Mob) {
        self.stage.remove(m);
    }

    /// Moves objects to the back of the stage now, in their order (Manim `bring_to_back`).
    pub fn bring_to_back(&mut self, ms: &[Mob]) {
        self.stage.bring_to_back(ms);
    }

    /// The objects on the stage, without the docked heading (Manim `Scene.mobjects`).
    pub fn mobjects(&self) -> Vec<Mob> {
        let header: Vec<Mob> = self.header.iter().flat_map(Mob::family).collect();
        self.stage.mobjects.iter().filter(|m| !header.contains(m)).cloned().collect()
    }

    /// Removes every object except the docked heading now, with no animation (Manim
    /// `Scene.clear`).
    pub fn clear_stage(&mut self) {
        let header: Vec<Mob> = self.header.iter().flat_map(Mob::family).collect();
        self.stage.mobjects.retain(|m| header.contains(m));
        self.stage.foreground.clear();
    }

    /// Manim `Scene.add_foreground_mobjects`.
    pub fn add_foreground(&mut self, ms: &[Mob]) {
        self.stage.add_foreground(ms);
    }

    /// Manim `Scene.remove_foreground_mobjects`.
    pub fn remove_foreground(&mut self, ms: &[Mob]) {
        self.stage.remove_foreground(ms);
    }

    /// Manim `Scene.replace(old, new)`; false when `old` is not on the stage.
    pub fn replace(&mut self, old: &Mob, new: &Mob) -> bool {
        self.stage.replace(old, new)
    }

    /// Adds a scene updater with `key` (Manim `Scene.add_updater`).
    pub fn add_updater(&mut self, key: u32, f: SceneUpdater) {
        self.updaters.push((key, f));
    }

    /// Removes the scene updaters with `key` (Manim `Scene.remove_updater`).
    pub fn remove_updater(&mut self, key: u32) {
        self.updaters.retain(|(k, _)| *k != key);
    }

    /// Runs the scene updaters (Manim `Scene.update_self`).
    pub fn update_self(&self, dt: f64) {
        let updaters: Vec<SceneUpdater> = self.updaters.iter().map(|(_, f)| f.clone()).collect();
        for f in updaters {
            f(dt);
        }
    }

    /// Plays animations together, each for its run time (whole frames, at least one), until
    /// the longest ends, then audits the frame.
    pub fn play(&mut self, place: &Place, play: impl Into<Play>) {
        let place = self.here(place);
        let play = play.into();
        if !self.text_pass
            && let Some((first, second)) = shared_object(&play.anims)
        {
            self.report.push(
                Diagnostic::warning(format!(
                    "animations {first} and {second} of this play change the same object: animation {second} wins for it, and the change of animation {first} is lost there"
                ))
                .at(place.clone())
                .hint("play them in two plays, or animate the parts separately"),
            );
        }
        if let Some((say, late)) = self.late.take() {
            self.lags.push((say, late, place));
        }
        self.play_now(play);
    }

    /// The text pass: animations jump to their end, with no clock and no checks.
    fn settle(&mut self, mut anims: Vec<Anim>) {
        for a in &anims {
            if let Some(m) = a.0.mobject()
                && !self.stage.contains(&m)
            {
                self.stage.add(&m);
            }
        }
        for a in &mut anims {
            a.0.begin(&mut self.stage);
        }
        for a in &mut anims {
            a.0.finish(&mut self.stage);
        }
    }

    /// Plays now, wherever the narration is.
    fn play_now(&mut self, play: impl Into<Play>) {
        let Play { mut anims, run_time } = play.into();
        if self.text_pass {
            self.settle(anims);
            return;
        }
        // Each animation's run time: the play's, or its own (Manim).
        let lengths: Vec<i64> = anims
            .iter()
            .map(|a| {
                let seconds = run_time.unwrap_or_else(|| a.length());
                round(seconds * self.fps).max(1)
            })
            .collect();
        let frames = lengths.iter().copied().max().unwrap_or_else(|| {
            round(run_time.unwrap_or(aula_core::anim::RUN_TIME) * self.fps).max(1)
        });
        let start = self.time();
        self.last_play_start = start;
        let before = self.stage.mobjects.clone();
        for a in &anims {
            if let Some(m) = a.0.mobject()
                && !self.stage.contains(&m)
            {
                self.stage.add(&m);
            }
        }
        for a in &mut anims {
            a.0.begin(&mut self.stage);
        }
        let skip = self.lint || self.sink.is_none();
        for k in 0..frames {
            if !skip {
                for (a, &length) in anims.iter_mut().zip(&lengths) {
                    if k < length {
                        a.0.interpolate((k + 1) as f64 / length as f64, &mut self.stage);
                    }
                }
            }
            if k + 1 == frames {
                for a in &mut anims {
                    a.0.finish(&mut self.stage);
                }
            }
            self.advance(true);
        }
        // Still on screen inside another group counts as visible.
        let after: Vec<usize> = self.stage.family().iter().map(Mob::id).collect();
        for m in before {
            if !after.contains(&m.id()) {
                self.note_removed(&m);
            }
        }
        for m in self.stage.mobjects.clone() {
            self.shown_at.entry(m.id()).or_insert((start, m.clone()));
        }
        self.audit();
    }

    /// New canvas now: fades everything except the header.
    pub fn clear(&mut self, place: &Place, keep: &[&Mob]) {
        self.here(place);
        self.fade_canvas(keep);
    }

    /// Fades everything except the header and `keep`.
    fn fade_canvas(&mut self, keep: &[&Mob]) {
        if self.text_pass {
            let kept: Vec<usize> = keep
                .iter()
                .copied()
                .chain(self.header.iter())
                .flat_map(|m| m.family())
                .map(|m| m.id())
                .collect();
            self.stage.mobjects.retain(|m| kept.contains(&m.id()));
            return;
        }
        let mut kept: Vec<usize> = Vec::new();
        for m in keep.iter().copied().chain(self.header.clone().iter()) {
            kept.extend(m.family().iter().map(Mob::id));
        }
        let leaving: Vec<Mob> =
            self.stage.mobjects.iter().filter(|m| !kept.contains(&m.id())).cloned().collect();
        for m in &leaving {
            let shown = self.time() - self.shown_at.get(&m.id()).map_or(self.time(), |s| s.0);
            if shown < crate::audit::MIN_VISIBLE {
                let words: Vec<String> =
                    m.family().iter().filter(|p| p.is_text()).map(Mob::text).collect();
                let name = words.first().cloned().unwrap_or_else(|| m.class_name().to_string());
                let message = format!("{:6.1}s brief: {name:?} visible {shown:.1}s", self.time(),);
                self.layout.set(format!("brief|{}", m.id()), message);
            }
        }
        if !leaving.is_empty() {
            self.play_now(leaving.iter().map(fade_out).collect::<Vec<_>>().run_time(0.5));
        }
    }

    /// Everything on screen except the docked header, as one group.
    pub fn canvas(&self) -> Mob {
        let kept: Vec<usize> =
            self.header.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        Mob::group(self.stage.mobjects.iter().filter(|m| !kept.contains(&m.id())).cloned())
    }

    /// The title card of chapter 0: the project title, spoken by cue 0.
    pub fn title_card(&mut self) {
        let title = self.cues[0].text.trim_end_matches(['.', ':', '!', '?']).to_string();
        self.chapter_card(&title);
    }

    /// The heading in cue 0, big while it is spoken, then docked top-left as the chapter
    /// label (with "NN / MM" after chapter 0).
    fn chapter_card(&mut self, title: &str) {
        let cue = 0;
        let number = if self.chapter > 0 {
            format!("{:02} / {:02}", self.chapter, self.chapter_count - 1)
        } else {
            String::new()
        };
        let big = self.theme.chapter_card(title, &number);
        let item = &self.cues[cue];
        let start = self.seconds(item.speech_start_frame.unwrap_or(item.start_frame));
        self.wait(start - self.time());
        // The heading is chrome from its first frame: `clear` keeps it.
        self.header = vec![big.clone()];
        self.play_now(aula_core::anim::fade_in(&big).shift(UP.map(|v| v * 0.15)).run_time(0.8));
        let end = self.seconds(self.cues[cue].end_frame) + 0.3;
        self.wait(end - self.time());
        let small = self.theme.docked_label(title, &number);
        // The title docks; the kicker and the rule fade out in place during the first
        // half and the number fades in beside the docked title during the second, so
        // the number never slides across the shrinking title.
        let hide = |m: Mob| {
            aula_core::anim::animate(&m, |t| {
                t.set_opacity(0.0);
            })
            .rate(first_half)
        };
        // Members: title, kicker or number, rule (a theme may leave some out).
        let member =
            |m: &Mob, i: usize| m.children().get(i).cloned().unwrap_or_else(|| Mob::group([]));
        let number_tag = member(&small, 1);
        self.header = vec![big.clone(), number_tag.clone()];
        self.play_now(
            vec![
                aula_core::anim::transform(&member(&big, 0), &member(&small, 0)),
                hide(member(&big, 1)),
                hide(member(&big, 2)),
                aula_core::anim::fade_in(&number_tag).rate(second_half),
            ]
            .run_time(0.7),
        );
    }

    /// Pads to the chapter end and runs the final checks. An error when the chapter
    /// overran its narration. Call it last in every chapter.
    ///
    /// A prefix (an [`Options::partial`] render with fewer cues than the text) holds the
    /// picture to the narrated end when the clock is before it. A move that started before
    /// the narrated end runs to its end: the full render has the same frames. There is no
    /// overrun check and no lint report: the text pass checked the whole text, and the
    /// paragraphs after the narrated end are not drawn.
    pub fn finish(&mut self) -> Result<(), Diagnostic> {
        if self.prefix {
            self.wait(self.chapter_seconds() - self.time());
            self.finished = true;
            return Ok(());
        }
        if let Some(last) = self.written.paragraphs.last().filter(|p| p.says.is_empty()) {
            return Err(Diagnostic::error("the last paragraph has no say")
                .at(last.place.clone().unwrap_or_default())
                .hint("each paragraph is one narration cue: give it at least one say"));
        }
        if self.chapter > 0 && self.written.paragraphs.is_empty() {
            return Err(Diagnostic::error("the chapter has no paragraph")
                .at_opt(self.written.place.clone())
                .hint("add paragraph() and its say rows"));
        }
        if self.text_pass {
            self.finished = true;
            return Ok(());
        }
        let remaining = self.chapter_seconds() - self.time();
        if remaining < -1.0 / self.fps {
            return Err(Diagnostic::error(format!(
                "the chapter overran its narration by {:.2}s",
                -remaining
            ))
            .at(self.layout.place.clone())
            .hint(
                "make the runTime and wait values shorter, or put fewer moves in the paragraph",
            ));
        }
        self.wait(remaining);
        for (place, late, play) in &self.lags {
            self.report.push(
                Diagnostic::warning(
                    format!(
                        "the move of this say starts {late:.1}s after its first word"
                    ),
                )
                .at(place.clone())
                .related("late play", play.clone())
                .hint("shorten the plays before this say, or split the say at the word where its move starts"),
            );
        }
        self.report.extend(self.layout.diagnostics());
        self.finished = true;
        Ok(())
    }

    /// The background colour of the theme.
    pub fn background(&self) -> Color {
        self.theme.background
    }
}

/// An error unless the narration of a chapter is the chapter's text: the heading in cue 0
/// and one cue per paragraph, character for character. With `partial`, the narration can
/// stop after any cue: from the heading only to all paragraphs.
fn check_narration(
    cues: &[Cue],
    text: &ChapterText,
    chapter: usize,
    partial: bool,
) -> Result<(), Diagnostic> {
    let stale = |why: String| {
        Err(Diagnostic::error(format!(
            "the narration of chapter {chapter} is older than the text ({why})"
        ))
        .hint("narrate the current text: run the command again"))
    };
    let whole = text.paragraphs.len() + 1;
    if cues.is_empty() || cues.len() > whole || (!partial && cues.len() != whole) {
        return stale(format!(
            "{} cues for a heading and {} paragraphs",
            cues.len(),
            text.paragraphs.len()
        ));
    }
    if cues[0].text.trim_end_matches('.') != text.heading.trim_end_matches('.') {
        return stale(format!("heading {:?}, narrated {:?}", text.heading, cues[0].text));
    }
    for (n, (cue, p)) in cues[1..].iter().zip(&text.paragraphs).enumerate() {
        if cue.text != p.text() {
            return stale(format!(
                "cue {} is {:?}, the chapter says {:?}",
                n + 1,
                cue.text,
                p.text()
            ));
        }
    }
    Ok(())
}

/// The first LaTeX in say text: a backslash command (`\frac`) or `$…$` math (a `$` that a
/// space or a digit does not follow, up to the next `$`, so "$5" stays prose).
fn latex_in(text: &str) -> Option<String> {
    let chars: Vec<char> = text.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        let next = chars.get(i + 1).copied();
        if c == '\\' && next.is_some_and(|n| n.is_ascii_alphabetic()) {
            let name: String =
                chars[i + 1..].iter().take_while(|n| n.is_ascii_alphabetic()).collect();
            return Some(format!("\\{name}"));
        }
        if c == '$'
            && next.is_some_and(|n| !n.is_whitespace() && !n.is_ascii_digit() && n != '$')
            && let Some(end) = chars[i + 1..].iter().position(|&n| n == '$')
        {
            return Some(chars[i..i + end + 2].iter().collect());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::latex_in;

    #[test]
    fn latex_in_say_text() {
        assert_eq!(latex_in(r"the ratio \frac{a}{b}").as_deref(), Some(r"\frac"));
        assert_eq!(latex_in("let $P_t$ be the price").as_deref(), Some("$P_t$"));
        assert_eq!(latex_in("it costs $5, not $10"), None);
        assert_eq!(latex_in("P at time t"), None);
    }
}
