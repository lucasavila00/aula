//! The narration clock: a port of `Narrated` in `engine.py`.
//!
//! A [`Chapter`] is one narration chapter, written in rows, in time order:
//!
//! ```ignore
//! c.header(Header { heading: "A bank in two columns", metaphor: "…" });
//! c.paragraph();
//! c.say("Picture a bank as two columns. On the left, what it owns:");
//! c.show("an empty floor line appears with two column outlines on it");
//! c.play(create(&floor));
//! c.say("mostly loans, with a slice of cash on top.");
//! c.todo("the left column fills: a tall loans block, then a thin cash slice");
//! c.finish();
//! ```
//!
//! `say` gives the next words of the narration: the code below it starts on its first
//! word. A paragraph's `say` texts are joined with one space. `todo` is a move with no
//! animation yet; `show` is a finished move, with its code below it. A chapter runs twice:
//!
//! 1. **Text pass** ([`Chapter::text_pass`]): no narration and no timing. It collects the
//!    [`ChapterText`]: the chapter's narration script and storyboard.
//! 2. **Render pass** ([`Chapter::new`] with that text in [`Options::text`]): with the
//!    narration word times. Each `say` waits for its first word.
//!
//! Every row takes its place in the chapter file (the JS binding passes the line and
//! column of the call), so errors and warnings name it. A rule that the chapter breaks
//! stops it with a [`Diagnostic`] ([`lonim_diagnostic::fail`]); a text rule that
//! does not stop it is recorded in [`Chapter::problems`], so one run reports them all. Time is counted in whole frames from the chapter start, and the chapter
//! starts on its narration boundary snapped to the global frame grid, so the joined
//! video never drifts from the audio.

use std::collections::HashMap;

use lonim_diagnostic::Diagnostic;

use lonim_core::anim::fade_out;
use lonim_core::{Anim, Color, Mob, Stage, UP};

use crate::audit::{Extent, Layout};
use crate::narration::{Cue, Meta, sample_at};
use crate::text::{ChapterText, Move, ParagraphText, Place, Say};

/// Holds at least this long are audited as readable still frames.
pub const STILL: f64 = 0.5;
/// Code that starts this many seconds after the first word of its `say` is LATE.
pub const LATE: f64 = 0.6;
/// The least seconds between two moves of one paragraph (`lonim check`).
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
    /// `"a-b"`: draw only local cues a to b (cue 0 is the heading, cue n paragraph n).
    pub cues: Option<String>,
    /// The chapter's text from its text pass (`None` only for the title card).
    pub text: Option<ChapterText>,
}

/// Animations played together, with one run time (Python's `*animations, run_time=`).
pub struct Play {
    /// The animations.
    pub anims: Vec<Anim>,
    /// Seconds; [`DEFAULT_RUN_TIME`] unless set with [`Timed::run_time`].
    pub run_time: f64,
}

/// The default run time of a beat.
pub const DEFAULT_RUN_TIME: f64 = 0.7;

impl From<Vec<Anim>> for Play {
    fn from(anims: Vec<Anim>) -> Play {
        Play { anims, run_time: DEFAULT_RUN_TIME }
    }
}
impl From<Anim> for Play {
    fn from(a: Anim) -> Play {
        Play { anims: vec![a], run_time: DEFAULT_RUN_TIME }
    }
}
impl From<()> for Play {
    fn from(_: ()) -> Play {
        Play { anims: vec![], run_time: DEFAULT_RUN_TIME }
    }
}

