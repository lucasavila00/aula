//! The narration clock.
//!
//! A [`Chapter`] is one narration chapter, written in rows, in time order. The JS runner
//! gives it the rows of a chapter module and, after each `show`, the calls of its move:
//!
//! ```ignore
//! c.header(Header { heading: "A square and a circle", metaphor: "…" });
//! c.paragraph(vec![]);
//! c.say("Picture a square. Next to it,");
//! c.show("a square appears on the left", Some("25%"));
//! c.play(create(&square));
//! c.say("a circle of the same width.");
//! c.open("a circle grows on the right", Some("25%"));
//! c.finish();
//! ```
//!
//! `say` gives the next words of the narration: the move after it starts on its first
//! word. A paragraph's `say` texts are joined with one space. `open` is an open move (a
//! `show` with no animation yet); `show` is a move with its calls after it. A chapter is
//! written in passes:
//!
//! 1. **Text** ([`Chapter::text_pass`]): the rows only, with no move, no narration and no
//!    timing. It collects the [`ChapterText`]: the chapter's narration script and storyboard.
//! 2. **Order** ([`Chapter::order_pass`]): the rows and the calls of the moves, with no clock.
//!    Each animation jumps to its end, and the checks look at the picture after each one. It
//!    counts the parts of each move ([`Chapter::parts`]). This is `aula check`.
//! 3. **Render** ([`Chapter::new`] with the text and the parts in [`Options`]): the rows and
//!    the calls of the moves, on the narration word times.
//!
//! **A move takes a share of its say.** A move starts on the first word of its `say`. Each
//! move states its timing ([`Length::parse`]): a share of its `say` (`"25%"`), which scales
//! with the speed of the narration, or a number of seconds (`"3s"`). There is no default. Its
//! parts (each `play`, each `fadeAll` and each `wait` with no seconds) split that length
//! equally, in order, each at least [`MIN_PART`] seconds. The
//! longer one wins: when the move is shorter than its `say`, the picture holds until the
//! `say` ends; when it is longer, the narration waits, and the next `say` starts when the
//! move ends. [`Chapter::waits`] gives these waits, and a wait of [`LONG_WAIT`] seconds or
//! more is a warning at its move. A play that runs [`SLOW_PLAY`] times the natural run time of
//! its animations or more is a warning at the play.
//!
//! Every row takes its place in the chapter file (the JS binding passes the line and
//! column of the call), so errors and warnings name it. A rule that the chapter breaks
//! stops it with a [`Diagnostic`] ([`aula_diagnostic::fail`]); a text rule that
//! does not stop it is recorded in [`Chapter::problems`], so one run reports them all. Time is
//! counted in whole frames from the chapter start: the narration of a chapter starts at
//! sample 0.

use std::collections::HashMap;

use aula_diagnostic::Diagnostic;

use aula_core::anim::fade_out;
use aula_core::{Anim, Color, Mob, Stage};

use crate::audit::Layout;
use crate::narration::{Cue, Narration, frame_at, sample_at};
use crate::screen::Screen;
use crate::text::{ChapterText, Move, ParagraphText, Place, Say};

/// The least seconds of one part of a move: below it, the narration waits.
pub const MIN_PART: f64 = 0.5;
/// A narration wait of this many seconds or more is a warning at its move.
pub const LONG_WAIT: f64 = 1.0;
/// A play in a move that runs this many times the natural run time of its animations, or more,
/// is a warning at the play (above [`MIN_PART`]).
pub const SLOW_PLAY: f64 = 3.0;
/// The fix of a move with no timing or a wrong one.
const TIMING_HINT: &str =
    "write the share of its say after the note, as show`note``25%`, or seconds, as show`note``3s`";

/// The length of a move, from the timing of its `show` ([`Length::parse`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Length {
    /// This share of the length of its `say` (0.25 is `25%`): it scales with the narration.
    Share(f64),
    /// This many seconds, whatever the length of its `say` (`3s`).
    Seconds(f64),
}

