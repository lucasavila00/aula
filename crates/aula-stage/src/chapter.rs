//! The narration clock.
//!
//! A [`Chapter`] is one narration chapter, written as timeline items, in time order. The JS runner
//! gives it the items of a chapter module and, after each `show`, the calls of its move:
//!
//! ```ignore
//! c.header(Header { heading: "A square and a circle", metaphor: "…", ambient_motion: "breathe" });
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
//! word, or a lead before it ([`Chapter::paragraph_with_lead`]). A paragraph's `say` texts are
//! joined with one space. `open` is an open move (a `show` with no animation yet); `show` is a
//! move with its calls after it. A chapter is written in passes:
//!
//! 1. **Text** ([`Chapter::text_pass`]): the items only, with no move, no narration and no
//!    timing. It collects the [`ChapterText`]: the chapter's narration script and storyboard.
//! 2. **Order** ([`Chapter::order_pass`]): the items and the calls of the moves, with no clock.
//!    Each animation jumps to its end, and the checks look at the picture after each one. This
//!    is `aula check`.
//! 3. **Render** ([`Chapter::new`] with the text in [`Options`]): the items and the calls of the
//!    moves, on the narration word times. Each move runs once.
//!
//! **A move starts a lead before its say.** A paragraph can give a lead in seconds
//! ([`Chapter::paragraph_with_lead`], 0 by default): each of its moves starts that much before
//! the first word of its `say`, as an editor cuts the picture a little before the sound (a
//! J-cut). A move never starts before the end of the move before it, or before the frame that
//! the chapter reached (the card, the chapter start): there it starts as early as
//! it can. Only the start moves: the length of the move, the word times and the narration stay
//! the same, and the narration waits only for a move that ends after the first word of the
//! next `say`. `Chapter::move_starts` gives the frame where each move started.
//!
//! **A move takes a share of its say.** A move starts on the first word of its `say`. Each
//! move states its timing ([`Length::parse`]): a share of its `say` (`"25%"`), which scales
//! with the speed of the narration, or a number of seconds (`"3s"`). There is no default.
//!
//! **The function of a move is Manim code, on one scale** (#398). Each part (each `play`, each
//! `wait` and each `fadeAll`) has its Manim length: the run time of a play (its `runTime`, or
//! its longest animation), the seconds of a wait (1 with none), and 1 for a fade. The parts
//! split the length of the move in proportion to their Manim lengths (`split`), so the engine
//! multiplies all the times of the move by one factor. Each part is at least [`MIN_PART`]
//! seconds: a part below it takes [`MIN_PART`], and the others share the rest in proportion.
//! The longer one wins: when the move is shorter than its `say`, the picture holds until the
//! `say` ends; when it is longer (more parts than its length holds at [`MIN_PART`] each), the
//! narration waits, and the next `say` starts when the move ends. [`Chapter::waits`] gives
//! these waits. The engine holds no style rule (#1392): it gives the facts of the clock
//! ([`Chapter::timed_moves`], [`Chapter::timed_paragraphs`], [`Chapter::pace`]) and of the
//! stage after each animation of the order pass ([`Chapter::stage_facts`]), and the rules of
//! a kit read them.
//!
//! **A move runs once, on a tape.** The number of parts of a move is known only when the move
//! ends. So the render pass records each part on a tape that is never shorter than its final
//! length: part `i` gets `max(ceil(L × m_i / (m_1 + … + m_i)), MIN_PART)` frames (`tape`),
//! where `L` is the length of the move and `m` the Manim length of each part. The parts after
//! it, and a floor on another part, can only make the share of part `i` smaller. When the
//! move ends, [`Chapter`] splits the move, and the sink compresses each part to its final
//! frames ([`FrameSink::retime`]): the factor is never above 1, and a part that would stretch
//! is an engine bug at the move.
//!
//! **A move has one clock.** The updaters run on the tape, after the animations of each step
//! ([`STEPS`] for each frame), and they get no time. [`Chapter::time`] in a move is the start of
//! the move plus the Manim seconds played.
//!
//! **The last picture of a chapter fades out.** The last 0.5 seconds of each chapter
//! but the last one of the video are a fade to the background. A last move that ends in these
//! seconds makes the narration wait, so the full picture always shows before the fade
//! ([`Chapter::full_frames`]).
//!
//! Every item takes its place in the chapter file (the JS binding passes the line and
//! column of the call), so errors name it. A rule that the chapter breaks stops it with a
//! [`Diagnostic`]; a text rule that does not stop it is recorded in [`Chapter::problems`], so
//! one run reports them all. Time is
//! counted in whole frames from the chapter start: the narration of a chapter starts at
//! sample 0.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use aula_diagnostic::{Diagnostic, Location};

use aula_mobject::anim::{fade_in, fade_out, shared_curve};
use aula_mobject::camera_effect::{CameraEffect, Change};
use aula_mobject::limits::Breach;
use aula_mobject::rate::Rate;
use aula_mobject::shapes::rectangle;
use aula_mobject::zoomed::Zoomed;
use aula_mobject::{Anim, Color, FRAME_HEIGHT, FRAME_WIDTH, Mob, Stage};

use crate::ambient_motion::AmbientMotion;
use crate::clock::Clock;
use crate::facts::StageFacts;
use crate::narration::{Cue, Narration, sample_at, wait_sample};
use crate::pace::Pace;
use crate::text::{
    ChapterText, EMBED_TAIL, Embed, EmbedKind, Move, ParagraphText, Say, SayPart, has_inline_form,
};

/// The least seconds of one part of a move: below it, the narration waits.
pub const MIN_PART: f64 = 0.5;
/// The seconds of the fade of the last picture of a chapter: the end of the silence at the end of
/// the chapter.
const LAST_FADE: f64 = 0.5;
/// The Manim length of a fade of the canvas in a move, and of a wait with no seconds.
const PART_SECONDS: f64 = 1.0;
/// The fix of a move with no timing or a wrong one.
const TIMING_HINT: &str =
    "add a share of the say (`25%`) or seconds (`3s`) after the note; see How long a move takes";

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
fn length(timing: Option<&str>, place: &Location) -> Result<Length, Diagnostic> {
    let Some(text) = timing else {
        return Err(Diagnostic::error("show: the move has no timing")
            .code("show-no-timing")
            .at(place.clone())
            .hint(TIMING_HINT));
    };
    Length::parse(text).ok_or_else(|| {
        Diagnostic::error(format!("show: `{text}` is not a timing"))
            .code("show-bad-timing")
            .at(place.clone())
            .hint(TIMING_HINT)
    })
}

/// The chapter header: `c.header(Header { heading, metaphor, ambient_motion })`.
pub struct Header<'a> {
    /// The `##` heading, spoken first.
    pub heading: &'a str,
    /// The one recurring picture this chapter is built on.
    pub metaphor: &'a str,
    /// The name of the ambient motion of the chapter ([`crate::ambient_motion::AMBIENT_MOTIONS`]).
    pub ambient_motion: &'a str,
}

/// Receives each drawn frame (the CLI rasterizes and encodes it). In lint mode there is no sink:
/// animations jump to their end state and every check still runs.
pub trait FrameSink {
    /// Called once for each step with the stage's top-level objects: at the time `at` in output
    /// frames, or on the tape of a move (`None`), whose time [`FrameSink::retime`] gives when the
    /// move ends. A step is a frame, or a part of one ([`FrameSink::steps`]).
    fn frame(&mut self, mobjects: &[Mob], at: Option<f64>);
    /// The next `count` calls of [`FrameSink::frame`] are the steps of one play or one wait in
    /// which code can change a shape: [`STEPS`] for each frame. `curve` is the speed curve of all
    /// the animations of the play, when they have the same one and the same length.
    /// [`FrameSink::played`] ends the steps.
    fn steps(&mut self, _count: usize, _curve: Option<Rate>) {}
    /// The move ends: the output times (in frames, not always whole) of its tape steps, the
    /// last `times.len()` steps.
    fn retime(&mut self, _times: &[f64]) {}
    /// The leaves (by id) of the objects in screen space ([`Chapter::add_fixed_in_frame`]). The
    /// ambient motion of the chapter does not move them. Each call adds to the leaves before.
    fn fixed_in_frame(&mut self, _leaves: &[usize]) {}
    /// When the chapter ends: the keys of its ambient motion, which moves every leaf
    /// that is not in screen space ([`crate::ambient_motion::keys`]). No keys: no ambient motion.
    fn ambient_motion(&mut self, _keys: &[crate::ambient_motion::Key]) {}
    /// The chapter uses its camera frame ([`Chapter::camera_frame`]) from the next step on: the sink
    /// reads where it is on each step.
    fn camera_frame(&mut self, _frame: &Mob) {}
    /// The chapter uses the light or the focus of the camera: `leaves` is the group of their leaves
    /// ([`aula_mobject::camera_effect`]), the same one in the whole chapter. The sink reads it on each
    /// step, with the stage.
    fn camera_effects(&mut self, _leaves: &Mob) {}
    /// The chapter uses its zoomed camera ([`Chapter::zoomed`]), with these members, from the next step on: the
    /// sink reads where its view is on each step.
    fn zoomed(&mut self, _zoomed: &Zoomed) {}
    /// The chapter line of the call that draws the next frames.
    fn call(&mut self, _place: &Location) {}
    /// The first limit of the sink that the frames went over (the shapes of a frame, the size of
    /// the recording), once: the chapter stops with its error at the call that drew them.
    fn over(&mut self) -> Option<Breach> {
        None
    }
    /// True when the sink takes the declarations of the animations ([`aula_mobject::declare`]):
    /// then the animations declare, and a play whose animations each declared all that they
    /// change is not stepped between its `begin` and its `finish`.
    fn declares(&self) -> bool {
        false
    }
    /// The clocks and the segments that animations declared, from the next frame
    /// ([`aula_mobject::declare`]). A root clock starts at the next frame.
    fn declare(
        &mut self,
        _clocks: Vec<aula_mobject::declare::DeclaredClock>,
        _segments: Vec<aula_mobject::declare::DeclaredSegment>,
    ) {
    }
    /// The play whose animations declared, or whose steps were given ([`FrameSink::steps`]), ends:
    /// the last call of [`FrameSink::frame`] drew its last step.
    fn played(&mut self) {}
}