/// `.run_time(seconds)` on animations, for `beat` and `play`.
pub trait Timed {
    /// The animations with run time `seconds`.
    fn run_time(self, seconds: f64) -> Play;
}
impl<T: Into<Play>> Timed for T {
    fn run_time(self, seconds: f64) -> Play {
        Play { run_time: seconds, ..self.into() }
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
    pub stage: Stage,
    pub(crate) cues: Vec<Cue>,
    rate: f64,
    pub(crate) fps: f64,
    f0: i64,
    chapter_frames: i64,
    /// Index of this chapter in the video.
    pub chapter: usize,
    chapter_count: usize,
    frame: i64,
    pub(crate) lint: bool,
    window: Option<(i64, i64)>,
    window_started: Option<f64>,
    pub(crate) header: Vec<Mob>,
    lags: Vec<(Place, f64, Place)>,
    pub(crate) layout: Layout,
    pub(crate) shown_at: HashMap<usize, (f64, Mob)>,
    pub(crate) extent: Option<Extent>,
    pub(crate) text_since: Vec<(usize, f64, String)>,
    pub(crate) last_play_start: f64,
    theme: Theme,
    sink: Option<Box<dyn FrameSink>>,
    frames_drawn: usize,
    finished: bool,
    report: Vec<Diagnostic>,
    problems: Vec<Diagnostic>,
    /// True in the text pass: no clock, no frames, no checks.
    text_pass: bool,
    /// The text written so far in this pass.
    written: ChapterText,
    /// The text of the text pass, in the render pass.
    expected: Option<ChapterText>,
    /// The last `say` when it started late: its place and lateness, reported if code
    /// plays before the next `say`.
    late: Option<(Place, f64)>,
}

/// Smooth progress over the first half of an animation, then held.
fn first_half(t: f64) -> f64 {
    lonim_core::rate::smooth((2.0 * t).min(1.0))
}

/// Held, then smooth progress over the second half of an animation.
fn second_half(t: f64) -> f64 {
    lonim_core::rate::smooth((2.0 * t - 1.0).max(0.0))
}

fn round(x: f64) -> i64 {
    x.round_ties_even() as i64
}

impl Chapter {
    fn blank(chapter: usize, chapter_count: usize, theme: Theme) -> Chapter {
        Chapter {
            stage: Stage::default(),
            cues: vec![],
            rate: 1.0,
            fps: 1.0,
            f0: 0,
            chapter_frames: 0,
            chapter,
            chapter_count,
            frame: 0,
            lint: true,
            window: None,
            window_started: None,
            header: vec![],
            lags: vec![],
            layout: Layout::default(),
            shown_at: HashMap::new(),
            extent: None,
            text_since: vec![],
            last_play_start: 0.0,
            theme,
            sink: None,
            frames_drawn: 0,
            finished: false,
            report: vec![],
            problems: vec![],
            text_pass: false,
            written: ChapterText::default(),
            expected: None,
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
            Diagnostic::error(
                "E-NARRATION-MISSING",
                format!("chapter {chapter} is not narrated yet"),
            )
            .hint("run `lonim narrate <project>`")
        };
        let info = meta.chapters.get(chapter).ok_or_else(not_narrated)?;
        let start = info.start_frame.ok_or_else(not_narrated)?;
        let end = info.end_frame.ok_or_else(not_narrated)?;
        let frame_of = |sample: i64| round(sample as f64 / rate * fps);
        if let Some(text) = &options.text {
            check_narration(meta.chapter_cues(chapter), text, chapter)?;
        }
        let mut c = Chapter {
            cues: meta.chapter_cues(chapter).to_vec(),
            rate,
            fps,
            f0: frame_of(start),
            chapter_frames: frame_of(end) - frame_of(start),
            lint: options.lint,
            sink,
            expected: options.text,
            ..Chapter::blank(chapter, meta.chapters.len(), theme)
        };
        c.window = options.cues.as_deref().map(|text| c.cue_window(text)).transpose()?;
        Ok(c)
    }