impl Length {
    /// The length of a timing text: a number and its unit, with no space. `N%` is a share of
    /// the say (0 < N <= 100), and `Ns` is seconds (N > 0). The number is digits, with an
    /// optional decimal part. None for any other text.
    pub fn parse(text: &str) -> Option<Length> {
        let unit = text.chars().last()?;
        let number = &text[..text.len() - unit.len_utf8()];
        let (whole, decimals) = number.split_once('.').unwrap_or((number, "0"));
        let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
        if !digits(whole) || !digits(decimals) {
            return None;
        }
        let value: f64 = number.parse().ok()?;
        match unit {
            '%' if value > 0.0 && value <= 100.0 => Some(Length::Share(value / 100.0)),
            's' if value > 0.0 => Some(Length::Seconds(value)),
            _ => None,
        }
    }
}

/// The length of the timing of a `show` at `place`, or the error at it.
fn length(timing: Option<&str>, place: &Place) -> Result<Length, Diagnostic> {
    let Some(text) = timing else {
        return Err(Diagnostic::error("show: the move has no timing")
            .at(place.clone())
            .hint(TIMING_HINT));
    };
    Length::parse(text).ok_or_else(|| {
        Diagnostic::error(format!("show: `{text}` is not a timing"))
            .at(place.clone())
            .hint(TIMING_HINT)
    })
}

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

/// Frames per second of a chapter run and of its Lottie file.
pub const FPS: f64 = 15.0;

/// How a chapter runs.
pub struct Options {
    /// Lint: run every check, draw no frames (animations jump to their end).
    pub lint: bool,
    /// The chapter's text from its text pass (`None` only for the title card). A narration
    /// with fewer cues than the text is a prefix (the web app narrates one cue at a time): the
    /// runner stops before the first paragraph that is not narrated
    /// ([`Chapter::narrated_paragraphs`]), and [`Chapter::finish`] holds the picture to the
    /// narrated end.
    pub text: Option<ChapterText>,
    /// The parts of each move (`show` and `open`), in order: [`Chapter::parts`] of the order
    /// pass.
    pub parts: Vec<usize>,
}

/// Animations played together (Manim `self.play`).
pub struct Play {
    /// The animations.
    pub anims: Vec<Anim>,
    /// Seconds, the run time of every animation (Manim's `run_time=` of `play`). With `None`,
    /// each animation has its own run time. A play in a move has none: the move gives its
    /// length.
    pub run_time: Option<f64>,
}

impl From<Vec<Anim>> for Play {
    fn from(anims: Vec<Anim>) -> Play {
        Play { anims, run_time: None }
    }
}
impl From<Anim> for Play {
    fn from(a: Anim) -> Play {
        Play { anims: vec![a], run_time: None }
    }
}
impl From<()> for Play {
    fn from(_: ()) -> Play {
        Play { anims: vec![], run_time: None }
    }
}

/// `.run_time(seconds)` on animations, for a play outside a move (the card).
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

/// The pass of a chapter. See the module documentation.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Pass {
    Text,
    Order,
    Render,
}

/// The move that runs now: its place and the frames of its parts.
struct Moving {
    place: Place,
    /// The frames of each part, in order (empty in the order pass, which only counts).
    parts: Vec<i64>,
    /// The parts played so far.
    played: usize,
}

/// One part of a move, or a call outside a move (the card).
enum Part {
    /// Outside a move: Manim's own run times.
    Free,
    /// In a move: this many frames (0 in the order pass).
    Of(i64),
}

/// The frames of each of `count` parts of a move of `frames` frames: equal parts of whole
/// frames that add up to it, each at least `least` frames (then the move is longer).
fn split(frames: i64, count: usize, least: i64) -> Vec<i64> {
    let n = count as i64;
    let total = frames.max(least * n);
    (0..n).map(|k| total * (k + 1) / n - total * k / n).collect()
}