/// A clip that the render pass played: where its sound starts, and what it is.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Played {
    /// The path of the file, as the `embed` item has it.
    pub path: String,
    /// The path of its picture, for a sound.
    pub image: Option<String>,
    /// A video, or a sound.
    pub kind: EmbedKind,
    /// The audio sample where the clip starts, on the clock of the picture (after the waits
    /// before it).
    pub start: i64,
    /// The length of the clip in frames.
    pub frames: i64,
}

/// The file behind an `embed` item, as the host read its header: what it is and its length in
/// seconds.
pub type ClipFile = Result<(EmbedKind, f64), String>;

/// Frames per second of a chapter run and of its scene.
pub const FPS: f64 = 60.0;

/// The steps of each frame of a play or a wait in which code can change a shape (an updater,
/// `always_redraw`, an animation of the host): the code runs 240 times each second. The sink keeps
/// only the shapes that the movement needs, so a scene has no fixed rate.
pub const STEPS: i64 = 4;

/// How a chapter runs.
pub struct Options {
    /// Lint: run every check, draw no frames (animations jump to their end).
    pub lint: bool,
}

/// Animations played together (Manim `self.play`).
pub struct Play {
    /// The animations.
    pub anims: Vec<Anim>,
    /// Seconds, the run time of every animation (Manim's `run_time=` of `play`). With `None`,
    /// each animation has its own run time. In a move, it is the Manim length of the play.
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

/// `.run_time(seconds)` on animations (Manim's `run_time=` of `play`).
pub trait Timed {
    /// The animations with run time `seconds`.
    fn run_time(self, seconds: f64) -> Play;
}
impl<T: Into<Play>> Timed for T {
    fn run_time(self, seconds: f64) -> Play {
        Play { run_time: Some(seconds), ..self.into() }
    }
}

/// The pass of a chapter. See the module documentation.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Pass {
    Text,
    Order,
    Render,
}

/// The move that runs now, on its tape (see the module documentation).
struct Moving {
    place: Location,
    /// The length of the move in frames (0 in the order pass).
    frames: i64,
    /// The output frame where the move starts.
    start: i64,
    /// Each part so far.
    parts: Vec<TapePart>,
    /// The sum of the Manim lengths of the parts so far.
    manim: f64,
    /// The Manim seconds played so far: the move clock.
    seconds: f64,
}

/// One part of a move on the tape.
struct TapePart {
    /// Its frames on the tape.
    tape: i64,
    /// Its steps on the tape: its frames, or [`STEPS`] for each one.
    steps: i64,
    /// Its Manim length in seconds: the run time of a play, the seconds of a wait, 1 for a
    /// fade. The split of the move uses it.
    manim: f64,
    /// True for a play ([`TimedMove::at_floor`]).
    play: bool,
    /// True when the light or the focus of the camera is on in one of its steps.
    lit: bool,
}

/// One part of a move, or a call outside a move (the card).
enum Part {
    /// Outside a move: Manim's own run times.
    Free,
    /// In a move: this many frames on the tape (0 in the order pass).
    Of(i64),
}

/// The frames on the tape of a part of `manim` Manim seconds in a move of `frames` frames,
/// when the parts so far (this one too) have `sum` Manim seconds: the most that [`split`] can
/// give it, `ceil(frames × manim / sum)`, and at least `least`.
fn tape(frames: i64, manim: f64, sum: f64, least: i64) -> i64 {
    ((frames as f64 * manim / sum).ceil() as i64).max(least)
}

/// The frames of the parts of a move of `frames` frames, whose Manim lengths are `manims` and
/// whose tapes are `tapes` (`tape`): whole frames that add up to it, in proportion to the
/// Manim lengths, each at least `least` frames.
///
/// A part below `least` takes `least`, and the others share the rest in proportion; again
/// until no part is below. When the parts at `least` each are more than `frames`, each part
/// takes `least` (then the move is longer). Each floor makes the factor of the other parts
/// smaller, so a part never gets more than `frames × m_i / (m_1 + … + m_n)`, and so never more
/// than its tape. The ends of the parts are whole frames, rounded down (a part gets the floor
/// or the ceiling of its share); a frame above the tape of a part, from the rounding of
/// floats, goes to the next part with room.
fn split(frames: i64, manims: &[f64], tapes: &[i64], least: i64) -> Vec<i64> {
    let n = manims.len();
    let total = frames.max(least * n as i64);
    let mut floored = vec![false; n];
    let shares: Vec<f64> = loop {
        let at_least = floored.iter().filter(|&&f| f).count() as f64 * least as f64;
        let rest = total as f64 - at_least;
        let sum: f64 = manims.iter().zip(&floored).filter(|(_, f)| !**f).map(|(m, _)| m).sum();
        let share = |m: f64| if sum > 0.0 { rest * m / sum } else { 0.0 };
        let below: Vec<usize> =
            (0..n).filter(|&i| !floored[i] && share(manims[i]) < least as f64).collect();
        if below.is_empty() {
            break (0..n)
                .map(|i| if floored[i] { least as f64 } else { share(manims[i]) })
                .collect();
        }
        for i in below {
            floored[i] = true;
        }
    };
    // The end of each part: its sum of shares, rounded down to whole frames. A small margin
    // keeps an end that is a whole frame in exact numbers there.
    let mut ends: Vec<i64> = shares
        .iter()
        .scan(0.0, |at, s| {
            *at += s;
            Some((*at + 1e-9).floor() as i64)
        })
        .collect();
    if let Some(last) = ends.last_mut() {
        *last = total;
    }
    let mut finals: Vec<i64> =
        ends.iter().scan(0, |at, &end| Some(end - std::mem::replace(at, end))).collect();
    for i in 0..n {
        let over = finals[i] - tapes[i];
        if over > 0
            && let Some(j) = (1..n).map(|k| (i + k) % n).find(|&j| finals[j] + over <= tapes[j])
        {
            finals[i] -= over;
            finals[j] += over;
        }
    }
    finals
}

/// The output times of the tape steps of a move that starts at output frame `start`, with
/// `finals[i]` final frames for part `i`. Step `k` of the `n` steps of a part shows it at
/// `(k + 1) / n`: its time is that share of the part's frames after the frame before the part, so
/// the last one is on the last frame of the part. A part with more final frames than tape frames
/// would stretch: its tape and final frames are the error.
fn compress(start: i64, parts: &[TapePart], finals: &[i64]) -> Result<Vec<f64>, (i64, i64)> {
    let mut times = Vec::with_capacity(parts.iter().map(|p| p.steps).sum::<i64>() as usize);
    let mut at = start;
    for (part, &frames) in parts.iter().zip(finals) {
        if frames > part.tape {
            return Err((part.tape, frames));
        }
        for k in 0..part.steps {
            times.push((at - 1) as f64 + ((k + 1) * frames) as f64 / part.steps as f64);
        }
        at += frames;
    }
    Ok(times)
}

/// A wait of the narration (the render pass): the audio sample where it waits, its frames,
/// and its item: the move that it waits for, or the `embed` whose clip plays in it (`clip`).
#[derive(Clone, Debug)]
pub(crate) struct Wait {
    pub(crate) at: i64,
    pub(crate) frames: i64,
    pub(crate) clip: bool,
    pub(crate) place: Option<Location>,
}

