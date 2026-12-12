//! The narration clock.
//!
//! A [`Chapter`] is one narration chapter, written in rows, in time order. The JS runner
//! gives it the rows of a chapter module and, after each `show`, the calls of its move:
//!
//! ```ignore
//! c.header(Header { heading: "A square and a circle", metaphor: "…", camera: "push-in" });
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
//! 1. **Text** ([`Chapter::text_pass`]): the rows only, with no move, no narration and no
//!    timing. It collects the [`ChapterText`]: the chapter's narration script and storyboard.
//! 2. **Order** ([`Chapter::order_pass`]): the rows and the calls of the moves, with no clock.
//!    Each animation jumps to its end, and the checks look at the picture after each one. This
//!    is `aula check`.
//! 3. **Render** ([`Chapter::new`] with the text in [`Options`]): the rows and the calls of the
//!    moves, on the narration word times. Each move runs once.
//!
//! **A move starts a lead before its say.** A paragraph can give a lead in seconds
//! ([`Chapter::paragraph_with_lead`], 0 by default): each of its moves starts that much before
//! the first word of its `say`, as an editor cuts the picture a little before the sound (a
//! J-cut). A move never starts before the end of the move before it, or before the frame that
//! the chapter reached (the card that docks, the chapter start): there it starts as early as
//! it can. Only the start moves: the length of the move, the word times and the narration stay
//! the same, and the narration waits only for a move that ends after the first word of the
//! next `say`. [`Chapter::move_starts`] gives the frame where each move started.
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
//! these waits, and a wait of [`LONG_WAIT`] seconds or more is a warning at its move. A move
//! with plays that runs [`SLOW_MOVE`] times its Manim length or more is a warning at the move.
//! A paragraph of more than [`LONG_PARAGRAPH`] spoken words is a warning at the paragraph, and
//! a chapter that speaks more than [`FAST_CHAPTER`] words a minute is a warning at the chapter.
//! When one picture stays over two or more spoken lines of a paragraph for more than
//! [`HELD_SPEECH`] seconds of their speech, it is a warning at the last of these lines (the
//! render pass, at the end of the chapter).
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
//! **Two clocks.** An updater with no `dt`, and an updater on the move clock
//! ([`aula_core::Clock::Move`]), runs on the tape: it gets the Manim seconds of its part
//! (`m_i` over the tape frames of the part), and [`Chapter::time`] in a move is the start of
//! the move plus the Manim seconds played. An updater on the real clock
//! ([`aula_core::Clock::Real`]) does not run on the tape. When the move ends, it runs on the
//! final frames of the move with real seconds (`step`), so its speed is the same in the move
//! and in the hold after it; any `ValueTracker` written after the first part starts is replayed
//! at each output frame along the compressed tape in every part of the move (also when the move
//! animates other objects) and restored afterwards, and the sink records the looks of its object
//! at whole frames ([`FrameSink::real`]). Its object is closed in the move: an animation or a fade
//! of it is an error, and the runner makes a read of it from the move code an error
//! ([`Chapter::closed`]). Outside a move, all updaters run together on the real clock.
//!
//! Every row takes its place in the chapter file (the JS binding passes the line and
//! column of the call), so errors and warnings name it. A rule that the chapter breaks
//! stops it with a [`Diagnostic`]; a text rule that
//! does not stop it is recorded in [`Chapter::problems`], so one run reports them all. Time is
//! counted in whole frames from the chapter start: the narration of a chapter starts at
//! sample 0.

use std::collections::{HashMap, HashSet};

use aula_diagnostic::Diagnostic;

use aula_core::anim::fade_out;
use aula_core::motion::TrackerTape;
use aula_core::{Anim, Clock, Color, Mob, Stage};

use crate::audit::Layout;
use crate::camera::CameraMode;
use crate::narration::{Cue, Narration, frame_at, sample_at, wait_sample};
use crate::pace::Pace;
use crate::screen::Screen;
use crate::text::{
    ChapterText, EMBED_TAIL, Embed, EmbedKind, Move, ParagraphText, Place, Say, SayPart,
    has_inline_form,
};

/// The least seconds of one part of a move: below it, the narration waits.
pub const MIN_PART: f64 = 0.5;
/// A narration wait of this many seconds or more is a warning at its move.
pub const LONG_WAIT: f64 = 1.0;
/// A move with plays that runs this many times its Manim length, or more, is a warning at the
/// move (when a play is above [`MIN_PART`]).
pub const SLOW_MOVE: f64 = 3.0;
/// A paragraph that speaks more than this many words (about 13 seconds) is a warning at the
/// paragraph: the narrator speaks it as one cue, with no pause (#798).
pub const LONG_PARAGRAPH: usize = 45;
/// A chapter that speaks more than this many words a minute, over its length on the narrator's
/// clock with its pauses, is a warning at the chapter (#798).
pub const FAST_CHAPTER: f64 = 185.0;
/// When one picture stays over two or more spoken lines, more than this many seconds of their
/// speech on the narrator's clock is a warning at the last of these lines (#700). Measured
/// multi-say holds stay at or under about 13 s.
pub const HELD_SPEECH: f64 = 14.0;
/// The Manim length of a fade of the canvas in a move, and of a wait with no seconds.
const PART_SECONDS: f64 = 1.0;
/// The fix of a change of an object on the real clock in a move.
const CLOSED_HINT: &str = "Animate a ValueTracker that its updater reads (for example a rate or an opacity), then `s.remove` the object. If the object does not move by itself in a hold, give it an updater without `dt`.";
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
fn length(timing: Option<&str>, place: &Place) -> Result<Length, Diagnostic> {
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

/// The chapter header: `c.header(Header { heading, metaphor, camera })`.
pub struct Header<'a> {
    /// The `##` heading, spoken first.
    pub heading: &'a str,
    /// The one recurring picture this chapter is built on.
    pub metaphor: &'a str,
    /// The name of the camera mode of the chapter ([`crate::camera::MODES`]).
    pub camera: &'a str,
}