/// One narration chapter being built. See the module documentation.
pub struct Chapter {
    /// The objects on screen.
    pub(crate) stage: Stage,
    pub(crate) cues: Vec<Cue>,
    rate: f64,
    pub(crate) fps: f64,
    chapter_frames: i64,
    /// Index of this chapter in the project.
    pub(crate) chapter: usize,
    chapter_count: usize,
    frame: i64,
    pub(crate) lint: bool,
    /// The chrome: the card and the docked heading ([`Chapter::set_chrome`]).
    pub(crate) chrome: Vec<Mob>,
    pub(crate) layout: Layout,
    pub(crate) shown_at: HashMap<usize, (f64, Mob)>,
    pub(crate) text_since: Vec<(usize, f64, String)>,
    /// What was on screen while each paragraph played (the render pass).
    pub(crate) screens: Vec<Screen>,
    /// The chapter line that first showed each text or dashed shape, by mobject id and text.
    pub(crate) first_shown: HashMap<(usize, String), Place>,
    /// The colour of the frame: the background of the project's theme.
    background: Color,
    sink: Option<Box<dyn FrameSink>>,
    frames_drawn: usize,
    /// True when the narration has fewer cues than the text: the chapter is drawn up to the
    /// narrated end.
    prefix: bool,
    finished: bool,
    report: Vec<Diagnostic>,
    problems: Vec<Diagnostic>,
    pass: Pass,
    /// The text written so far in this pass.
    pub(crate) written: ChapterText,
    /// The narration of the chapter on the audio clock (the render pass).
    narration: Narration,
    /// The parts of each move: counted in the order pass, given to the render pass.
    parts: Vec<usize>,
    /// The moves (`show` and `open`) written so far.
    moves: usize,
    /// The move that runs now, until the next row.
    moving: Option<Moving>,
    /// The frames of the current `say`, from its first word to the first word of the next
    /// `say`, or to the end of the speech of its paragraph (the render pass).
    say_frames: i64,
    /// The last move: the narration waits for it.
    last_move: Option<Place>,
    /// The frames that the narration waited so far: the picture is this far after the audio.
    delay: i64,
    /// Each wait of the narration: the audio sample where it waits, and its frames.
    waits: Vec<(i64, i64)>,
    /// The scene's own updaters (Manim `Scene.add_updater`), each with its key: they run on
    /// every frame after the updaters of the objects.
    updaters: Vec<(u32, SceneUpdater)>,
}

/// A function of the seconds since the last frame (Manim's scene updater).
pub type SceneUpdater = std::rc::Rc<dyn Fn(f64)>;