    /// The text pass of chapter `chapter` of `chapter_count`: the chapter runs with no
    /// narration, no frames and no checks, and [`Chapter::text`] gives what it wrote.
    pub fn text_pass(chapter: usize, chapter_count: usize, theme: Theme) -> Chapter {
        Chapter { text_pass: true, ..Chapter::blank(chapter, chapter_count, theme) }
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

    fn problem(&mut self, code: &str, message: String, place: &Place, hint: &str) {
        self.problems.push(Diagnostic::error(code, message).at(place.clone()).hint(hint));
    }

    fn current(&mut self, call: &str, place: &Place) -> Result<&mut ParagraphText, Diagnostic> {
        if self.written.paragraphs.is_empty() {
            return Err(Diagnostic::error(
                "E-CHAPTER-NO-PARAGRAPH",
                format!("c.{call}: called before the first c.paragraph"),
            )
            .at(place.clone())
            .hint("start the paragraph first: c.paragraph()"));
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
                "E-CHAPTER-EMPTY-TEXT",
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

    /// Starts a paragraph (one narration cue).
    pub fn paragraph(&mut self, place: &Place) -> Result<(), Diagnostic> {
        let place = self.here(place);
        if let Some(before) = self.written.paragraphs.last().filter(|p| p.says.is_empty()) {
            let at = before.place.clone().unwrap_or_default();
            return Err(Diagnostic::error(
                "E-CHAPTER-EMPTY-PARAGRAPH",
                "the paragraph before has no c.say",
            )
            .at(at)
            .related("next paragraph", place)
            .hint("each paragraph is one narration cue: give it at least one c.say"));
        }
        self.written.paragraphs.push(ParagraphText {
            place: Some(place),
            says: vec![],
            moves: vec![],
        });
        if !self.text_pass {
            let cue = self.written.paragraphs.len();
            let item = &self.cues[cue];
            let time = self.seconds(item.speech_start_frame.unwrap_or(item.start_frame));
            self.late = None;
            if time > self.time() {
                self.wait(time - self.time());
            }
        }
        Ok(())
    }

    /// The next words of the narration, on one line. The code below it starts on its
    /// first word.
    pub fn say(&mut self, place: &Place, text: &str) -> Result<(), Diagnostic> {
        let place = self.here(place);
        if text.trim().is_empty() {
            self.problem(
                "E-CHAPTER-EMPTY-TEXT",
                "c.say: empty text".into(),
                &place,
                "give the next words of the narration, or delete the row",
            );
        } else if let Some(found) = latex_in(text) {
            self.problem(
                "E-CHAPTER-SAY-LATEX",
                format!("c.say: the text has LaTeX ({found}); the narration speaks say text as it is"),
                &place,
                "write the math as words (\"P at time t\", \"a over b\"), and draw the formula with m.MathTex",
            );
        } else if text.trim() != text {
            self.problem(
                "E-CHAPTER-SAY-SPACES",
                format!("c.say: text has spaces at its start or end: {text:?}"),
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
            self.late = Some((place, crate::labels::py_round(-delta, 2)));
        }
        Ok(())
    }

    fn note(&mut self, place: Place, note: &str, done: bool) -> Result<(), Diagnostic> {
        let call = if done { "show" } else { "todo" };
        if note.trim().is_empty() {
            self.problem(
                "E-CHAPTER-EMPTY-TEXT",
                format!("c.{call}: empty note"),
                &place,
                "the note says what changes on screen, in one line",
            );
        }
        let p = self.current(call, &place)?;
        let say = p.says.len().checked_sub(1);
        p.moves.push(Move { place, note: note.to_string(), done, say });
        Ok(())
    }

    /// A move with no animation yet; its text is the storyboard note. `lonim build`
    /// stops while one is open.
    pub fn todo(&mut self, place: &Place, note: &str) -> Result<(), Diagnostic> {
        let place = self.here(place);
        self.note(place, note, false)
    }

    /// A finished move: its storyboard note, with its animation code below it (none for
    /// a hold).
    pub fn show(&mut self, place: &Place, note: &str) -> Result<(), Diagnostic> {
        let place = self.here(place);
        self.note(place, note, true)
    }

    // --- frames ---------------------------------------------------------------

    /// `(start, end)` chapter frames of local cues `"a-b"`.
    fn cue_window(&self, text: &str) -> Result<(i64, i64), Diagnostic> {
        let (first, last) = text.split_once('-').unwrap_or((text, text));
        let parse = |s: &str| {
            s.trim().parse::<usize>().map_err(|_| {
                Diagnostic::error("E-CLI-CUES", format!("cues {text} are not numbers"))
            })
        };
        let (first, last) = (parse(first)?, parse(if last.is_empty() { first } else { last })?);
        if !(first <= last && last < self.cues.len()) {
            return Err(Diagnostic::error(
                "E-CLI-CUES",
                format!("cues {text} are not in 0-{}", self.cues.len() - 1),
            ));
        }
        let start = self.frame_of(self.cues[first].start_frame) - self.f0;
        let end = match self.cues.get(last + 1) {
            Some(next) => self.frame_of(next.start_frame) - self.f0,
            None => self.chapter_frames,
        };
        Ok((start, end))
    }

    fn frame_of(&self, sample: i64) -> i64 {
        round(sample as f64 / self.rate * self.fps)
    }

    /// Chapter-relative seconds of an audio sample, on the frame grid.
    pub fn seconds(&self, sample: i64) -> f64 {
        (self.frame_of(sample) - self.f0) as f64 / self.fps
    }

    /// Seconds since the chapter start.
    pub fn time(&self) -> f64 {
        self.frame as f64 / self.fps
    }

    /// The cues of this chapter (0 is the heading).
    pub fn cues(&self) -> &[Cue] {
        &self.cues
    }

    /// The chapter's length in seconds.
    pub fn chapter_seconds(&self) -> f64 {
        self.chapter_frames as f64 / self.fps
    }

    /// Frames handed to the sink so far.
    pub fn frames_drawn(&self) -> usize {
        self.frames_drawn
    }

    /// Chapter seconds where a cue window starts, once its first frame is drawn.
    pub fn window_start(&self) -> Option<f64> {
        self.window_started
    }

    /// True after [`Chapter::finish`].
    pub fn finished(&self) -> bool {
        self.finished
    }

    /// The lint findings (`W-LINT-*`), after [`Chapter::finish`].
    pub fn report(&self) -> &[Diagnostic] {
        &self.report
    }

    fn advance(&mut self, draw: bool) {
        self.stage.update(1.0 / self.fps);
        let inside = self.window.is_none_or(|(a, b)| self.frame >= a && self.frame < b);
        if draw
            && inside
            && !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            if self.window.is_some() && self.window_started.is_none() {
                self.window_started = Some(self.frame as f64 / self.fps);
            }
            sink.frame(&self.stage.mobjects);
            self.frames_drawn += 1;
        }
        self.frame += 1;
    }

    /// Holds the picture for `seconds` (rounded to whole frames). A hold of at least
    /// [`STILL`] is audited as a readable still frame.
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
        if frames as f64 >= STILL * self.fps {
            self.audit_still(frames as f64 / self.fps);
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

    /// Plays animations together for their run time (whole frames, at least one), then
    /// audits the frame.
    pub fn play(&mut self, place: &Place, play: impl Into<Play>) {
        let place = self.here(place);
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
        let frames = round(run_time * self.fps).max(1);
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
                let alpha = (k + 1) as f64 / frames as f64;
                for a in &mut anims {
                    a.0.interpolate(alpha);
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
        self.measure();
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
        self.judge_canvas();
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
                let message = format!(
                    "{:6.1}s brief: {} visible {shown:.1}s",
                    self.time(),
                    crate::labels::py_repr(&name)
                );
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
        // The heading is chrome from its first frame: the canvas checks never measure it.
        self.header = vec![big.clone()];
        self.play_now(lonim_core::anim::fade_in(&big).shift(UP.map(|v| v * 0.15)).run_time(0.8));
        let end = self.seconds(self.cues[cue].end_frame) + 0.3;
        self.wait(end - self.time());
        let small = self.theme.docked_label(title, &number);
        // The title docks; the kicker and the rule fade out in place during the first
        // half and the number fades in beside the docked title during the second, so
        // the number never slides across the shrinking title.
        let hide = |m: Mob| {
            lonim_core::anim::animate(&m, |t| {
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
                lonim_core::anim::transform(&member(&big, 0), &member(&small, 0)),
                hide(member(&big, 1)),
                hide(member(&big, 2)),
                lonim_core::anim::fade_in(&number_tag).rate(second_half),
            ]
            .run_time(0.7),
        );
    }

    /// Pads to the chapter end and runs the final checks. An error when the chapter
    /// overran its narration. Call it last in every chapter.
    pub fn finish(&mut self) -> Result<(), Diagnostic> {
        if let Some(last) = self.written.paragraphs.last().filter(|p| p.says.is_empty()) {
            return Err(Diagnostic::error(
                "E-CHAPTER-EMPTY-PARAGRAPH",
                "the last paragraph has no c.say",
            )
            .at(last.place.clone().unwrap_or_default())
            .hint("each paragraph is one narration cue: give it at least one c.say"));
        }
        if self.chapter > 0 && self.written.paragraphs.is_empty() {
            return Err(Diagnostic::error(
                "E-CHAPTER-NO-PARAGRAPH",
                "the chapter has no c.paragraph",
            )
            .at_opt(self.written.place.clone())
            .hint("add c.paragraph() and its c.say rows"));
        }
        if self.text_pass {
            self.finished = true;
            return Ok(());
        }
        if let Some(expected) = &self.expected
            && *expected != self.written
        {
            return Err(Diagnostic::error(
                "E-CHAPTER-TEXT-DEPENDS-ON-TIME",
                "the chapter wrote other text while rendering than in its text pass",
            )
            .hint("the text must not depend on the timing: do not use c.time() in a row"));
        }
        self.judge_canvas();
        let remaining = self.chapter_seconds() - self.time();
        if remaining < -1.0 / self.fps {
            return Err(Diagnostic::error(
                "E-CHAPTER-OVERRUN",
                format!("the chapter overran its narration by {:.2}s", -remaining),
            )
            .at(self.layout.place.clone())
            .hint("shorten the run_time of plays or holds after the last say"));
        }
        self.wait(remaining);
        for (place, late, play) in &self.lags {
            self.report.push(
                Diagnostic::warning(
                    "W-LINT-LATE",
                    format!(
                        "the code below this say starts {}s after its first word",
                        crate::labels::py_float(*late)
                    ),
                )
                .at(place.clone())
                .related("late play", play.clone())
                .hint("shorten the plays before this say, or move the say down to where its code starts"),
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
/// and one cue per paragraph, character for character.
fn check_narration(cues: &[Cue], text: &ChapterText, chapter: usize) -> Result<(), Diagnostic> {
    let stale = |why: String| {
        Err(Diagnostic::error(
            "E-NARRATION-STALE",
            format!("the narration of chapter {chapter} is out of date ({why})"),
        )
        .hint("run `lonim narrate <project>` again"))
    };
    if cues.len() != text.paragraphs.len() + 1 {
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