/// Receives each drawn frame (the CLI rasterizes and encodes it). In lint mode there is no sink:
/// animations jump to their end state and every check still runs.
pub trait FrameSink {
    /// Called once for each frame with the stage's top-level objects: at output frame `at`,
    /// or on the tape of a move (`None`), whose time [`FrameSink::retime`] gives when the move
    /// ends. The leaves in `held` (by id) are on the real clock: they keep their place and their
    /// look on the tape, and [`FrameSink::real`] gives their looks.
    fn frame(&mut self, mobjects: &[Mob], at: Option<i64>, held: &HashSet<usize>);
    /// The move ends: the output times (in frames, not always whole) of its tape frames, the
    /// last `times.len()` frames.
    fn retime(&mut self, _times: &[f64]) {}
    /// After [`FrameSink::retime`], the leaves on the real clock at whole output frame `at` of
    /// the move.
    fn real(&mut self, _at: i64, _leaves: &[Mob]) {}
    /// The leaves (by id) of the chrome: the card and the docked heading. The camera of the
    /// chapter does not move them. Each call adds to the leaves before.
    fn chrome(&mut self, _leaves: &[usize]) {}
    /// The leaves (by id) of the notice of the video: chrome too, and every frame draws them,
    /// also without the chrome (#1344). Each call adds to the leaves before.
    fn notice(&mut self, _leaves: &[usize]) {}
    /// When the chapter ends: the keys of the camera of its camera mode, which moves every leaf
    /// that is not chrome ([`crate::camera::keys`]). No keys: no camera.
    fn camera(&mut self, _keys: &[crate::camera::Key]) {}
    /// The first limit of the sink that the frames went over (the shapes of a frame, the size of
    /// the recording), once: the chapter stops with its error at the call that drew them.
    fn over(&mut self) -> Option<aula_core::limits::Breach> {
        None
    }
    /// True when the sink takes the declarations of the animations ([`aula_core::declare`]):
    /// then the animations declare, and a play whose animations each declared all that they
    /// change is not stepped between its `begin` and its `finish`.
    fn declares(&self) -> bool {
        false
    }
    /// The clocks and the segments that animations declared, from the next frame
    /// ([`aula_core::declare`]). A root clock starts at the next frame.
    fn declare(
        &mut self,
        _clocks: Vec<aula_core::declare::Clock>,
        _segments: Vec<aula_core::declare::Segment>,
    ) {
    }
    /// The play whose animations declared ends: the last call of [`FrameSink::frame`] drew its
    /// last frame.
    fn played(&mut self) {}
}

/// A clip that the render pass played: where its sound starts, and what it is.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Played {
    /// The path of the file, as the `embed` row has it.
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

/// The file behind an `embed` row, as the host read its header: what it is and its length in
/// seconds.
pub type ClipFile = Result<(EmbedKind, f64), String>;

/// Frames per second of a chapter run and of its scene.
pub const FPS: f64 = 60.0;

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

/// The move that runs now, on its tape (see the module documentation).
struct Moving {
    place: Place,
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
    /// The tape frames recorded so far.
    tape: usize,
    /// The objects on the real clock on the stage, from each tape frame where they changed.
    real: Vec<(usize, Vec<Mob>)>,
    /// The `ValueTracker` values recorded on the tape, replayed while real-clock updaters run.
    trackers: Option<TrackerTape>,
}