/// The time that the updaters get before frame `k` of a play or a wait: the difference of
/// the frame times `(k + 1) / fps` and `k / fps`, each `i * (1 / fps)`, as Manim's clock
/// (`np.arange(0, run_time, 1 / fps)` and `dt = t - last_t`). The steps of a run add up to its
/// time. A sum of `1 / fps` drifts: 15 steps of `1 / 15` are 0.9999999999999999, so an updater
/// that wraps at 1 second (`cycleAnimation`) did not wrap on that frame.
fn step(k: i64, fps: f64) -> f64 {
    let frame = 1.0 / fps;
    (k + 1) as f64 * frame - k as f64 * frame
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
    fn blank(chapter: usize, chapter_count: usize, background: Color) -> Chapter {
        Chapter {
            stage: Stage::default(),
            updaters: vec![],
            cues: vec![],
            rate: 1.0,
            fps: 1.0,
            chapter_frames: 0,
            chapter,
            chapter_count,
            frame: 0,
            lint: true,
            chrome: vec![],
            layout: Layout::default(),
            shown_at: HashMap::new(),
            text_since: vec![],
            screens: vec![],
            first_shown: HashMap::new(),
            background,
            sink: None,
            frames_drawn: 0,
            prefix: false,
            finished: false,
            report: vec![],
            problems: vec![],
            pass: Pass::Render,
            written: ChapterText::default(),
            narration: Narration { sample_rate: 1.0, end_frame: 0, cues: vec![] },
            parts: vec![],
            moves: 0,
            moving: None,
            say_frames: 0,
            last_move: None,
            delay: 0,
            waits: vec![],
        }
    }

    /// The render pass of chapter `chapter` of `chapter_count` (0 is the title card) against
    /// `narration`, the narration of this chapter, on frames of colour `background`.
    pub fn new(
        narration: &Narration,
        chapter: usize,
        chapter_count: usize,
        background: Color,
        options: Options,
        sink: Option<Box<dyn FrameSink>>,
    ) -> Chapter {
        let rate = narration.sample_rate;
        let fps = FPS;
        let prefix =
            options.text.as_ref().is_some_and(|t| narration.cues.len() < t.paragraphs.len() + 1);
        Chapter {
            prefix,
            narration: narration.clone(),
            parts: options.parts,
            cues: narration.cues.clone(),
            rate,
            fps,
            chapter_frames: frame_at(narration.end_frame, rate, fps),
            lint: options.lint,
            sink,
            ..Chapter::blank(chapter, chapter_count, background)
        }
    }

    /// The text pass of chapter `chapter` of `chapter_count`: the chapter runs with no
    /// narration, no frames and no checks, and [`Chapter::text`] gives what it wrote.
    pub fn text_pass(chapter: usize, chapter_count: usize) -> Chapter {
        Chapter {
            pass: Pass::Text,
            ..Chapter::blank(chapter, chapter_count, aula_core::color::BLACK)
        }
    }

    /// The order pass of chapter `chapter` of `chapter_count` (`aula check`): the rows and the
    /// moves with no narration, no clock and no frames. Each animation jumps to its end, and
    /// the checks look at the picture after it. [`Chapter::parts`] gives the parts of each
    /// move.
    pub fn order_pass(chapter: usize, chapter_count: usize) -> Chapter {
        Chapter {
            pass: Pass::Order,
            ..Chapter::blank(chapter, chapter_count, aula_core::color::BLACK)
        }
    }

    /// The parts of each move (`show` and `open`) in order: the plays, the fades and the
    /// waits with no seconds that it made (the order pass).
    pub fn parts(&self) -> &[usize] {
        &self.parts
    }

    /// Each wait of the narration (the render pass): the audio sample where the narration
    /// waits for a move, and the samples that it waits.
    pub fn waits(&self) -> Vec<(i64, i64)> {
        let samples = |frames: i64| (frames as f64 * self.rate / self.fps).round() as i64;
        self.waits.iter().map(|&(at, frames)| (at, samples(frames))).collect()
    }

    /// The narration on the clock of the picture (the render pass): each cue and word after a
    /// wait comes later by the wait.
    pub fn narration(&self) -> Narration {
        self.narration.delayed(&self.waits())
    }

    /// The paragraphs that the narration covers: the runner stops before the next one. All
    /// of them unless the narration is a prefix, and all in the passes with no narration.
    pub fn narrated_paragraphs(&self) -> usize {
        match self.pass {
            Pass::Render => self.cues.len().saturating_sub(1),
            _ => u32::MAX as usize,
        }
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

    /// The chapter header: its heading (spoken first) and its metaphor. The runner calls it
    /// once, before the chapter body. The engine draws no card: in the render pass, the runner
    /// draws it after this row, with [`Chapter::heading_cue`] and [`Chapter::set_chrome`].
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
    }

    /// Starts a paragraph (one narration cue) with its notes.
    pub fn paragraph(
        &mut self,
        place: &Place,
        notes: Vec<(String, Vec<String>)>,
    ) -> Result<(), Diagnostic> {
        self.moving = None;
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
        if self.pass == Pass::Render {
            let cue = self.written.paragraphs.len();
            let Some(item) = self.cues.get(cue) else {
                return Err(Diagnostic::error(format!(
                    "paragraph {cue} is not narrated: the runner stops before it"
                ))
                .at(self.layout.place.clone()));
            };
            let at = self.frame_of(item.speech_start_frame) + self.delay;
            self.wait_frames(at - self.frame);
        }
        Ok(())
    }

    /// The next words of the narration, on one line. The move after it starts on its
    /// first word.
    pub fn say(&mut self, place: &Place, text: &str) -> Result<(), Diagnostic> {
        self.moving = None;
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
        if self.pass != Pass::Render {
            return Ok(());
        }
        let p = self.written.paragraphs.last().unwrap();
        let start = p.say_start(p.says.len() - 1);
        // The next say starts one space after this one; past the last word is the end of the
        // speech.
        let end = start + text.chars().count() + 1;
        let cue = &self.cues[self.written.paragraphs.len()];
        let (first, next) = (sample_at(cue, start), sample_at(cue, end));
        self.say_frames = self.frame_of(next) - self.frame_of(first);
        let at = self.frame_of(first) + self.delay;
        if self.frame > at {
            self.narration_waits(first, self.frame - at);
        }
        self.wait_frames(at - self.frame);
        Ok(())
    }

    /// The narration waits `frames` at audio sample `sample` for the last move: the picture
    /// runs on, and the audio after it comes later.
    fn narration_waits(&mut self, sample: i64, frames: i64) {
        self.delay += frames;
        self.waits.push((sample, frames));
        let seconds = frames as f64 / self.fps;
        if seconds >= LONG_WAIT
            && let Some(at) = self.last_move.clone()
        {
            self.report.push(
                Diagnostic::warning(format!("the narration waits {seconds:.1} s for this move"))
                    .at(at)
                    .hint(
                        "give its say more words, or give the move fewer parts or a smaller share",
                    ),
            );
        }
    }

    fn note(
        &mut self,
        place: Place,
        note: &str,
        timing: &str,
        done: bool,
    ) -> Result<(), Diagnostic> {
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
        if let Some(before) = p.moves.last().filter(|m| m.say == say) {
            let before = before.place.clone();
            return Err(Diagnostic::error("show: the say above already has a move")
                .at(place)
                .related("its move", before)
                .hint("a say has one move: split the say at the word where this move starts, or join the two moves"));
        }
        p.moves.push(Move { place, note: note.to_string(), timing: timing.to_string(), done, say });
        Ok(())
    }

    /// An open move (a `show` with no move function): its text is the storyboard note, and
    /// `timing` its timing text ([`Length::parse`]; `None` is an error). It runs as a hold;
    /// `aula check` counts it.
    pub fn open(
        &mut self,
        place: &Place,
        note: &str,
        timing: Option<&str>,
    ) -> Result<(), Diagnostic> {
        self.moving = None;
        let place = self.here(place);
        let length = length(timing, &place)?;
        self.note(place.clone(), note, timing.unwrap_or_default(), false)?;
        self.start_move(place, length)
    }

    /// A move: its storyboard note and its timing text ([`Length::parse`]; `None` is an
    /// error); the calls of its move function follow (none for a hold).
    pub fn show(
        &mut self,
        place: &Place,
        note: &str,
        timing: Option<&str>,
    ) -> Result<(), Diagnostic> {
        self.moving = None;
        let place = self.here(place);
        let length = length(timing, &place)?;
        self.note(place.clone(), note, timing.unwrap_or_default(), true)?;
        self.start_move(place, length)
    }

    /// Starts the move at `place`: the order pass counts its parts, and the render pass
    /// splits its length into them.
    fn start_move(&mut self, place: Place, length: Length) -> Result<(), Diagnostic> {
        let index = self.moves;
        self.moves += 1;
        match self.pass {
            Pass::Text => return Ok(()),
            Pass::Order => self.parts.push(0),
            Pass::Render => {}
        }
        let parts = if self.pass == Pass::Render {
            let Some(&count) = self.parts.get(index) else {
                return Err(Diagnostic::error(
                    "this move has no parts from the order pass: an engine bug",
                )
                .at(place));
            };
            let frames = match length {
                Length::Share(share) => round(share * self.say_frames as f64),
                Length::Seconds(seconds) => round(seconds * self.fps),
            };
            split(frames, count, round(MIN_PART * self.fps))
        } else {
            vec![]
        };
        self.last_move = Some(place.clone());
        self.moving = Some(Moving { place, parts, played: 0 });
        Ok(())
    }

    /// The next part of the move that runs (`call` makes it), or [`Part::Free`] outside a
    /// move. The render pass makes no more parts than the order pass counted.
    fn next_part(&mut self, call: &str, place: &Place) -> Result<Part, Diagnostic> {
        let pass = self.pass;
        let Some(moving) = self.moving.as_mut() else { return Ok(Part::Free) };
        moving.played += 1;
        match pass {
            Pass::Order => {
                if let Some(count) = self.parts.last_mut() {
                    *count += 1;
                }
                Ok(Part::Of(0))
            }
            _ => match moving.parts.get(moving.played - 1) {
                Some(&frames) => Ok(Part::Of(frames)),
                None => Err(Diagnostic::error(format!(
                    "{call}: this move made {} parts in the order pass and more now",
                    moving.parts.len()
                ))
                .at(place.clone())
                .related("the move", moving.place.clone())
                .hint("a move makes the same calls on each run: do not read the time or a random number to choose them")),
            },
        }
    }

    // --- frames ---------------------------------------------------------------

    fn frame_of(&self, sample: i64) -> i64 {
        frame_at(sample, self.rate, self.fps)
    }

    /// Chapter-relative seconds of an audio sample, on the frame grid.
    pub(crate) fn seconds(&self, sample: i64) -> f64 {
        self.frame_of(sample) as f64 / self.fps
    }

    /// Seconds since the chapter start.
    pub fn time(&self) -> f64 {
        self.frame as f64 / self.fps
    }

    /// The chapter's length in seconds: the narration and its waits.
    pub fn chapter_seconds(&self) -> f64 {
        (self.chapter_frames + self.delay) as f64 / self.fps
    }

    /// Frames handed to the sink so far.
    pub fn frames_drawn(&self) -> usize {
        self.frames_drawn
    }

    /// The findings, after [`Chapter::finish`]: the checks of the order pass, or the long
    /// waits of the narration of the render pass.
    pub fn report(&self) -> &[Diagnostic] {
        &self.report
    }

    /// Draws one frame: frame `k` of a play or a wait. The updaters get [`step`] `k`.
    fn advance(&mut self, draw: bool, k: i64) {
        let dt = step(k, self.fps);
        self.stage.update(dt);
        self.update_self(dt);
        if draw
            && !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            sink.frame(&self.stage.mobjects);
            self.frames_drawn += 1;
        }
        self.frame += 1;
    }

    /// Holds the picture (Manim `wait`). In a move it is one part of the move and has no
    /// seconds; outside a move (the card) it holds for `seconds`, 1 by default (rounded to
    /// whole frames).
    pub fn hold(&mut self, place: &Place, seconds: Option<f64>) -> Result<(), Diagnostic> {
        let place = self.here(place);
        match self.next_part("s.wait", &place)? {
            Part::Of(_) if seconds.is_some() => Err(Diagnostic::error(
                "s.wait: a wait in a move has no seconds: it is one part of the move",
            )
            .at(place)
            .hint("write s.wait(): the parts of a move split its length, a share of its say")),
            Part::Of(frames) => {
                self.wait_frames(frames);
                Ok(())
            }
            Part::Free => {
                self.wait(seconds.unwrap_or(1.0));
                Ok(())
            }
        }
    }

    /// [`Chapter::hold`] outside a move, without moving the chapter line (the engine's own
    /// waits).
    fn wait(&mut self, seconds: f64) {
        self.wait_frames(round(seconds * self.fps));
    }

    /// Holds the picture for `frames` frames (none when 0 or less). Only the render pass has
    /// a clock.
    fn wait_frames(&mut self, frames: i64) {
        if self.pass != Pass::Render {
            return;
        }
        for k in 0..frames {
            self.advance(true, k);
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
        let header: Vec<Mob> = self.chrome.iter().flat_map(Mob::family).collect();
        self.stage.mobjects.iter().filter(|m| !header.contains(m)).cloned().collect()
    }

    /// Removes every object except the docked heading now, with no animation (Manim
    /// `Scene.clear`).
    pub fn clear_stage(&mut self) {
        let header: Vec<Mob> = self.chrome.iter().flat_map(Mob::family).collect();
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

    /// Plays animations together until the longest ends. In a move, the play is one part
    /// of the move: the longest animation lasts the part, and the others keep their length
    /// in proportion. Outside a move (the card), each animation has its run time (whole
    /// frames, at least one). The order pass then audits the picture.
    pub fn play(&mut self, place: &Place, play: impl Into<Play>) -> Result<(), Diagnostic> {
        let place = self.here(place);
        let play = play.into();
        let part = self.next_part("s.play", &place)?;
        if let Part::Of(_) = part
            && play.run_time.is_some()
        {
            return Err(Diagnostic::error(
                "s.play: a play in a move has no runTime: it is one part of the move",
            )
            .at(place)
            .hint("remove runTime: the parts of a move split its length, a share of its say; to change it, write the timing after the note, as show`note``40%` or show`note``3s`"));
        }
        if self.pass == Pass::Order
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
        let frames = match part {
            Part::Free => None,
            Part::Of(frames) => Some(frames),
        };
        self.play_now(play, frames);
        Ok(())
    }

    /// The text and order passes: animations jump to their end, with no clock.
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

    /// Plays now, wherever the narration is: for `part` frames (a part of a move), or for
    /// the run times of its animations (`None`).
    fn play_now(&mut self, play: impl Into<Play>, part: Option<i64>) {
        let Play { mut anims, run_time } = play.into();
        match self.pass {
            Pass::Text => {
                self.settle(anims);
                return;
            }
            Pass::Order => {
                let before = self.stage.mobjects.clone();
                self.settle(anims);
                // The updaters see the end of the play once.
                self.stage.update(0.0);
                self.update_self(0.0);
                self.after_play(before);
                return;
            }
            Pass::Render => {}
        }
        // Each animation's run time: the play's, or its own (Manim).
        let seconds: Vec<f64> =
            anims.iter().map(|a| run_time.unwrap_or_else(|| a.length())).collect();
        let lengths: Vec<i64> = match part {
            // A part: the longest animation lasts the part, the others in proportion.
            Some(frames) => {
                let longest = seconds.iter().copied().fold(0.0, f64::max);
                self.slow_play(frames, longest);
                seconds
                    .iter()
                    .map(|&s| {
                        let share = if longest > 0.0 { s / longest } else { 1.0 };
                        round(share * frames as f64).max(1)
                    })
                    .collect()
            }
            None => seconds.iter().map(|&s| round(s * self.fps).max(1)).collect(),
        };
        let frames = match part {
            Some(frames) => frames.max(1),
            None => lengths.iter().copied().max().unwrap_or_else(|| {
                round(run_time.unwrap_or(aula_core::anim::RUN_TIME) * self.fps).max(1)
            }),
        };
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
            self.advance(true, k);
        }
    }

    /// The render pass: a warning at the play when its part of `frames` runs [`SLOW_PLAY`]
    /// times the natural run time of its animations (`natural` seconds, the longest), or
    /// more. A part at the floor ([`MIN_PART`]) is not the choice of the move: it has none.
    fn slow_play(&mut self, frames: i64, natural: f64) {
        let seconds = frames as f64 / self.fps;
        if natural <= 0.0 || frames <= round(MIN_PART * self.fps) || seconds < SLOW_PLAY * natural {
            return;
        }
        self.report.push(
            Diagnostic::warning(format!(
                "this play runs {seconds:.1} s, {:.1} times the {natural:.1} s of its animations: it moves slowly",
                seconds / natural
            ))
            .at(self.layout.place.clone())
            .hint("give the move a smaller share of its say, as show`note``10%`; for a slow motion on purpose, give its animation that runTime"),
        );
    }

    /// The order pass, after a play: what left the stage, and the audit of the picture.
    fn after_play(&mut self, before: Vec<Mob>) {
        let start = self.moment();
        // Still on screen inside another group counts as visible.
        let after: Vec<usize> = self.stage.family().iter().map(Mob::id).collect();
        for m in before {
            if !after.contains(&m.id()) {
                self.note_removed(&m, &after);
            }
        }
        for m in self.stage.mobjects.clone() {
            self.shown_at.entry(m.id()).or_insert((start, m.clone()));
        }
        self.audit();
    }

    /// The moment of the order pass: the number of moves so far. A text that leaves in the
    /// moment that showed it was never on screen at the end of a move.
    pub(crate) fn moment(&self) -> f64 {
        self.moves as f64
    }

    /// New canvas now: fades everything except the header, in one part of the move (0.5 s
    /// outside a move).
    pub fn clear(&mut self, place: &Place, keep: &[&Mob]) -> Result<(), Diagnostic> {
        let place = self.here(place);
        let part = self.next_part("s.fadeAll", &place)?;
        self.fade_canvas(keep, part);
        Ok(())
    }

    /// Fades everything except the header and `keep`.
    fn fade_canvas(&mut self, keep: &[&Mob], part: Part) {
        if self.pass == Pass::Text {
            let kept: Vec<usize> = keep
                .iter()
                .copied()
                .chain(self.chrome.iter())
                .flat_map(|m| m.family())
                .map(|m| m.id())
                .collect();
            self.stage.mobjects.retain(|m| kept.contains(&m.id()));
            return;
        }
        let mut kept: Vec<usize> = Vec::new();
        for m in keep.iter().copied().chain(self.chrome.clone().iter()) {
            kept.extend(m.family().iter().map(Mob::id));
        }
        let leaving: Vec<Mob> =
            self.stage.mobjects.iter().filter(|m| !kept.contains(&m.id())).cloned().collect();
        if self.pass == Pass::Order {
            for m in &leaving {
                let since = self.shown_at.get(&m.id()).map_or(self.moment(), |s| s.0);
                if since == self.moment() {
                    let words: Vec<String> =
                        m.family().iter().filter(|p| p.is_text()).map(Mob::text).collect();
                    let name = words.first().cloned().unwrap_or_else(|| m.class_name().to_string());
                    let message = format!("brief: {name:?} leaves in the move that shows it");
                    self.layout.set(format!("brief|{}", m.id()), message);
                }
            }
        }
        let fades: Vec<Anim> = leaving.iter().map(fade_out).collect();
        match part {
            Part::Of(frames) => self.play_now(fades, Some(frames)),
            Part::Free if !leaving.is_empty() => self.play_now(fades.run_time(0.5), None),
            Part::Free => {}
        }
    }

    /// Everything on screen except the docked header, as one group.
    pub fn canvas(&self) -> Mob {
        let kept: Vec<usize> =
            self.chrome.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        Mob::group(self.stage.mobjects.iter().filter(|m| !kept.contains(&m.id())).cloned())
    }

    /// The hook of the chapter card: the seconds from the chapter start where the speech of
    /// cue 0 starts and ends, on the frame grid. Cue 0 is the heading of a chapter, or the
    /// project title on the title card. `None` in the text pass, which has no narration.
    pub fn heading_cue(&self) -> Option<(f64, f64)> {
        if self.pass == Pass::Order {
            return Some((0.0, 0.0));
        }
        let cue = self.cues.first()?;
        Some((self.seconds(cue.speech_start_frame), self.seconds(cue.end_frame)))
    }

    /// The hook of the docked heading: `mobs` become the chrome of the chapter (the card and
    /// the docked heading). `clear`, `canvas` and `mobjects` leave the chrome, and the reading
    /// checks skip it. The overlap checks see it as ordinary text. Each call replaces the list.
    pub fn set_chrome(&mut self, mobs: Vec<Mob>) {
        self.chrome = mobs;
    }

    /// Pads to the chapter end and runs the final checks. An error when the chapter
    /// overran its narration. Call it last in every chapter.
    ///
    /// A prefix (a narration with fewer cues than the text) holds the
    /// picture to the narrated end when the clock is before it. A move that started before
    /// the narrated end runs to its end: the full render has the same frames. There is no
    /// overrun check and no lint report: the text pass checked the whole text, and the
    /// paragraphs after the narrated end are not drawn.
    pub fn finish(&mut self) -> Result<(), Diagnostic> {
        self.moving = None;
        if self.prefix {
            self.wait_frames(self.chapter_frames + self.delay - self.frame);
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
        match self.pass {
            Pass::Text => {}
            Pass::Order => self.report.extend(self.layout.diagnostics()),
            Pass::Render => {
                // The last move ends after the narration: the narration waits at its end.
                let end = self.chapter_frames + self.delay;
                if self.frame > end {
                    self.narration_waits(self.narration.end_frame, self.frame - end);
                }
                self.wait_frames(self.chapter_frames + self.delay - self.frame);
            }
        }
        self.finished = true;
        Ok(())
    }

    /// The colour of the frame.
    pub fn background(&self) -> Color {
        self.background
    }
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
    use super::{latex_in, step};

    #[test]
    fn frame_steps_add_up_to_the_time_as_in_manim() {
        // #330: Manim's `turn_animation_into_updater` sums the steps; at 15 fps it reaches
        // 1.0 on frame 15 and wraps a cycle there.
        let mut total = 0.0;
        for k in 0..15 {
            total += step(k, 15.0);
        }
        assert_eq!(total, 1.0);
        assert_eq!(total % 1.0, 0.0);
    }

    #[test]
    fn latex_in_say_text() {
        assert_eq!(latex_in(r"the ratio \frac{a}{b}").as_deref(), Some(r"\frac"));
        assert_eq!(latex_in("let $P_t$ be the price").as_deref(), Some("$P_t$"));
        assert_eq!(latex_in("it costs $5, not $10"), None);
        assert_eq!(latex_in("P at time t"), None);
    }
}