/// One move on the narrator's clock (the render pass).
#[derive(Clone, Debug, PartialEq)]
pub struct TimedMove {
    /// The chapter line of its `show`.
    pub place: Location,
    /// Its length in seconds.
    pub seconds: f64,
    /// The sum of the Manim lengths of its parts, in seconds.
    pub manim: f64,
    /// True when no play of the move is above the least length of a part ([`MIN_PART`]): its
    /// length is not the choice of the move.
    pub at_floor: bool,
    /// The seconds that the narration waits for this move.
    pub narration_waits: f64,
}

/// One paragraph on the narrator's clock (the render pass).
#[derive(Clone, Debug, PartialEq, Default)]
pub struct TimedParagraph {
    /// The words that the narrator spoke ([`Cue::spoken`]), or none in an estimate.
    pub spoken_words: Option<usize>,
    /// The seconds of its speech: from its first word to the end of its speech.
    pub seconds: f64,
    /// True when the narrator gave the time of each word (not an estimate).
    pub word_times: bool,
    /// The second at which each `say` starts, from the start of its cue, and last the end of
    /// the speech.
    pub says: Vec<f64>,
}

/// One narration chapter being built. See the module documentation.
pub struct Chapter {
    /// The objects on screen.
    pub(crate) stage: Stage,
    pub(crate) cues: Vec<Cue>,
    pub(crate) clock: Clock,
    pub(crate) chapter_frames: i64,
    /// Index of this chapter in the project.
    pub(crate) chapter: usize,
    chapter_count: usize,
    frame: i64,
    /// Outside a move, the part of a frame from `frame` to the step that runs: -0.75 to 0.
    within: f64,
    pub(crate) lint: bool,
    /// The objects in screen space ([`Chapter::add_fixed_in_frame`]).
    pub(crate) fixed_in_frame: Vec<Mob>,
    /// The chapter line of the current call (the item, the `play` or the hold).
    pub(crate) place: Location,
    /// The chapter line that first showed each object, by mobject id (the order pass).
    pub(crate) first_shown: HashMap<usize, Location>,
    /// For each loop, by mobject id, the group of its objects at the start of a round, for the
    /// facts of the stage.
    pub(crate) loops: HashMap<usize, Mob>,
    /// The facts of the last [`Chapter::stage_facts`].
    pub(crate) facts: StageFacts,
    /// The first two animations of the last play that change the same object.
    pub(crate) shared: Option<(usize, usize)>,
    /// Each move on the narrator's clock, in order (the render pass).
    timed: Vec<TimedMove>,
    /// The colour of the frame: the background of the project's theme.
    background: Color,
    sink: Option<Box<dyn FrameSink>>,
    frames_drawn: usize,
    finished: bool,
    report: Vec<Diagnostic>,
    problems: Vec<Diagnostic>,
    pass: Pass,
    /// The text written so far in this pass.
    pub(crate) written: ChapterText,
    /// The narration of the chapter on the audio clock (the render pass).
    pub(crate) narration: Narration,
    /// The moves (`show` and `open`) written so far.
    moves: usize,
    /// The move that runs now, until the next item.
    moving: Option<Moving>,
    /// The frames of the current `say`, from its first word to the first word of the next
    /// `say`, or to the end of the speech of its paragraph (the render pass).
    say_frames: i64,
    /// The last move: the narration waits for it.
    last_move: Option<Location>,
    /// The lead of the current paragraph, in frames: its moves start this far before the first
    /// word of their `say` (the render pass).
    lead: i64,
    /// The frame where each move started, in order (the render pass).
    pub(crate) starts: Vec<i64>,
    /// The frames in which the light or the focus of the camera is on, in order (the render pass).
    pub(crate) lights: Vec<Range<i64>>,
    /// The frames that the narration waited so far: the picture is this far after the audio.
    pub(crate) delay: i64,
    /// Each wait of the narration: the audio sample where it waits, its frames, and what it
    /// waits for.
    pub(crate) waits: Vec<Wait>,
    /// The chapter line of each move, in order (the render pass).
    pub(crate) start_places: Vec<Location>,
    /// The pace of the chapter, after [`Chapter::finish`] (the render pass).
    pace: Option<Pace>,
    /// The clips that played, in order.
    played: Vec<Played>,
    /// A Manim `construct`: no narration, no card. [`Chapter::finish`] does not pad.
    scene: bool,
    /// The ambient motion of the chapter (`off` until the header gives one).
    ambient_motion: &'static AmbientMotion,
    /// The first step of the call that runs where the camera frame had another shape than the screen.
    camera_breach: Option<Breach>,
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
            cues: vec![],
            clock: Clock { rate: 1.0, fps: 1.0 },
            chapter_frames: 0,
            chapter,
            chapter_count,
            frame: 0,
            within: 0.0,
            lint: true,
            fixed_in_frame: vec![],
            place: Location::default(),
            first_shown: HashMap::new(),
            loops: HashMap::new(),
            facts: StageFacts::default(),
            shared: None,
            timed: vec![],
            background,
            sink: None,
            frames_drawn: 0,
            finished: false,
            report: vec![],
            problems: vec![],
            pass: Pass::Render,
            written: ChapterText::default(),
            narration: Narration { sample_rate: 1.0, end_frame: 0, cues: vec![] },
            moves: 0,
            moving: None,
            say_frames: 0,
            last_move: None,
            lead: 0,
            starts: vec![],
            lights: vec![],
            delay: 0,
            waits: vec![],
            start_places: vec![],
            pace: None,
            played: vec![],
            scene: false,
            ambient_motion: AmbientMotion::off(),
            camera_breach: None,
        }
    }

    /// A Manim `construct`. `play` and `wait` run back to back from t = 0, at 60 frames a
    /// second. There is no narration, no card. The background is
    /// black. [`Chapter::finish`] does not pad and does not require a paragraph.
    pub fn scene(sink: Option<Box<dyn FrameSink>>) -> Chapter {
        let black = Color::hex("#000000");
        Chapter {
            clock: Clock { rate: 1.0, fps: FPS },
            lint: false,
            sink,
            scene: true,
            ..Chapter::blank(0, 1, black)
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
        let clock = Clock { rate: narration.sample_rate, fps: FPS };
        Chapter {
            narration: narration.clone(),
            cues: narration.cues.clone(),
            clock,
            chapter_frames: clock.frame(narration.end_frame),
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
            ..Chapter::blank(chapter, chapter_count, aula_mobject::color::BLACK)
        }
    }

    /// The order pass of chapter `chapter` of `chapter_count` (`aula check`): the items and the
    /// moves with no narration, no clock and no frames. Each animation jumps to its end, and
    /// the checks look at the picture after it. The picture is on frames of colour
    /// `background` (the theme's `picture.background`, as in the render pass): the contrast
    /// check reads the backdrop from it.
    pub fn order_pass(chapter: usize, chapter_count: usize, background: Color) -> Chapter {
        Chapter { pass: Pass::Order, ..Chapter::blank(chapter, chapter_count, background) }
    }

    /// Each wait of the narration (the render pass): the audio sample where the narration
    /// waits for a move, and the samples that it waits.
    pub fn waits(&self) -> Vec<(i64, i64)> {
        self.waits.iter().map(|w| (w.at, self.clock.sample(w.frames))).collect()
    }

    /// The clips that played (the render pass), in order.
    pub fn played(&self) -> &[Played] {
        &self.played
    }

    /// The frame where each move (each `show` and `open`) started, in order, from the chapter
    /// start (the render pass): the first word of its `say`, less the lead of its paragraph,
    /// or later when the move before it, or the card, ends later.
    #[cfg(any(test, feature = "test-support"))]
    pub fn move_starts(&self) -> &[i64] {
        &self.starts
    }

    /// The narration on the clock of the picture (the render pass): each cue and word after a
    /// wait comes later by the wait.
    pub fn narration(&self) -> Narration {
        self.narration.delayed(&self.waits())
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

    /// Records the chapter line of the current call: the facts of the stage and the sink name it.
    fn here(&mut self, place: &Location) -> Location {
        if let Some(sink) = self.sink.as_mut() {
            sink.call(place);
        }
        self.place = place.clone();
        place.clone()
    }

    /// The text problems recorded so far (each one did not stop the chapter).
    pub fn problems(&self) -> &[Diagnostic] {
        &self.problems
    }

    fn problem(&mut self, code: &str, message: String, place: &Location, hint: &str) {
        self.problems.push(Diagnostic::error(message).code(code).at(place.clone()).hint(hint));
    }

    fn current(&mut self, call: &str, place: &Location) -> Result<&mut ParagraphText, Diagnostic> {
        if self.written.paragraphs.is_empty() {
            return Err(Diagnostic::error(format!("{call}: called before the first paragraph()"))
                .code("before-first-paragraph")
                .at(place.clone())
                .hint("start the paragraph first: paragraph()"));
        }
        Ok(self.written.paragraphs.last_mut().unwrap())
    }

    // --- the items ------------------------------------------------------------

    /// The chapter header: its heading (spoken first) and its metaphor. The runner calls it
    /// once, before the chapter body. The engine draws no card: in the render pass, the runner
    /// draws it after this header, with [`Chapter::heading_cue`].
    pub fn header(&mut self, place: &Location, header: Header) {
        let heading = vec![SayPart::plain(header.heading)];
        self.header_parts(place, heading, header.metaphor, Some(header.ambient_motion));
    }

    /// [`Chapter::header`] with a heading that is a `say`: its parts. The cards show the written
    /// text, and the narrator reads the parts. `ambient_motion` is the name of the ambient motion: none, or a name that aula does not
    /// know, is a problem, and the chapter has no ambient motion.
    pub fn header_parts(
        &mut self,
        place: &Location,
        heading: Vec<SayPart>,
        metaphor: &str,
        ambient_motion: Option<&str>,
    ) {
        let place = self.here(place);
        let hint = format!(
            "give the chapter an ambient motion, one of {}: AulaChapter({{ heading, metaphor, ambientMotion: \"breathe\", timeline }}); see Ambient motion in the Chapters page",
            AmbientMotion::names()
        );
        match ambient_motion.map(|name| (name, AmbientMotion::named(name))) {
            None => self.problem(
                "chapter-no-ambient-motion",
                "AulaChapter: the chapter has no ambient motion".into(),
                &place,
                &hint,
            ),
            Some((name, None)) => self.problem(
                "chapter-bad-ambient-motion",
                format!("AulaChapter: {name:?} is not an ambient motion"),
                &place,
                &hint,
            ),
            Some((_, Some(ambient_motion))) => self.ambient_motion = ambient_motion,
        }
        let text = crate::text::written(&heading);
        if text.trim().is_empty() {
            self.problem(
                "empty-heading",
                "AulaChapter: empty heading".into(),
                &place,
                "the heading is spoken first: give it a few words",
            );
        }
        self.written.place = Some(place);
        self.written.heading = text;
        self.written.heading_parts = heading;
        self.written.metaphor = metaphor.to_string();
    }

    /// Starts a paragraph (one narration cue) with its notes, and no lead: each of its moves
    /// starts on the first word of its `say`.
    pub fn paragraph(
        &mut self,
        place: &Location,
        notes: Vec<(String, Vec<String>)>,
    ) -> Result<(), Diagnostic> {
        self.paragraph_with_lead(place, notes, 0.0, None)
    }

    /// Starts a paragraph (one narration cue) with its notes, its lead and its own pause
    /// ([`ParagraphText::pause`]): each of its moves starts `lead` seconds (0 or more,
    /// rounded to whole frames) before the first word of its `say`, but never before the end of
    /// the move before it or before the frame that the chapter reached. See the module documentation.
    pub fn paragraph_with_lead(
        &mut self,
        place: &Location,
        notes: Vec<(String, Vec<String>)>,
        lead: f64,
        pause: Option<f64>,
    ) -> Result<(), Diagnostic> {
        self.end_move()?;
        // The paragraph before ends now: its last frame is its slide (#1262).
        self.slide_empty_check();
        let place = self.here(place);
        if !lead.is_finite() || lead < 0.0 {
            return Err(Diagnostic::error("paragraph: lead must be a number of 0 or more")
                .code("paragraph-bad-lead")
                .at(place)
                .hint("give the seconds that each move starts before its words, as 0.1, or 0 for no lead"));
        }
        self.lead = self.clock.frames(lead);
        if let Some(before) = self.written.paragraphs.last().filter(|p| p.says.is_empty()) {
            let at = before.place.clone().unwrap_or_default();
            return Err(Diagnostic::error("the paragraph before has no say")
                .code("paragraph-no-say")
                .at(at)
                .related("next paragraph", place)
                .hint("each paragraph is one narration cue: give it at least one say"));
        }
        self.written.paragraphs.push(ParagraphText {
            place: Some(place),
            notes,
            pause,
            says: vec![],
            moves: vec![],
            embeds: vec![],
        });
        if self.pass == Pass::Render {
            let cue = self.written.paragraphs.len();
            let Some(item) = self.cues.get(cue) else {
                return Err(Diagnostic::error(format!(
                    "paragraph {cue} has no cue in the narration"
                ))
                .code("paragraph-no-cue")
                .at(self.place.clone()));
            };
            // The first say starts on the first word of the speech: its move can lead it.
            let at = self.frame_of(item.speech_start_frame) + self.delay - self.lead;
            self.wait_frames(at - self.frame);
        }
        Ok(())
    }

    /// The next words of the narration, on one line. The move after it starts on its
    /// first word.
    pub fn say(&mut self, place: &Location, text: &str) -> Result<(), Diagnostic> {
        self.say_parts(place, vec![SayPart::plain(text)])
    }

    /// A `say` with `pronounce` words: the written text is each part as written. The narrator reads the parts.
    pub fn say_parts(&mut self, place: &Location, parts: Vec<SayPart>) -> Result<(), Diagnostic> {
        self.end_move()?;
        let place = self.here(place);
        let written = crate::text::written(&parts);
        let text = written.as_str();
        if text.trim().is_empty() {
            self.problem(
                "empty-say",
                "say: empty text".into(),
                &place,
                "give the next words of the narration, or delete the say",
            );
        } else if let Some(found) = latex_in(text) {
            self.problem(
                "say-latex",
                format!("say: the text has LaTeX ({found}); the narration speaks say text as it is"),
                &place,
                "write the math as words (\"P at time t\", \"a over b\"), and draw the formula with m.MathTex",
            );
        } else if text.trim() != text {
            self.problem(
                "say-spaces",
                format!("say: text has spaces at its start or end: {text:?}"),
                &place,
                "says are joined with one space: remove the outer spaces",
            );
        }
        let p = self.current("say", &place)?;
        // The G2P reads the inline form `[word](/phonemes/)` as phonemes. Only `pronounce` makes
        // it: in the written text it is a mistake, also when it starts in the say before.
        let before = p.text();
        let inline = !has_inline_form(&before) && has_inline_form(&format!("{before} {text}"));
        p.says.push(Say { place: place.clone(), text: text.to_string(), parts });
        if inline {
            self.problem(
                "say-inline-form",
                "say: the text has the form `[…](/…/)`, which aula uses for a reading: the narrator would not say it as it is written".into(),
                &place,
                "to give a word a reading, use pronounce: ${pronounce(\"word\", { say: \"…\" })}",
            );
        }
        if self.pass != Pass::Render {
            return Ok(());
        }
        let p = self.written.paragraphs.last().unwrap();
        let start = p.first_word(p.says.len() - 1);
        // The next say starts on the word after this say; past the last word is the end of the
        // speech.
        let end = p.first_word(p.says.len());
        let cue = &self.cues[self.written.paragraphs.len()];
        let (first, next) = (sample_at(cue, start), sample_at(cue, end));
        // A wait for the first word of a sentence is at the start of the samples of the
        // sentence: they keep some of the voice's audio before its first sound (a soft onset),
        // and a wait must not come between that audio and its sound.
        let wait_at = wait_sample(cue, start);
        self.say_frames = self.frame_of(next) - self.frame_of(first);
        let at = self.frame_of(first) + self.delay;
        // The narration waits only for a move that ends after the first word. A move that ends
        // in the lead only makes the next move start later.
        if self.frame > at {
            self.narration_waits(wait_at, self.frame - at);
        }
        self.wait_frames(at - self.lead - self.frame);
        Ok(())
    }

    /// The narration waits `frames` at audio sample `sample` for the last move: the picture
    /// runs on, and the audio after it comes later.
    fn narration_waits(&mut self, sample: i64, frames: i64) {
        self.delay += frames;
        self.waits.push(Wait { at: sample, frames, clip: false, place: self.last_move.clone() });
        // The move that the narration waits for is the last one that ended.
        if self.last_move.is_some()
            && let Some(last) = self.timed.last_mut()
        {
            last.narration_waits += self.clock.frame_seconds(frames);
        }
    }

    fn note(
        &mut self,
        place: Location,
        note: &str,
        timing: &str,
        done: bool,
    ) -> Result<(), Diagnostic> {
        if note.trim().is_empty() {
            self.problem(
                "show-empty-note",
                "show: empty note".into(),
                &place,
                "the note says what changes on screen, in one line",
            );
        }
        let p = self.current("show", &place)?;
        let Some(say) = p.says.len().checked_sub(1) else {
            return Err(Diagnostic::error("show: called before the first say of its paragraph")
            .code("show-before-say")
            .at(place)
            .hint("a move starts on the first word of the say above it: put this show below the first say"));
        };
        if let Some(before) = p.embeds.last().filter(|e| e.say == say) {
            let before = before.place.clone();
            return Err(Diagnostic::error("show: the say above has an embed")
                .code("show-after-embed")
                .at(place)
                .related("its embed", before)
                .hint("the clip plays after its say, and the moves of that say are above it: put this show below the next say"));
        }
        if let Some(before) = p.moves.last().filter(|m| m.say == say) {
            let before = before.place.clone();
            return Err(Diagnostic::error("show: the say above already has a move")
                .code("show-duplicate-move")
                .at(place)
                .related("its move", before)
                .hint("a say has one move: split the say at the word where this move starts, or join the two moves"));
        }
        p.moves.push(Move { place, note: note.to_string(), timing: timing.to_string(), done, say });
        Ok(())
    }

    /// A prepared clip, after the `say` above it: the narration is silent for the clip and
    /// `EMBED_TAIL` frames, then the next `say` starts. `file` is what the host read in the file
    /// header: a problem is an error at this item, and the chapter goes on.
    pub fn embed(
        &mut self,
        place: &Location,
        note: &str,
        path: &str,
        image: Option<&str>,
        file: ClipFile,
    ) -> Result<(), Diagnostic> {
        self.end_move()?;
        let place = self.here(place);
        if note.trim().is_empty() {
            self.problem(
                "embed-empty-note",
                "embed: empty note".into(),
                &place,
                "the note says what the clip shows, in one line",
            );
        }
        let (kind, seconds) = match file {
            Ok(found) => found,
            Err(message) => {
                self.problem(
                    "embed-file",
                    message,
                    &place,
                    "give a file of the project folder: an MP4 or WebM video, or a WAV or MP3 sound with a PNG or JPEG image",
                );
                (EmbedKind::Sound, 0.0)
            }
        };
        let p = self.current("embed", &place)?;
        let Some(say) = p.says.len().checked_sub(1) else {
            return Err(Diagnostic::error("embed: called before the first say of its paragraph")
                .code("embed-before-say")
                .at(place)
                .hint("a clip plays after a say: put this embed below it"));
        };
        if let Some(before) = p.embeds.last().filter(|e| e.say == say) {
            let before = before.place.clone();
            return Err(Diagnostic::error("embed: the say above already has an embed")
                .code("embed-duplicate")
                .at(place)
                .related("its embed", before)
                .hint("a say has one embed: put the second one after another say"));
        }
        let frames = Clock { rate: 1.0, fps: FPS }.cover(seconds);
        let embed = Embed {
            place: place.clone(),
            note: note.to_string(),
            path: path.to_string(),
            image: image.map(str::to_string),
            kind,
            frames,
            say,
        };
        p.embeds.push(embed);
        if self.pass != Pass::Render {
            return Ok(());
        }
        let p = self.written.paragraphs.last().unwrap();
        // The clip plays before the next sentence, also before the audio that its samples keep
        // before its first sound.
        let next =
            wait_sample(&self.cues[self.written.paragraphs.len()], p.first_word(p.says.len()));
        let at = self.frame_of(next) + self.delay;
        if self.frame > at {
            self.narration_waits(next, self.frame - at);
        }
        self.wait_frames(self.frame_of(next) + self.delay - self.frame);
        let start = next + self.waits().iter().map(|&(_, samples)| samples).sum::<i64>();
        let held = frames + EMBED_TAIL;
        self.delay += held;
        self.waits.push(Wait { at: next, frames: held, clip: true, place: Some(place.clone()) });
        self.played.push(Played {
            path: path.to_string(),
            image: image.map(str::to_string),
            kind,
            start,
            frames,
        });
        self.wait_frames(held);
        Ok(())
    }

    /// An open move (a `show` with no move function): its text is the storyboard note, and
    /// `timing` its timing text ([`Length::parse`]; `None` is an error). It runs as a hold;
    /// `aula check` counts it.
    pub fn open(
        &mut self,
        place: &Location,
        note: &str,
        timing: Option<&str>,
    ) -> Result<(), Diagnostic> {
        self.end_move()?;
        let place = self.here(place);
        let length = length(timing, &place)?;
        self.note(place.clone(), note, timing.unwrap_or_default(), false)?;
        self.start_move(place, length)
    }

    /// A move: its storyboard note and its timing text ([`Length::parse`]; `None` is an
    /// error); the calls of its move function follow (none for a hold).
    pub fn show(
        &mut self,
        place: &Location,
        note: &str,
        timing: Option<&str>,
    ) -> Result<(), Diagnostic> {
        self.end_move()?;
        let place = self.here(place);
        let length = length(timing, &place)?;
        self.note(place.clone(), note, timing.unwrap_or_default(), true)?;
        self.start_move(place, length)
    }

    /// Starts the move at `place`, of length `length`: its parts go on a tape until the move
    /// ends ([`Chapter::end_move`]).
    fn start_move(&mut self, place: Location, length: Length) -> Result<(), Diagnostic> {
        self.moves += 1;
        if self.pass == Pass::Text {
            return Ok(());
        }
        let frames = match (self.pass, length) {
            (Pass::Render, Length::Share(share)) => {
                (share * self.say_frames as f64).round_ties_even() as i64
            }
            (Pass::Render, Length::Seconds(seconds)) => self.clock.frames(seconds),
            _ => 0,
        };
        self.last_move = Some(place.clone());
        if self.pass == Pass::Render {
            self.starts.push(self.frame);
            self.start_places.push(place.clone());
        }
        self.moving = Some(Moving {
            place,
            frames,
            start: self.frame,
            parts: vec![],
            manim: 0.0,
            seconds: 0.0,
        });
        Ok(())
    }

    /// The next part of the move that runs, of `manim` Manim seconds (`play`: true for a
    /// play), or [`Part::Free`] outside a move. In the render pass, the part gets its frames on
    /// the tape: the most that the split can give it (`tape`).
    fn next_part(&mut self, manim: f64, play: bool) -> Part {
        let least = self.clock.frames(MIN_PART);
        let render = self.pass == Pass::Render;
        let Some(moving) = self.moving.as_mut() else { return Part::Free };
        moving.manim += manim;
        let tape = if render { tape(moving.frames, manim, moving.manim, least) } else { 0 };
        moving.parts.push(TapePart { tape, steps: tape, manim, play, lit: false });
        Part::Of(tape)
    }

    /// Ends the move that runs, if any. The render pass splits its length into its parts, and
    /// compresses the tape of each part to its final frames. An engine bug when a part is longer than its tape.
    fn end_move(&mut self) -> Result<(), Diagnostic> {
        let Some(moving) = self.moving.take() else { return Ok(()) };
        if self.pass != Pass::Render {
            return Ok(());
        }
        let least = self.clock.frames(MIN_PART);
        let manims: Vec<f64> = moving.parts.iter().map(|p| p.manim).collect();
        let tapes: Vec<i64> = moving.parts.iter().map(|p| p.tape).collect();
        let finals = split(moving.frames, &manims, &tapes, least);
        let times = compress(moving.start, &moving.parts, &finals).map_err(|(tape, frames)| {
            Diagnostic::error(format!(
                "a part of this move takes {frames} frames, more than its {tape} frames on the tape: an engine bug"
            ))
            .code("engine-part-tape")
            .at(moving.place.clone())
        })?;
        self.timed.push(TimedMove {
            place: moving.place.clone(),
            seconds: self.clock.frame_seconds(finals.iter().sum::<i64>()),
            manim: moving.manim,
            at_floor: !moving.parts.iter().zip(&finals).any(|(p, &f)| p.play && f > least),
            narration_waits: 0.0,
        });
        let at = moving.start + finals.iter().sum::<i64>();
        if !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            sink.retime(&times);
            self.frames_drawn += (at - moving.start) as usize;
        }
        let mut end = moving.start;
        for (part, frames) in moving.parts.iter().zip(finals) {
            let start = end;
            end += frames;
            if part.lit {
                self.light(start..end);
            }
        }
        self.frame = at;
        Ok(())
    }

    /// The light or the focus of the camera is on in `frames`, which are after those of each call before.
    fn light(&mut self, frames: Range<i64>) {
        match self.lights.last_mut() {
            Some(last) if last.end == frames.start => last.end = frames.end,
            _ => self.lights.push(frames),
        }
    }

    // --- frames ---------------------------------------------------------------

    pub(crate) fn frame_of(&self, sample: i64) -> i64 {
        self.clock.frame(sample)
    }

    /// Chapter-relative seconds of an audio sample, on the frame grid.
    pub(crate) fn seconds(&self, sample: i64) -> f64 {
        self.clock.frame_seconds(self.frame_of(sample))
    }

    /// Seconds since the chapter start. In a move, the move clock: the start of the move plus
    /// the Manim seconds played.
    pub fn time(&self) -> f64 {
        let played = self.moving.as_ref().map_or(0.0, |m| m.seconds);
        self.clock.frame_seconds(self.frame) + self.within / FPS + played
    }

    /// The chapter's length in seconds: the narration and its waits.
    #[cfg(any(test, feature = "test-support"))]
    pub fn chapter_seconds(&self) -> f64 {
        self.clock.frame_seconds(self.chapter_frames + self.delay)
    }

    /// Frames handed to the sink so far.
    pub fn frames_drawn(&self) -> usize {
        self.frames_drawn
    }

    /// The engine errors that did not stop the chapter, after [`Chapter::finish`]: an empty
    /// slide (`slide-empty`).
    pub fn report(&self) -> &[Diagnostic] {
        &self.report
    }

    /// The slide check of the last paragraph written so far (#1262): the last frame of a
    /// paragraph is its slide, so when that paragraph ends with no object of the author on
    /// the stage (an object in screen space, such as the notice, does not count), it is an error
    /// at its last move.
    fn slide_empty_check(&mut self) {
        if self.pass == Pass::Text || self.scene {
            return;
        }
        let Some(paragraph) = self.written.paragraphs.last() else { return };
        if paragraph.says.is_empty() {
            return;
        }
        // A paragraph with no move of its own function (every move open, an animatic) has no
        // picture drawn at all yet: `aula check` counts its open moves instead. A paragraph
        // whose moves ran and left the stage empty is checked.
        if paragraph.moves.iter().all(|m| !m.done) {
            return;
        }
        let place = paragraph
            .moves
            .last()
            .map_or_else(|| paragraph.place.clone().unwrap_or_default(), |m| m.place.clone());
        let fixed: HashSet<usize> =
            self.fixed_in_frame.iter().flat_map(Mob::family).map(|m| m.id()).collect();
        let shown = self.stage.family().iter().any(|m| {
            !fixed.contains(&m.id())
                && (m.has_points() || m.is_image())
                && m.drawn_fill_opacity().max(m.stroke_opacity()) > 0.001
        });
        if !shown {
            self.report.push(
                Diagnostic::error("this paragraph ends with no picture: its last frame is empty")
                    .code("slide-empty")
                    .at(place)
                    .hint(
                        "keep the picture to the end of the paragraph, and remove it in the first \
                         move of the next paragraph",
                    ),
            );
        }
    }

    /// Starts a play or a wait of `frames` frames: its steps, [`STEPS`] for each frame when code
    /// can change a shape in it (`stepped`), else one. `curve` is that of its animations
    /// ([`FrameSink::steps`]).
    fn start_steps(&mut self, frames: i64, stepped: bool, tape: bool, curve: Option<Rate>) -> i64 {
        if !stepped {
            return frames;
        }
        let count = frames * STEPS;
        if tape && let Some(part) = self.moving.as_mut().and_then(|m| m.parts.last_mut()) {
            part.steps = count;
        }
        if let Some(sink) = self.sink.as_mut() {
            sink.steps(count as usize, curve);
        }
        count
    }

    /// Draws one step: step `k` of `count` of a play or a wait of `frames` frames, on the `tape`
    /// of a move or after the last output frame.
    fn advance(&mut self, k: i64, count: i64, frames: i64, tape: bool) {
        let drawing = !self.lint && self.sink.is_some();
        let Some(moving) = self.moving.as_mut().filter(|_| tape) else {
            let per_frame = count / frames;
            self.within = (k % per_frame + 1) as f64 / per_frame as f64 - 1.0;
            self.update_stage();
            if drawing && let Some(sink) = self.sink.as_mut() {
                sink.frame(self.stage.mobjects(), Some(self.frame as f64 + self.within));
            }
            if self.within == 0.0 {
                self.frames_drawn += usize::from(drawing);
                if self.stage.has_camera_effect() {
                    self.light(self.frame..self.frame + 1);
                }
                self.frame += 1;
            }
            return;
        };
        let manim = moving.parts.last().map_or(0.0, |p| p.manim);
        moving.seconds += manim * ((k + 1) as f64 / count as f64 - k as f64 / count as f64);
        self.update_stage();
        let lit = self.stage.has_camera_effect();
        if let Some(part) = self.moving.as_mut().and_then(|m| m.parts.last_mut()) {
            part.lit |= lit;
        }
        if drawing && let Some(sink) = self.sink.as_mut() {
            sink.frame(self.stage.mobjects(), None);
        }
    }

    /// Runs the updaters of a step, looks at the shape of the camera frame on it, and gives the zoomed camera
    /// the place of its small frame.
    fn update_stage(&mut self) {
        self.stage.update();
        if let Some(zoomed) = self.stage.used_zoomed() {
            zoomed.follow();
        }
        if self.camera_breach.is_none() {
            self.camera_breach = self.stage.check_camera_frame().err();
        }
        self.send_camera_effects();
    }

    /// Holds the picture (Manim `wait`) for `seconds`, 1 by default. In a move it is one part
    /// of the move, of `seconds` Manim seconds (above 0). Outside a move (the card), it holds
    /// for `seconds` (0 or more, rounded to whole frames).
    pub fn hold(&mut self, place: &Location, seconds: Option<f64>) -> Result<(), Diagnostic> {
        let place = self.here(place);
        let moving = self.moving.is_some();
        if seconds.is_some_and(|x| !x.is_finite() || x < 0.0 || (moving && x == 0.0)) {
            let message = if moving {
                "s.wait: duration must be a number above 0"
            } else {
                "s.wait: duration must be a number of 0 or more"
            };
            return Err(Diagnostic::error(message).code("wait-bad-duration").at(place).hint(
                "write the seconds of the wait in Manim, as s.wait(0.5), or s.wait() for 1 second",
            ));
        }
        self.renew_leaves();
        match self.next_part(seconds.unwrap_or(PART_SECONDS), false) {
            Part::Of(tape) => self.tape_frames(tape),
            Part::Free => self.wait(seconds.unwrap_or(1.0)),
        }
        self.within_limits(&place)
    }

    /// [`Chapter::hold`] outside a move, without moving the chapter line (the engine's own
    /// waits).
    fn wait(&mut self, seconds: f64) {
        self.wait_frames(self.clock.frames(seconds));
    }

    /// Holds the picture for `frames` frames (none when 0 or less). Only the render pass has
    /// a clock.
    fn wait_frames(&mut self, frames: i64) {
        self.hold_frames(frames, false);
    }

    /// Holds the picture for `frames` frames of the tape of a move.
    fn tape_frames(&mut self, frames: i64) {
        self.hold_frames(frames, true);
    }

    /// Holds the picture for `frames` frames. The updaters run on each step.
    fn hold_frames(&mut self, frames: i64, tape: bool) {
        if self.pass != Pass::Render || frames <= 0 {
            return;
        }
        let drawing = !self.lint && self.sink.is_some();
        let stepped = drawing && aula_mobject::mobject::updaters_alive() > 0;
        let count = self.start_steps(frames, stepped, tape, None);
        for k in 0..count {
            self.advance(k, count, frames, tape);
        }
        if stepped && let Some(sink) = self.sink.as_mut() {
            sink.played();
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

    /// The objects in world space on the stage, without those in screen space (Manim
    /// `Scene.mobjects`).
    pub fn mobjects(&self) -> Vec<Mob> {
        let fixed: Vec<Mob> = self.fixed_in_frame.iter().flat_map(Mob::family).collect();
        self.stage.mobjects().iter().filter(|m| !fixed.contains(m)).cloned().collect()
    }

    /// Removes every object in world space now, with no animation (Manim
    /// `Scene.clear`).
    pub fn clear_stage(&mut self) {
        let fixed: Vec<Mob> = self.fixed_in_frame.iter().flat_map(Mob::family).collect();
        self.stage.retain(|m| fixed.contains(m));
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

    /// Plays animations together until the longest ends. In a move, the play is one part
    /// of the move, of its Manim length: the longest animation lasts the part, and the others
    /// keep their length in proportion. Outside a move (the card), each animation has its run
    /// time (whole frames, at least one). The order pass then records what it showed.
    pub fn play(&mut self, place: &Location, play: impl Into<Play>) -> Result<(), Diagnostic> {
        let place = self.here(place);
        let play = play.into();
        if play.run_time.is_some_and(|x| !x.is_finite() || x <= 0.0) {
            return Err(Diagnostic::error("s.play: runTime must be a number above 0")
                .code("play-bad-runtime")
                .at(place)
                .hint("write the seconds of the play in Manim, as { runTime: 2 }, or no runTime"));
        }
        // The Manim length of the play: its run time, or the longest run time of its animations.
        let natural = play.anims.iter().map(|a| a.length()).fold(0.0, f64::max);
        let longest = if natural > 0.0 { natural } else { aula_mobject::anim::RUN_TIME };
        let part = self.next_part(play.run_time.unwrap_or(longest), true);
        if self.pass == Pass::Order {
            self.shared = shared_object(&play.anims);
        }
        let frames = match part {
            Part::Free => None,
            Part::Of(tape) => Some(tape),
        };
        self.renew_leaves();
        self.play_now(play, frames);
        self.within_limits(&place)
    }

    /// Gives the sink the leaves of the objects in screen space and of the zoomed camera as they are now, before
    /// a call draws frames: such an object can get new leaves after its call (`become` in an updater), and
    /// the limit of the shapes of a frame does not count those in screen space.
    fn renew_leaves(&mut self) {
        if let Some(zoomed) = self.stage.used_zoomed() {
            zoomed.follow();
        }
        if self.pass == Pass::Render
            && !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            let leaves: Vec<usize> =
                self.fixed_in_frame.iter().flat_map(Mob::family).map(|m| m.id()).collect();
            sink.fixed_in_frame(&leaves);
            sink.fixed_in_frame(&self.stage.effects_of(&leaves));
            if let Some(zoomed) = self.stage.used_zoomed() {
                sink.zoomed(zoomed);
            }
        }
    }

    /// Gives the sink the leaves of the light and of the focus, once the chapter has them.
    fn send_camera_effects(&mut self) {
        if !self.lint
            && let Some(leaves) = self.stage.camera_effects()
            && let Some(sink) = self.sink.as_mut()
        {
            sink.camera_effects(leaves);
        }
    }

    /// The error of a loop that an animation gave another shape, of a camera frame that has not the
    /// shape of the screen, or of the first limit of the sink that the frames drawn so far went over,
    /// at `place`: the call that drew them.
    fn within_limits(&mut self, place: &Location) -> Result<(), Diagnostic> {
        let looping = aula_mobject::looping::take_breach().err();
        let camera = self.camera_breach.take();
        let camera = camera.or_else(|| self.stage.check_camera_frame().err());
        let sink = || self.sink.as_mut().and_then(|sink| sink.over());
        match looping.or(camera).or_else(sink) {
            None => Ok(()),
            Some(b) => {
                Err(Diagnostic::error(b.message).code(b.code).at(place.clone()).hint(b.hint))
            }
        }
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

    /// Plays now, wherever the narration is: for `part` frames of the tape of a move, or for
    /// the run times of its animations (`None`).
    fn play_now(&mut self, play: impl Into<Play>, part: Option<i64>) {
        let Play { mut anims, run_time } = play.into();
        match self.pass {
            Pass::Text => {
                self.settle(anims);
                return;
            }
            Pass::Order => {
                self.settle(anims);
                // The updaters see the end of the play once.
                self.stage.update();
                self.note_shown();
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
                seconds
                    .iter()
                    .map(|&s| {
                        let share = if longest > 0.0 { s / longest } else { 1.0 };
                        ((share * frames as f64).round_ties_even() as i64).max(1)
                    })
                    .collect()
            }
            None => seconds.iter().map(|&s| self.clock.frames(s).max(1)).collect(),
        };
        let frames = match part {
            Some(frames) => frames.max(1),
            None => lengths.iter().copied().max().unwrap_or_else(|| {
                self.clock.frames(run_time.unwrap_or(aula_mobject::anim::RUN_TIME)).max(1)
            }),
        };
        for a in &anims {
            if let Some(m) = a.0.mobject()
                && !self.stage.contains(&m)
            {
                self.stage.add(&m);
            }
        }
        let skip = self.lint || self.sink.is_none();
        let declaring = !skip && self.sink.as_ref().is_some_and(|s| s.declares());
        self.stage.outbox.record(declaring);
        for (a, &length) in anims.iter_mut().zip(&lengths) {
            let root = self.stage.outbox.root(length as usize);
            self.stage.outbox.run_on(root);
            a.0.begin(&mut self.stage);
        }
        self.stage.outbox.run_on(None);
        // The leaves of a new light on an area in screen space are in screen space too.
        self.renew_leaves();
        // A play whose animations declared all that they change, with no updater, no object of two
        // animations, no route that moves and no light on a shape that moves, needs no step: the sink
        // computes its frames.
        let step = !skip
            && !(declaring
                && anims.iter().all(|a| a.0.declared())
                && aula_mobject::mobject::updaters_alive() == 0
                && !self.stage.outbox.moves_a_route()
                && !self.stage.outbox.reads_steps()
                && !self.stage.moves_an_area(&anims)
                && shared_object(&anims).is_none());
        let together = lengths.iter().all(|&length| length == frames);
        let curve = if step && together { shared_curve(&anims) } else { None };
        let count = self.start_steps(frames, step, part.is_some(), curve);
        let per_frame = count / frames;
        self.stage.outbox.in_steps(per_frame as usize);
        self.send_declared();
        for k in 0..count {
            if step {
                for (a, &length) in anims.iter_mut().zip(&lengths) {
                    let length = length * per_frame;
                    if k < length {
                        a.0.interpolate((k + 1) as f64 / length as f64, &mut self.stage);
                    }
                }
                self.send_declared();
            }
            if k + 1 == count {
                for a in &mut anims {
                    a.0.finish(&mut self.stage);
                }
                self.send_declared();
            }
            self.advance(k, count, frames, part.is_some());
        }
        if (declaring || step)
            && let Some(sink) = self.sink.as_mut()
        {
            sink.played();
        }
        self.stage.outbox.record(false);
    }

    /// Gives the sink what the animations declared since the last call.
    fn send_declared(&mut self) {
        let (clocks, segments) = self.stage.outbox.take();
        if (!clocks.is_empty() || !segments.is_empty())
            && let Some(sink) = self.sink.as_mut()
        {
            sink.declare(clocks, segments);
        }
    }

    /// Each move on the narrator's clock, in order (the render pass, after
    /// [`Chapter::finish`]).
    pub fn timed_moves(&self) -> &[TimedMove] {
        &self.timed
    }

    /// Each paragraph on the narrator's clock, in order (the render pass): the words that the
    /// narrator spoke, the seconds of its speech, and the second at which each `say` starts.
    pub fn timed_paragraphs(&self) -> Vec<TimedParagraph> {
        self.written
            .paragraphs
            .iter()
            .enumerate()
            .map(|(i, p)| {
                let Some(cue) = self.cues.get(i + 1) else { return TimedParagraph::default() };
                TimedParagraph {
                    spoken_words: cue.spoken,
                    seconds: self.clock.seconds(cue.end_frame - cue.speech_start_frame),
                    word_times: !cue.words.is_empty(),
                    says: (0..=p.says.len())
                        .map(|k| self.clock.seconds(sample_at(cue, p.first_word(k))))
                        .collect(),
                }
            })
            .collect()
    }

    /// The pace of the chapter on the narrator's clock (the render pass, after
    /// [`Chapter::finish`]): none for the title card, and for a narration that the narrator
    /// did not count (an estimate).
    pub fn pace(&self) -> Option<&Pace> {
        self.pace.as_ref()
    }

    /// The number of moves (each `show` and `open`) so far.
    pub(crate) fn moment_count(&self) -> usize {
        self.moves
    }

    /// New canvas now: fades every object in world space, and ends the light and the
    /// focus of the camera, in one part of the move (0.5 s
    /// outside a move).
    pub fn clear(&mut self, place: &Location, keep: &[&Mob]) -> Result<(), Diagnostic> {
        let place = self.here(place);
        self.shared = None;
        let part = self.next_part(PART_SECONDS, false);
        self.renew_leaves();
        self.fade_canvas(keep, part);
        self.within_limits(&place)
    }

    /// Fades every object in world space except `keep`, and the light and the focus of the camera.
    fn fade_canvas(&mut self, keep: &[&Mob], part: Part) {
        if self.pass == Pass::Text {
            let kept: Vec<usize> = keep
                .iter()
                .copied()
                .chain(self.fixed_in_frame.iter())
                .flat_map(|m| m.family())
                .map(|m| m.id())
                .collect();
            self.stage.retain(|m| kept.contains(&m.id()));
            self.stage.end_camera_effects();
            return;
        }
        let mut kept: Vec<usize> = Vec::new();
        for m in keep.iter().copied().chain(self.fixed_in_frame.clone().iter()) {
            kept.extend(m.family().iter().map(Mob::id));
        }
        let leaving: Vec<Mob> =
            self.stage.mobjects().iter().filter(|m| !kept.contains(&m.id())).cloned().collect();
        let mut fades: Vec<Anim> = leaving.iter().map(fade_out).collect();
        fades.extend(self.stage.fade_camera_effects());
        match part {
            Part::Of(frames) => self.play_now(fades, Some(frames)),
            Part::Free if !fades.is_empty() => self.play_now(fades.run_time(0.5), None),
            Part::Free => {}
        }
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

    /// Adds `mobs` to the stage, in screen space: they stay at their place on the screen, and the
    /// ambient motion does not move them (Manim `ThreeDScene.add_fixed_in_frame_mobjects`). Every other
    /// object is in world space. The notice of the video is in screen space. `clear`, `canvas` and
    /// `mobjects` are for world space only, and the facts of the stage mark an object in screen space.
    /// An error for the small frame and for the zoomed display.
    pub fn add_fixed_in_frame(&mut self, mobs: &[Mob]) -> Result<(), Breach> {
        self.stage.check_fixed_in_frame(mobs)?;
        self.fix_in_frame(mobs);
        Ok(())
    }

    fn fix_in_frame(&mut self, mobs: &[Mob]) {
        for m in mobs {
            self.stage.add(m);
            if !self.fixed_in_frame.contains(m) {
                self.fixed_in_frame.push(m.clone());
            }
        }
        self.renew_leaves();
    }

    /// The camera frame of the chapter (Manim `MovingCameraScene.camera.frame`): the rectangle of world
    /// space that the screen shows. It is the same object in the whole chapter, and it starts at the
    /// full picture. It is not on the stage: `mobjects`, `clear` and `canvas` do not see it.
    pub fn camera_frame(&mut self) -> Mob {
        let frame = self.stage.camera_frame();
        if !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            sink.camera_frame(&frame);
        }
        frame
    }

    /// Changes the light or the focus of the camera now (`s.camera.light.set`).
    pub fn set_camera_effect(&mut self, effect: CameraEffect, change: Change) {
        self.stage.set_camera_effect(effect, change);
    }

    /// The zoomed camera of the chapter (Manim `ZoomedScene`): its small frame and its display, the same objects
    /// in the whole chapter. They are not on the stage until the chapter adds them.
    pub fn zoomed(&mut self) -> &Zoomed {
        let background = self.background;
        self.stage.zoomed(background)
    }

    /// The ambient motion of the chapter.
    pub fn ambient_motion(&self) -> &'static AmbientMotion {
        self.ambient_motion
    }

    /// The frames of the fade of the last picture ([`LAST_FADE`]): none in the last chapter of the
    /// video, which keeps its picture.
    fn fade_frames(&self) -> i64 {
        if self.chapter + 1 < self.chapter_count { self.clock.frames(LAST_FADE) } else { 0 }
    }

    /// The frames of the chapter before the fade of its last picture (the render pass, after
    /// [`Chapter::finish`]): the last of them shows the full last picture.
    pub fn full_frames(&self) -> i64 {
        self.frame - self.fade_frames()
    }

    /// Fades the picture to the background: a sheet of its colour comes in over world space. The
    /// sheet is in screen space, below the other objects in screen space, which stay.
    fn fade_picture(&mut self) {
        if self.fade_frames() == 0 {
            return;
        }
        let top = self
            .stage
            .mobjects()
            .iter()
            .flat_map(Mob::family)
            .map(|m| m.z_index())
            .fold(0.0, f64::max);
        let sheet = rectangle(FRAME_WIDTH, FRAME_HEIGHT)
            .set_fill(self.background, 1.0)
            .set_stroke(self.background, 0.0, 0.0)
            .set_z_index(top, true);
        let on_stage = self.stage.mobjects().to_vec();
        let above: Vec<Mob> =
            self.fixed_in_frame.iter().filter(|m| on_stage.contains(m)).cloned().collect();
        self.fix_in_frame(std::slice::from_ref(&sheet));
        for m in above {
            self.stage.add(&m.set_z_index(top, true));
        }
        self.play_now(vec![fade_in(&sheet)].run_time(LAST_FADE), None);
    }

    /// Pads to the chapter end and runs the final checks. An error when the chapter
    /// overran its narration. Call it last in every chapter.
    pub fn finish(&mut self) -> Result<(), Diagnostic> {
        if self.scene {
            self.chapter_frames = self.frame;
            self.finished = true;
            return Ok(());
        }
        self.end_move()?;
        // The last paragraph ends at the chapter's last frame: its slide (#1262).
        self.slide_empty_check();
        let end = self.written.place.clone().unwrap_or_default();
        self.within_limits(&end)?;
        if let Some(last) = self.written.paragraphs.last().filter(|p| p.says.is_empty()) {
            return Err(Diagnostic::error("the last paragraph has no say")
                .code("last-paragraph-no-say")
                .at(last.place.clone().unwrap_or_default())
                .hint("each paragraph is one narration cue: give it at least one say"));
        }
        if self.chapter > 0 && self.written.paragraphs.is_empty() {
            return Err(Diagnostic::error("the chapter has no paragraph")
                .code("chapter-no-paragraph")
                .at_opt(self.written.place.clone())
                .hint("add paragraph() and its say items"));
        }
        match self.pass {
            Pass::Text => {}
            Pass::Order => {}
            Pass::Render => {
                // The last move ends after the narration, or in the fade of the last picture:
                // the narration waits at its end.
                let full = self.chapter_frames - self.fade_frames();
                if self.frame > full + self.delay {
                    let late = self.frame - full - self.delay;
                    self.narration_waits(self.narration.end_frame, late);
                }
                self.wait_frames(full + self.delay - self.frame);
                self.fade_picture();
                self.pace = self.measure_pace();
                self.renew_leaves();
                let keys =
                    crate::ambient_motion::keys(self.ambient_motion, self.frame, self.clock.fps);
                if !self.lint
                    && !keys.is_empty()
                    && let Some(sink) = self.sink.as_mut()
                {
                    sink.ambient_motion(&keys);
                }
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
    use super::{TapePart, compress, latex_in, split, tape};

    /// Parts with these frames on the tape, one step for each.
    fn on_tape(tapes: &[i64]) -> Vec<TapePart> {
        tapes
            .iter()
            .map(|&tape| TapePart { tape, steps: tape, manim: 1.0, play: true, lit: false })
            .collect()
    }

    /// The tapes and the final frames of a move of `frames` frames with these Manim lengths, at
    /// 8 frames a part at least.
    fn parts(frames: i64, manims: &[f64]) -> (Vec<i64>, Vec<i64>) {
        let mut sum = 0.0;
        let tapes: Vec<i64> = manims
            .iter()
            .map(|&m| {
                sum += m;
                tape(frames, m, sum, 8)
            })
            .collect();
        (split(frames, manims, &tapes, 8), tapes)
    }

    #[test]
    fn the_split_never_gives_a_part_more_than_its_tape() {
        // Equal parts, and Manim lengths from a small generator (with sums such as 0.1 + 0.2).
        let mut seed: u64 = 7;
        let mut next = move || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            [0.1, 0.2, 0.3, 0.25, 0.5, 1.0, 1.5, 2.0, 3.0, 0.05][(seed >> 33) as usize % 10]
        };
        for frames in 0..400 {
            for count in 1..16 {
                let lists = [vec![1.0; count], (0..count).map(|_| next()).collect::<Vec<f64>>()];
                for manims in lists {
                    let (finals, tapes) = parts(frames, &manims);
                    let total = frames.max(8 * count as i64);
                    assert_eq!(finals.iter().sum::<i64>(), total, "{frames} frames, {manims:?}");
                    for (i, (f, t)) in finals.iter().zip(&tapes).enumerate() {
                        assert!(f <= t, "{frames} frames, {manims:?}: part {i} has {f} > {t}");
                        assert!(*f >= 8, "{frames} frames, {manims:?}: part {i} has {f} < 8");
                    }
                    assert!(compress(0, &on_tape(&tapes), &finals).is_ok());
                }
            }
        }
    }

    #[test]
    fn the_parts_split_the_move_by_their_manim_lengths() {
        // 60 frames for Manim lengths 1, 2 and 1: 15 frames a Manim second.
        assert_eq!(parts(60, &[1.0, 2.0, 1.0]).0, [15, 30, 15]);
        // #398: 2 s (30 frames) for 0.2, 1 and 1. The first part takes 0.5 s (8 frames), and the
        // two others share the rest.
        assert_eq!(parts(30, &[0.2, 1.0, 1.0]).0, [8, 11, 11]);
        // More parts than the move holds at 8 frames each: each part takes 8.
        assert_eq!(parts(20, &[1.0, 3.0, 1.0]).0, [8, 8, 8]);
    }

    #[test]
    fn a_part_longer_than_its_tape_is_an_error() {
        // The factor of each part is its final frames over its tape frames: never above 1.
        assert_eq!(compress(10, &on_tape(&[8, 4]), &[8, 5]), Err((4, 5)));
        let times = compress(10, &on_tape(&[4, 2]), &[2, 2]).unwrap();
        assert_eq!(times, [9.5, 10.0, 10.5, 11.0, 12.0, 13.0]);
    }

    #[test]
    fn latex_in_say_text() {
        assert_eq!(latex_in(r"the ratio \frac{a}{b}").as_deref(), Some(r"\frac"));
        assert_eq!(latex_in("let $P_t$ be the price").as_deref(), Some("$P_t$"));
        assert_eq!(latex_in("it costs $5, not $10"), None);
        assert_eq!(latex_in("P at time t"), None);
    }
}