/// One part of a move on the tape.
struct TapePart {
    /// Its frames on the tape.
    tape: i64,
    /// Its Manim length in seconds: the run time of a play, the seconds of a wait, 1 for a
    /// fade. The split of the move and the updaters on the move clock use it.
    manim: f64,
    /// True for a play (the slow-move warning).
    play: bool,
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

/// The output times of the tape frames of a move that starts at output frame `start`, with
/// `tapes[i]` tape frames and `finals[i]` final frames for part `i`. Tape frame `k` of a part
/// shows it at `(k + 1) / tape`: its time is that share of the part's frames after the frame
/// before the part, so the last one is on the last frame of the part. A part with more final
/// frames than tape frames would stretch: its tape and final frames are the error.
fn compress(start: i64, tapes: &[i64], finals: &[i64]) -> Result<Vec<f64>, (i64, i64)> {
    let mut times = Vec::with_capacity(tapes.iter().sum::<i64>() as usize);
    let mut at = start;
    for (&tape, &frames) in tapes.iter().zip(finals) {
        if frames > tape {
            return Err((tape, frames));
        }
        for k in 0..tape {
            times.push((at - 1) as f64 + ((k + 1) * frames) as f64 / tape as f64);
        }
        at += frames;
    }
    Ok(times)
}

/// A wait of the narration (the render pass): the audio sample where it waits, its frames,
/// and its row: the move that it waits for, or the `embed` whose clip plays in it (`clip`).
#[derive(Clone, Debug)]
pub(crate) struct Wait {
    pub(crate) at: i64,
    pub(crate) frames: i64,
    pub(crate) clip: bool,
    pub(crate) place: Option<Place>,
}

/// One narration chapter being built. See the module documentation.
pub struct Chapter {
    /// The objects on screen.
    pub(crate) stage: Stage,
    pub(crate) cues: Vec<Cue>,
    pub(crate) rate: f64,
    pub(crate) fps: f64,
    pub(crate) chapter_frames: i64,
    /// Index of this chapter in the project.
    pub(crate) chapter: usize,
    chapter_count: usize,
    frame: i64,
    pub(crate) lint: bool,
    /// The chrome: the card and the docked heading ([`Chapter::set_chrome`]).
    pub(crate) chrome: Vec<Mob>,
    /// The notice of the video ([`Chapter::set_notice`]): in the chrome list too, and named
    /// apart so that every frame draws it (#1344).
    pub(crate) notice: Vec<Mob>,
    pub(crate) layout: Layout,
    pub(crate) shown_at: HashMap<usize, (f64, Mob)>,
    pub(crate) text_since: Vec<(usize, f64, String)>,
    /// What the last audit leaves for the next one.
    pub(crate) memo: crate::audit::Memo,
    /// What was on screen while each paragraph played (the render pass).
    pub(crate) screens: Vec<Screen>,
    /// The chapter line that first showed each text or dashed shape, by mobject id and text.
    pub(crate) first_shown: HashMap<(usize, String), Place>,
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
    /// The move that runs now, until the next row.
    moving: Option<Moving>,
    /// The frames of the current `say`, from its first word to the first word of the next
    /// `say`, or to the end of the speech of its paragraph (the render pass).
    say_frames: i64,
    /// The last move: the narration waits for it.
    last_move: Option<Place>,
    /// The lead of the current paragraph, in frames: its moves start this far before the first
    /// word of their `say` (the render pass).
    lead: i64,
    /// The frame where each move started, in order (the render pass).
    pub(crate) starts: Vec<i64>,
    /// The frames that the narration waited so far: the picture is this far after the audio.
    pub(crate) delay: i64,
    /// Each wait of the narration: the audio sample where it waits, its frames, and what it
    /// waits for.
    pub(crate) waits: Vec<Wait>,
    /// The chapter line of each move of [`Chapter::starts`], in order (the render pass).
    pub(crate) start_places: Vec<Place>,
    /// The pace of the chapter, after [`Chapter::finish`] (the render pass).
    pace: Option<Pace>,
    /// The clips that played, in order.
    played: Vec<Played>,
    /// The scene's own updaters (Manim `Scene.add_updater`), each with its key: they run on
    /// every frame after the updaters of the objects.
    updaters: Vec<(u32, SceneUpdater)>,
    /// A Manim `construct`: no narration, no chrome. [`Chapter::finish`] does not pad.
    scene: bool,
    /// The camera mode of the chapter (`off` until the header gives one).
    camera: &'static CameraMode,
}

/// A function of the seconds since the last frame (Manim's scene updater).
pub type SceneUpdater = std::rc::Rc<dyn Fn(f64)>;

/// The time that the updaters get before frame `k` of a play or a wait: the difference of
/// the frame times `(k + 1) / fps` and `k / fps`, each `i * (1 / fps)`, as Manim's clock
/// (`np.arange(0, run_time, 1 / fps)` and `dt = t - last_t`). The steps of a run add up to its
/// time. A sum of `1 / fps` drifts: 60 steps of `1 / 60` are 1.0000000000000013 (and 15 steps
/// of `1 / 15` are 0.9999999999999999), so an updater that wraps at 1 second (`cycleAnimation`)
/// would miss the wrap on that frame.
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
            notice: vec![],
            layout: Layout::default(),
            shown_at: HashMap::new(),
            text_since: vec![],
            memo: Default::default(),
            screens: vec![],
            first_shown: HashMap::new(),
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
            delay: 0,
            waits: vec![],
            start_places: vec![],
            pace: None,
            played: vec![],
            scene: false,
            camera: CameraMode::off(),
        }
    }

    /// A Manim `construct`. `play` and `wait` run back to back from t = 0, at 60 frames a
    /// second. There is no narration, no heading and no docked label. The background is
    /// black. [`Chapter::finish`] does not pad and does not require a paragraph.
    pub fn scene(sink: Option<Box<dyn FrameSink>>) -> Chapter {
        let black = Color::hex("#000000");
        Chapter { fps: FPS, lint: false, sink, scene: true, ..Chapter::blank(0, 1, black) }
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
        Chapter {
            narration: narration.clone(),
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
    /// the checks look at the picture after it. The picture is on frames of colour
    /// `background` (the theme's `picture.background`, as in the render pass): the contrast
    /// check reads the backdrop from it.
    pub fn order_pass(chapter: usize, chapter_count: usize, background: Color) -> Chapter {
        Chapter { pass: Pass::Order, ..Chapter::blank(chapter, chapter_count, background) }
    }

    /// In a move, the ids of the objects on the real clock on the stage and of all their
    /// members: the move code does not read or change them (the runner checks it before each
    /// part). Empty outside a move.
    pub fn closed(&self) -> Vec<usize> {
        if self.moving.is_none() {
            return vec![];
        }
        self.stage.on_real_clock().iter().flat_map(Mob::family).map(|m| m.id()).collect()
    }

    /// Each wait of the narration (the render pass): the audio sample where the narration
    /// waits for a move, and the samples that it waits.
    pub fn waits(&self) -> Vec<(i64, i64)> {
        let samples = |frames: i64| (frames as f64 * self.rate / self.fps).round() as i64;
        self.waits.iter().map(|w| (w.at, samples(w.frames))).collect()
    }

    /// The clips that played (the render pass), in order.
    pub fn played(&self) -> &[Played] {
        &self.played
    }

    /// The frame where each move (each `show` and `open`) started, in order, from the chapter
    /// start (the render pass): the first word of its `say`, less the lead of its paragraph,
    /// or later when the move before it, or the card, ends later.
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
        self.problems.push(Diagnostic::error(message).code(code).at(place.clone()).hint(hint));
    }

    fn current(&mut self, call: &str, place: &Place) -> Result<&mut ParagraphText, Diagnostic> {
        if self.written.paragraphs.is_empty() {
            return Err(Diagnostic::error(format!("{call}: called before the first paragraph()"))
                .code("before-first-paragraph")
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
        let heading = [SayPart::Text(header.heading.to_string())];
        self.header_parts(place, &heading, header.metaphor, Some(header.camera));
    }

    /// [`Chapter::header`] with a heading that is a `say`: its parts, with the rules of a
    /// `say` row ([`crate::say_texts`]). The cards show the written text, and the narrator
    /// speaks the spoken text. `camera` is the name of the camera mode: none, or a name that is not
    /// a mode, is a problem, and the chapter has no camera.
    pub fn header_parts(
        &mut self,
        place: &Place,
        heading: &[SayPart],
        metaphor: &str,
        camera: Option<&str>,
    ) {
        let place = self.here(place);
        let hint = format!(
            "give the chapter a camera mode, one of {}: AulaChapter({{ heading, metaphor, camera: \"push-in\", rows }}); see Camera modes in the Chapters page",
            CameraMode::names()
        );
        match camera.map(|name| (name, CameraMode::named(name))) {
            None => self.problem(
                "chapter-no-camera",
                "AulaChapter: the chapter has no camera mode".into(),
                &place,
                &hint,
            ),
            Some((name, None)) => self.problem(
                "chapter-bad-camera",
                format!("AulaChapter: {name:?} is not a camera mode"),
                &place,
                &hint,
            ),
            Some((_, Some(mode))) => self.camera = mode,
        }
        let texts = crate::text::say_texts(heading);
        for (code, message, hint) in texts.problems {
            self.problem(code, message, &place, hint);
        }
        if texts.text.trim().is_empty() {
            self.problem(
                "empty-heading",
                "AulaChapter: empty heading".into(),
                &place,
                "the heading is spoken first: give it a few words",
            );
        }
        self.written.place = Some(place);
        self.written.heading = texts.text;
        self.written.heading_spoken = texts.spoken;
        self.written.heading_plain = texts.plain;
        self.written.heading_readers = texts.readers;
        self.written.metaphor = metaphor.to_string();
    }

    /// Starts a paragraph (one narration cue) with its notes, and no lead: each of its moves
    /// starts on the first word of its `say`.
    pub fn paragraph(
        &mut self,
        place: &Place,
        notes: Vec<(String, Vec<String>)>,
    ) -> Result<(), Diagnostic> {
        self.paragraph_with_lead(place, notes, 0.0)
    }

    /// Starts a paragraph (one narration cue) with its notes and its lead: each of its moves
    /// starts `lead` seconds (0 or more, rounded to whole frames) before the first word of its
    /// `say`, but never before the end of the move before it or before the frame that the
    /// chapter reached. See the module documentation.
    pub fn paragraph_with_lead(
        &mut self,
        place: &Place,
        notes: Vec<(String, Vec<String>)>,
        lead: f64,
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
        self.lead = round(lead * self.fps);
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
                .at(self.layout.place.clone()));
            };
            // The first say starts on the first word of the speech: its move can lead it.
            let at = self.frame_of(item.speech_start_frame) + self.delay - self.lead;
            self.wait_frames(at - self.frame);
        }
        Ok(())
    }

    /// The next words of the narration, on one line. The move after it starts on its
    /// first word.
    pub fn say(&mut self, place: &Place, text: &str) -> Result<(), Diagnostic> {
        self.say_parts(place, &[SayPart::Text(text.to_string())])
    }

    /// A `say` with `pronounce` words: the written text is each part as written, and the
    /// spoken text has each `pronounce` word in misaki's inline form `[word](/phonemes/)`.
    /// A written word that is not one word, or a phoneme that is not in Kokoro's token table,
    /// is a problem.
    pub fn say_parts(&mut self, place: &Place, parts: &[SayPart]) -> Result<(), Diagnostic> {
        self.end_move()?;
        let place = self.here(place);
        let texts = crate::text::say_texts(parts);
        for (code, message, hint) in texts.problems {
            self.problem(code, message, &place, hint);
        }
        let (text, spoken, plain, readers) = (texts.text, texts.spoken, texts.plain, texts.readers);
        let text = text.as_str();
        if text.trim().is_empty() {
            self.problem(
                "empty-say",
                "say: empty text".into(),
                &place,
                "give the next words of the narration, or delete the row",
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
        // misaki reads its inline form `[word](/phonemes/)` as phonemes. Only `pronounce` makes
        // it: in the written text it is a mistake, also when it starts in the say before.
        let before = p.text();
        let inline = !has_inline_form(&before) && has_inline_form(&format!("{before} {text}"));
        p.says.push(Say { place: place.clone(), text: text.to_string(), spoken, plain, readers });
        if inline {
            self.problem(
                "say-inline-form",
                "say: the text has misaki's inline form `[…](/…/)`, and the narrator would read it as phonemes".into(),
                &place,
                "to give a word a reading, use pronounce: ${pronounce(\"word\", { say: \"…\" })} or ${pronounce(\"word\", { say: \"…\", phonemes: { aula: \"…\" } })}",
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
        let seconds = frames as f64 / self.fps;
        if seconds >= LONG_WAIT
            && let Some(at) = self.last_move.clone()
        {
            self.report.push(
                Diagnostic::warning(format!("the narration waits {seconds:.1} s for this move"))
                    .code("narration-waits")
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
    /// header: a problem is an error at this row, and the chapter goes on.
    pub fn embed(
        &mut self,
        place: &Place,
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
        let sentence = p.says[say].text.trim_end().ends_with(['.', '!', '?']);
        let frames = (seconds * FPS - 1e-9).ceil().max(0.0) as i64;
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
        if self.pass == Pass::Order && !sentence {
            self.report.push(
                Diagnostic::warning("embed: the say above does not end a sentence")
                    .code("embed-no-sentence")
                    .at(place.clone())
                    .hint("the narration stops after that say: end it with a period, or put the embed after a say that ends a sentence"),
            );
        }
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
        place: &Place,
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
        place: &Place,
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
    fn start_move(&mut self, place: Place, length: Length) -> Result<(), Diagnostic> {
        self.moves += 1;
        if self.pass == Pass::Text {
            return Ok(());
        }
        let frames = match (self.pass, length) {
            (Pass::Render, Length::Share(share)) => round(share * self.say_frames as f64),
            (Pass::Render, Length::Seconds(seconds)) => round(seconds * self.fps),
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
            tape: 0,
            real: vec![],
            trackers: None,
        });
        Ok(())
    }

    /// The next part of the move that runs, of `manim` Manim seconds (`play`: true for a
    /// play), or [`Part::Free`] outside a move. In the render pass, the part gets its frames on
    /// the tape: the most that the split can give it (`tape`).
    fn next_part(&mut self, manim: f64, play: bool) -> Part {
        let least = round(MIN_PART * self.fps);
        let render = self.pass == Pass::Render;
        let Some(moving) = self.moving.as_mut() else { return Part::Free };
        // Start recording tracker writes once the first part begins (before that, both clocks
        // are at `moving.start`, so setup calls like `callUpdater: true` stay out of the tape).
        if render && moving.trackers.is_none() {
            moving.trackers = Some(TrackerTape::start());
        }
        moving.manim += manim;
        let tape = if render { tape(moving.frames, manim, moving.manim, least) } else { 0 };
        moving.parts.push(TapePart { tape, manim, play });
        Part::Of(tape)
    }

    /// Ends the move that runs, if any. The render pass splits its length into its parts, and
    /// compresses the tape of each part to its final frames. Then the updaters on the real
    /// clock run on these frames. An engine bug when a part is longer than its tape.
    fn end_move(&mut self) -> Result<(), Diagnostic> {
        let Some(mut moving) = self.moving.take() else { return Ok(()) };
        if self.pass != Pass::Render {
            return Ok(());
        }
        if let Some(trackers) = moving.trackers.as_mut() {
            trackers.finish();
        }
        let least = round(MIN_PART * self.fps);
        let manims: Vec<f64> = moving.parts.iter().map(|p| p.manim).collect();
        let tapes: Vec<i64> = moving.parts.iter().map(|p| p.tape).collect();
        let finals = split(moving.frames, &manims, &tapes, least);
        let times = compress(moving.start, &tapes, &finals).map_err(|(tape, frames)| {
            Diagnostic::error(format!(
                "a part of this move takes {frames} frames, more than its {tape} frames on the tape: an engine bug"
            ))
            .code("engine-part-tape")
            .at(moving.place.clone())
        })?;
        if moving.parts.iter().zip(&finals).any(|(p, &f)| p.play && f > least) {
            self.slow_move(finals.iter().sum(), moving.manim, &moving.place);
        }
        let at = moving.start + finals.iter().sum::<i64>();
        let drawing = !self.lint && self.sink.is_some();
        if drawing && let Some(sink) = self.sink.as_mut() {
            sink.retime(&times);
        }
        for o in moving.start..at {
            // The tape frame on show at output frame `o`.
            let shown = times.partition_point(|&t| t <= o as f64).saturating_sub(1);
            // Replay animated trackers on every output frame of every part, also when no
            // real-clock object is on stage yet for this tape frame.
            if let Some(trackers) = moving.trackers.as_ref() {
                trackers.apply(o as f64, &times, shown);
            }
            let Some((_, real)) = moving.real.iter().rev().find(|(from, _)| *from <= shown) else {
                continue;
            };
            let dt = step(o - moving.start, self.fps);
            for m in real {
                m.update_clock(dt, false, Some(Clock::Real));
            }
            if drawing && let Some(sink) = self.sink.as_mut() {
                let leaves: Vec<Mob> = real.iter().flat_map(Mob::family).collect();
                sink.real(o, &leaves);
            }
        }
        if let Some(trackers) = moving.trackers.as_ref() {
            trackers.restore();
        }
        if drawing {
            self.frames_drawn += (at - moving.start) as usize;
        }
        self.frame = at;
        Ok(())
    }

    /// In a move: an error at `place` when `call` changes an object on the real clock (the
    /// family of one of `mobs`).
    fn closed_check(&self, call: &str, place: &Place, mobs: &[Mob]) -> Result<(), Diagnostic> {
        if self.moving.is_none() {
            return Ok(());
        }
        let closed: HashSet<usize> = self.closed().into_iter().collect();
        if closed.is_empty() {
            return Ok(());
        }
        if mobs.iter().flat_map(Mob::family).any(|m| closed.contains(&m.id())) {
            return Err(Diagnostic::error(format!(
                "{call}: this changes an object on the real clock in a move"
            ))
            .code("real-clock-change")
            .at(place.clone())
            .related("the move", self.moving.as_ref().map(|m| m.place.clone()).unwrap_or_default())
            .hint(CLOSED_HINT));
        }
        Ok(())
    }

    // --- frames ---------------------------------------------------------------

    pub(crate) fn frame_of(&self, sample: i64) -> i64 {
        frame_at(sample, self.rate, self.fps)
    }

    /// Chapter-relative seconds of an audio sample, on the frame grid.
    pub(crate) fn seconds(&self, sample: i64) -> f64 {
        self.frame_of(sample) as f64 / self.fps
    }

    /// Seconds since the chapter start. In a move, the move clock: the start of the move plus
    /// the Manim seconds played.
    pub fn time(&self) -> f64 {
        let played = self.moving.as_ref().map_or(0.0, |m| m.seconds);
        self.frame as f64 / self.fps + played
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

    /// The slide check of the last paragraph written so far (#1262): the last frame of a
    /// paragraph is its slide, so when that paragraph ends with no object of the author on
    /// the stage (the chrome does not count: it is not in a slide's frame), it is an error
    /// at its last move. The caller drops it when the theme turns the slides off
    /// (`page.slides`): the engine does not know the theme.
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
        let chrome: HashSet<usize> =
            self.chrome.iter().flat_map(Mob::family).map(|m| m.id()).collect();
        let shown = self.stage.family().iter().any(|m| {
            !chrome.contains(&m.id())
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
                         move of the next paragraph; or set page.slides: false",
                    ),
            );
        }
    }

    /// Draws one frame: frame `k` of `frames` of a play or a wait. Outside a move, the
    /// updaters get [`step`] `k`. On the `tape` of a move, only the updaters on the move clock
    /// run, and they get their share of the Manim seconds of the part.
    fn advance(&mut self, k: i64, frames: i64, tape: bool) {
        let drawing = !self.lint && self.sink.is_some();
        let Some(moving) = self.moving.as_mut().filter(|_| tape) else {
            let dt = step(k, self.fps);
            self.stage.update(dt);
            self.update_self(dt);
            if drawing && let Some(sink) = self.sink.as_mut() {
                sink.frame(self.stage.mobjects(), Some(self.frame), &HashSet::new());
                self.frames_drawn += 1;
            }
            self.frame += 1;
            return;
        };
        let manim = moving.parts.last().map_or(0.0, |p| p.manim);
        let dt = manim * ((k + 1) as f64 / frames as f64 - k as f64 / frames as f64);
        moving.seconds += dt;
        self.stage.update_clock(dt, Some(Clock::Move));
        self.update_self(dt);
        let real = self.stage.on_real_clock();
        let Some(moving) = self.moving.as_mut() else { return };
        if moving.real.last().is_none_or(|(_, last)| *last != real) {
            moving.real.push((moving.tape, real.clone()));
        }
        if let Some(trackers) = moving.trackers.as_ref() {
            trackers.sample();
        }
        moving.tape += 1;
        if drawing && let Some(sink) = self.sink.as_mut() {
            let held: HashSet<usize> = real.iter().flat_map(Mob::family).map(|m| m.id()).collect();
            sink.frame(self.stage.mobjects(), None, &held);
        }
    }

    /// Holds the picture (Manim `wait`) for `seconds`, 1 by default. In a move it is one part
    /// of the move, of `seconds` Manim seconds (above 0). Outside a move (the card), it holds
    /// for `seconds` (0 or more, rounded to whole frames).
    pub fn hold(&mut self, place: &Place, seconds: Option<f64>) -> Result<(), Diagnostic> {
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
        self.renew_chrome();
        match self.next_part(seconds.unwrap_or(PART_SECONDS), false) {
            Part::Of(tape) => self.tape_frames(tape),
            Part::Free => self.wait(seconds.unwrap_or(1.0)),
        }
        self.within_limits(&place)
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
            self.advance(k, frames, false);
        }
    }

    /// Holds the picture for `frames` frames of the tape of a move.
    fn tape_frames(&mut self, frames: i64) {
        if self.pass != Pass::Render {
            return;
        }
        for k in 0..frames {
            self.advance(k, frames, true);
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
        self.stage.mobjects().iter().filter(|m| !header.contains(m)).cloned().collect()
    }

    /// Removes every object except the docked heading now, with no animation (Manim
    /// `Scene.clear`).
    pub fn clear_stage(&mut self) {
        let header: Vec<Mob> = self.chrome.iter().flat_map(Mob::family).collect();
        self.stage.retain(|m| header.contains(m));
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
    /// of the move, of its Manim length: the longest animation lasts the part, and the others
    /// keep their length in proportion. Outside a move (the card), each animation has its run
    /// time (whole frames, at least one). The order pass then audits the picture.
    pub fn play(&mut self, place: &Place, play: impl Into<Play>) -> Result<(), Diagnostic> {
        let place = self.here(place);
        let play = play.into();
        if play.run_time.is_some_and(|x| !x.is_finite() || x <= 0.0) {
            return Err(Diagnostic::error("s.play: runTime must be a number above 0")
                .code("play-bad-runtime")
                .at(place)
                .hint("write the seconds of the play in Manim, as { runTime: 2 }, or no runTime"));
        }
        let targets: Vec<Mob> = play.anims.iter().filter_map(|a| a.0.mobject()).collect();
        self.closed_check("s.play", &place, &targets)?;
        // The Manim length of the play: its run time, or the longest run time of its animations.
        let natural = play.anims.iter().map(|a| a.length()).fold(0.0, f64::max);
        let longest = if natural > 0.0 { natural } else { aula_core::anim::RUN_TIME };
        let part = self.next_part(play.run_time.unwrap_or(longest), true);
        if self.pass == Pass::Order
            && let Some((first, second)) = shared_object(&play.anims)
        {
            self.report.push(
                Diagnostic::warning(format!(
                    "animations {first} and {second} of this play change the same object: animation {second} wins for it, and the change of animation {first} is lost there"
                ))
                .code("shared-object-play")
                .at(place.clone())
                .hint("play them in two plays, or animate the parts separately"),
            );
        }
        let frames = match part {
            Part::Free => None,
            Part::Of(tape) => Some(tape),
        };
        self.renew_chrome();
        self.play_now(play, frames);
        self.within_limits(&place)
    }

    /// Gives the sink the leaves of the chrome as they are now, before a call draws frames: a
    /// card can make new leaves after it named its chrome (`become` in an updater), and the
    /// limit of the shapes of a frame does not count the chrome. The leaves of the notice go
    /// with them (#1344).
    fn renew_chrome(&mut self) {
        if self.pass == Pass::Render
            && !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            let leaves: Vec<usize> =
                self.chrome.iter().flat_map(Mob::family).map(|m| m.id()).collect();
            sink.chrome(&leaves);
            let leaves: Vec<usize> =
                self.notice.iter().flat_map(Mob::family).map(|m| m.id()).collect();
            sink.notice(&leaves);
        }
    }

    /// The error of the first limit of the sink that the frames drawn so far went over, at
    /// `place`: the call that drew them.
    fn within_limits(&mut self, place: &Place) -> Result<(), Diagnostic> {
        match self.sink.as_mut().and_then(|sink| sink.over()) {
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
                let before = self.stage.mobjects().to_vec();
                self.settle(anims);
                // The updaters see the end of the play once. In a move, the updaters on the
                // real clock do not run: they run after the move, as in the render pass.
                let clock = self.moving.as_ref().map(|_| Clock::Move);
                self.stage.update_clock(0.0, clock);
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
        let skip = self.lint || self.sink.is_none();
        let declaring = !skip && self.sink.as_ref().is_some_and(|s| s.declares());
        self.stage.outbox.record(declaring);
        for (a, &length) in anims.iter_mut().zip(&lengths) {
            let root = self.stage.outbox.root(length as usize);
            self.stage.outbox.run_on(root);
            a.0.begin(&mut self.stage);
        }
        self.stage.outbox.run_on(None);
        // A play whose animations declared all that they change, with no updater and no
        // object of two animations, needs no step: the sink computes its frames.
        let step = !skip
            && !(declaring
                && anims.iter().all(|a| a.0.declared())
                && aula_core::mobject::updaters_alive() == 0
                && self.updaters.is_empty()
                && shared_object(&anims).is_none());
        self.send_declared();
        for k in 0..frames {
            if step {
                for (a, &length) in anims.iter_mut().zip(&lengths) {
                    if k < length {
                        a.0.interpolate((k + 1) as f64 / length as f64, &mut self.stage);
                    }
                }
                self.send_declared();
            }
            if k + 1 == frames {
                for a in &mut anims {
                    a.0.finish(&mut self.stage);
                }
                self.send_declared();
            }
            self.advance(k, frames, part.is_some());
        }
        if declaring && let Some(sink) = self.sink.as_mut() {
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

    /// The render pass: a warning at the move at `place` when its `frames` run [`SLOW_MOVE`]
    /// times its Manim length (`manim` seconds), or more: the factor of the move. The caller
    /// checks that the move has a play above the floor ([`MIN_PART`]): a part at the floor is
    /// not the choice of the move.
    fn slow_move(&mut self, frames: i64, manim: f64, place: &Place) {
        let seconds = frames as f64 / self.fps;
        if manim <= 0.0 || seconds < SLOW_MOVE * manim {
            return;
        }
        self.report.push(
            Diagnostic::warning(format!(
                "this move runs {seconds:.1} s, {:.1} times its {manim:.1} s in Manim: it moves slowly",
                seconds / manim
            ))
            .code("slow-move")
            .at(place.clone())
            .hint("give the move a smaller share of its say, as show`note``10%`; for a slow motion on purpose, write its run times in Manim, as { runTime: 3 }"),
        );
    }

    /// The render pass, at the end of the chapter: a warning at each paragraph that speaks more
    /// than [`LONG_PARAGRAPH`] words, and at the chapter when it speaks more than
    /// [`FAST_CHAPTER`] words a minute. The numbers are the ones of the pace of the chapter
    /// ([`Chapter::pace`]): the words that the narrator spoke for each cue ([`Cue::spoken`]: a
    /// number is its words), over the length of the chapter on the narrator's clock: its
    /// heading, its paragraphs, its pauses and its waits. A cue that the narrator did not count
    /// (an estimate) has no warning, and its chapter has no rate.
    fn density(&mut self) {
        if self.chapter == 0 {
            return;
        }
        for (words, seconds, place) in self.paragraph_words() {
            if words <= LONG_PARAGRAPH {
                continue;
            }
            self.report.push(
                Diagnostic::warning(format!(
                    "this paragraph speaks {words} words ({seconds:.0} s) with no pause"
                ))
                .code("long-paragraph")
                .at_opt(place)
                .hint(format!("split it: 2 to 4 sentences, one idea, then a pause (a new paragraph); at most {LONG_PARAGRAPH} words")),
            );
        }
        self.held_speech();
        self.pace = self.measure_pace();
        let Some(pace) = &self.pace else { return };
        let rate = pace.words_a_minute();
        if pace.seconds > 0.0 && rate.round() > FAST_CHAPTER {
            self.report.push(
                Diagnostic::warning(format!(
                    "this chapter speaks {rate:.0} words a minute ({} words in {:.0} s)",
                    pace.words, pace.seconds
                ))
                .code("fast-chapter")
                .at_opt(self.written.place.clone())
                .hint(format!("cut words, not pauses: remove words, or split a long paragraph; at most {FAST_CHAPTER:.0} words a minute")),
            );
        }
    }

    /// The render pass, at the end of the chapter: a warning when one picture stays over two or
    /// more spoken lines of a paragraph for more than [`HELD_SPEECH`] seconds of their speech. A
    /// picture is a move or an embed under a say; it holds from that say to the say before the
    /// next picture of the paragraph. The seconds are the narrator's word times: from the first
    /// word of the first say to the start of the next say (or the end of the speech). A cue with
    /// no word times (an estimate) has no warning.
    fn held_speech(&mut self) {
        let mut found = Vec::new();
        for (i, p) in self.written.paragraphs.iter().enumerate() {
            let Some(cue) = self.cues.get(i + 1).filter(|c| !c.words.is_empty()) else {
                continue;
            };
            let pictures: Vec<usize> = (0..p.says.len())
                .filter(|&k| {
                    p.moves.iter().any(|m| m.say == k) || p.embeds.iter().any(|e| e.say == k)
                })
                .collect();
            for (n, &from) in pictures.iter().enumerate() {
                let until = pictures.get(n + 1).map_or(p.says.len(), |&next| next) - 1;
                let count = until - from + 1;
                if count < 2 {
                    continue;
                }
                let start = sample_at(cue, p.first_word(from));
                let end = sample_at(cue, p.first_word(until + 1));
                let seconds = (end - start) as f64 / self.rate;
                if seconds > HELD_SPEECH {
                    found.push((seconds, count, p.says[until].place.clone()));
                }
            }
        }
        for (seconds, count, place) in found {
            self.report.push(
                Diagnostic::warning(format!(
                    "this picture holds for {seconds:.0} s of speech across {count} spoken lines"
                ))
                .code("held-picture-speech")
                .at(place)
                .hint("add a show for a later spoken line, or shorten the words on this still picture"),
            );
        }
    }

    /// The pace of the chapter on the narrator's clock (the render pass, after
    /// [`Chapter::finish`]): none for the title card, and for a narration that the narrator
    /// did not count (an estimate).
    pub fn pace(&self) -> Option<&Pace> {
        self.pace.as_ref()
    }

    /// The order pass, after a play: what left the stage, and the audit of the picture.
    fn after_play(&mut self, before: Vec<Mob>) {
        let start = self.moment();
        // Still on screen inside another group counts as visible.
        let after: HashSet<usize> = self.stage.family().iter().map(Mob::id).collect();
        for m in before {
            if !after.contains(&m.id()) {
                self.note_removed(&m, &after);
            }
        }
        for m in self.stage.mobjects().to_vec() {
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
        let kept: Vec<usize> = keep
            .iter()
            .copied()
            .chain(self.chrome.iter())
            .flat_map(Mob::family)
            .map(|m| m.id())
            .collect();
        let leaving: Vec<Mob> =
            self.stage.mobjects().iter().filter(|m| !kept.contains(&m.id())).cloned().collect();
        self.closed_check("s.fadeAll", &place, &leaving)?;
        let part = self.next_part(PART_SECONDS, false);
        self.renew_chrome();
        self.fade_canvas(keep, part);
        self.within_limits(&place)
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
            self.stage.retain(|m| kept.contains(&m.id()));
            return;
        }
        let mut kept: Vec<usize> = Vec::new();
        for m in keep.iter().copied().chain(self.chrome.clone().iter()) {
            kept.extend(m.family().iter().map(Mob::id));
        }
        let leaving: Vec<Mob> =
            self.stage.mobjects().iter().filter(|m| !kept.contains(&m.id())).cloned().collect();
        if self.pass == Pass::Order {
            for m in &leaving {
                let since = self.shown_at.get(&m.id()).map_or(self.moment(), |s| s.0);
                if since == self.moment() {
                    let words: Vec<String> =
                        m.family().iter().filter(|p| p.is_text()).map(Mob::content).collect();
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
        Mob::group(self.stage.mobjects().iter().filter(|m| !kept.contains(&m.id())).cloned())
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
        if self.pass == Pass::Render
            && !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            let leaves: Vec<usize> = mobs.iter().flat_map(Mob::family).map(|m| m.id()).collect();
            sink.chrome(&leaves);
        }
        self.chrome = mobs;
    }

    /// The hook of the notice of the video: `mobs` become the notice of the chapter. They are
    /// in the chrome list too (the host puts them there), so `clear`, `canvas` and `mobjects`
    /// leave them and the reading checks skip them; named apart, every frame of the scene
    /// draws them, also without the chrome (#1344). Each call replaces the list.
    pub fn set_notice(&mut self, mobs: Vec<Mob>) {
        if self.pass == Pass::Render
            && !self.lint
            && let Some(sink) = self.sink.as_mut()
        {
            let leaves: Vec<usize> = mobs.iter().flat_map(Mob::family).map(|m| m.id()).collect();
            sink.notice(&leaves);
        }
        self.notice = mobs;
    }

    /// The camera mode of the chapter.
    pub fn camera_mode(&self) -> &'static CameraMode {
        self.camera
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
                .hint("add paragraph() and its say rows"));
        }
        match self.pass {
            Pass::Text => {}
            Pass::Order => {
                self.report.extend(self.layout.diagnostics());
            }
            Pass::Render => {
                // The last move ends after the narration: the narration waits at its end.
                let end = self.chapter_frames + self.delay;
                if self.frame > end {
                    self.narration_waits(self.narration.end_frame, self.frame - end);
                }
                self.wait_frames(self.chapter_frames + self.delay - self.frame);
                self.density();
                let keys = crate::camera::keys(self.camera, self.frame, self.fps);
                if !self.lint
                    && !keys.is_empty()
                    && let Some(sink) = self.sink.as_mut()
                {
                    // The chrome as it is now: a card can make new leaves after it named its
                    // chrome (`become` in an updater). The camera is at rest while the card
                    // plays, so only the leaves of its end matter.
                    let chrome: Vec<usize> =
                        self.chrome.iter().flat_map(Mob::family).map(|m| m.id()).collect();
                    sink.chrome(&chrome);
                    let notice: Vec<usize> =
                        self.notice.iter().flat_map(Mob::family).map(|m| m.id()).collect();
                    sink.notice(&notice);
                    sink.camera(&keys);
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
    use super::{FPS, compress, latex_in, split, step, tape};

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
                    assert!(compress(0, &tapes, &finals).is_ok());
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
        assert_eq!(compress(10, &[8, 4], &[8, 5]), Err((4, 5)));
        let times = compress(10, &[4, 2], &[2, 2]).unwrap();
        assert_eq!(times, [9.5, 10.0, 10.5, 11.0, 12.0, 13.0]);
    }

    #[test]
    fn frame_steps_add_up_to_the_time_as_in_manim() {
        // #330: Manim's `turn_animation_into_updater` sums the steps; at 60 fps it reaches
        // 1.0 on frame 60 and wraps a cycle there.
        let mut total = 0.0;
        for k in 0..FPS as i64 {
            total += step(k, FPS);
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
