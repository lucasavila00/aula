//! The MP4 file of a video, from its scenes and its sound: `aula-render` draws the frames, and ffmpeg encodes them.
//! `aula export` saves the scenes and the sound in its run, and `aula export-cloud` has those that a build saved.

use std::path::{Path, PathBuf};
use std::process;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use aula_check::export::{
    ClipFile, ExportChapter, ExportOptions, VideoFormat, clip_input, export_plan, export_sync,
    mp4_file,
};
use aula_check::types::SnapshotLook;
use aula_command::{Captions, Command};
use aula_contract::{DrawnFrames, NarrationLanguage};
use aula_diagnostic::Diagnostic;
use aula_narration::captions::CaptionedVideo;
use aula_stage::music;
use cached_dag::in_order;

use crate::chapters::Failed;
use crate::draw::{Encoder, Scene, clip, clip_memory, make_folder, write};
use crate::ffmpeg::{Ran, Stop, cannot_run};
use crate::host::{Failure, remove};
use crate::kept::Kept;
use crate::nodes::{Context, MORE, Place, Runner, run, too_large};
use crate::progress::Say;
use crate::{Files, StartFfmpeg};

/// The arguments of an ffmpeg that writes only errors, and asks nothing.
const QUIET: [&str; 5] = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"];

/// The memory of an ffmpeg that only reads the start of a clip.
pub const PROBE_MEMORY: u64 = 72 << 20;

/// The folder of the files that the command needs only until its end: the drop removes it.
pub struct WorkFolder<'a> {
    files: &'a dyn Files,
    pub path: PathBuf,
}

impl<'a> WorkFolder<'a> {
    /// A new folder in `temp`, the folder of the temporary files.
    pub fn new(files: &'a dyn Files, temp: &str) -> Result<Self, Failure> {
        let mut random = [0; 8];
        getrandom::fill(&mut random).map_err(|error| Failure::from(error.to_string()))?;
        let path = Path::new(temp).join(format!("aula-{:016x}", u64::from_ne_bytes(random)));
        make_folder(files, &path)?;
        Ok(Self { files, path })
    }
}

impl Drop for WorkFolder<'_> {
    fn drop(&mut self) {
        // It is in the folder of the temporary files: the system removes what stays.
        let _ = remove(self.files, &self.path);
    }
}

/// An error when no chapter of `format` ever fits in the memory of the process.
fn holds_clip(kept: &Kept, format: VideoFormat) -> Result<(), Diagnostic> {
    let what = format!("a chapter at --resolution {}", format.height);
    let fix = format!("use a lower --resolution, {MORE}");
    let held = kept.queue.holds(&what, clip_memory(format));
    held.map_err(|error| too_large(&error, &fix))
}

/// The ffmpeg on the PATH.
pub struct Ffmpeg {
    pub command: StartFfmpeg,
    pub stop: Arc<Stop>,
}

/// The end of an ffmpeg that is on the PATH.
fn started(ran: Option<Ran>) -> Result<Ran, Failed> {
    let missing =
        || Diagnostic::error("ffmpeg is not on the PATH").code("api-error").hint("install ffmpeg");
    ran.ok_or_else(|| missing().into())
}

impl Ffmpeg {
    fn with(&self, args: &[&str]) -> Result<process::Command, Failed> {
        let mut command = (self.command)().map_err(|error| cannot_run(&error))?;
        command.args(args);
        Ok(command)
    }

    /// Runs it with `args`, and gives an error when it fails.
    fn run(&self, args: &[String]) -> Result<(), Failed> {
        let mut command = self.with(&QUIET)?;
        command.args(args);
        started(self.stop.run(&mut command, None)?)?.passed()
    }

    /// An error when it does not start.
    pub fn starts(&self) -> Result<(), Failed> {
        self.run(&["-version".to_owned()])
    }
}

/// The progress of the pictures of an MP4 file.
pub struct Progress {
    pub say: Arc<Say>,
    drawn: AtomicUsize,
    count: AtomicUsize,
}

impl Progress {
    pub fn new(say: Arc<Say>) -> Self {
        Self { say, drawn: AtomicUsize::new(0), count: AtomicUsize::new(0) }
    }

    /// A frame is drawn.
    fn drew(&self) {
        let drawn = self.drawn.fetch_add(1, Ordering::Relaxed) + 1;
        let count = self.count.load(Ordering::Relaxed);
        (self.say)(DrawnFrames { drawn, count }.to_string(), drawn < count);
    }
}

/// Whether the clip `file` has sound. With no output file, ffmpeg always ends with an error.
pub fn heard(ffmpeg: &Ffmpeg, file: &str) -> Result<bool, Failed> {
    let mut command = ffmpeg.with(&[])?;
    command.args(clip_input(file));
    let ran = started(ffmpeg.stop.run(&mut command, None)?)?;
    if ran.reads() {
        return Ok(ran.sound());
    }
    let error = format!("ffmpeg cannot read the clip {file} as an MP4, WebM, WAV or MP3 file");
    Err(Diagnostic::error(error).code("api-error").hint("save the clip again as MP4").into())
}

/// The clip `file` with its `picture`, and whether it has sound.
pub fn probe(ffmpeg: &Ffmpeg, file: &str, picture: Option<&str>) -> Result<ClipFile, Failed> {
    let heard = heard(ffmpeg, file)?;
    Ok(ClipFile { file: file.to_owned(), picture: picture.map(str::to_owned), heard })
}

/// Makes the video of `chapter`. `progress` gets each frame.
pub fn render(
    ffmpeg: &Ffmpeg,
    progress: &Progress,
    scene: &Scene,
    chapter: &ExportChapter,
    format: VideoFormat,
) -> Result<(), Failed> {
    let size = (format.width as u16, format.height as u16);
    let mut command = ffmpeg.with(&QUIET)?;
    command.args(&chapter.ffmpeg);
    let encoder = Encoder { ffmpeg: &mut command, stop: &ffmpeg.stop };
    started(clip(scene, chapter, size, encoder, &|| progress.drew())?)?.passed()
}

/// What a video shows and says.
pub struct Film<'a> {
    /// The names of the chapters: those of their files in the work folder.
    pub names: &'a [String],
    /// The scene of each chapter.
    pub scenes: &'a [Arc<Scene>],
    /// The times, at the frame rate of the file.
    pub times: &'a CaptionedVideo,
    /// The samples of the whole video, at [`music::RATE`].
    pub sound: &'a [f32],
    /// Each clip, in order: its file, and the file of the picture of a sound.
    pub clips: Vec<(String, Option<String>)>,
    pub look: &'a SnapshotLook,
    pub background: &'a str,
    pub language: NarrationLanguage,
}

/// The file to write.
pub struct Mp4 {
    pub out: String,
    pub format: VideoFormat,
    pub captions: Option<Captions>,
}

/// What a finished file is.
pub struct Made {
    pub seconds: f64,
    /// The SRT file next to it.
    pub srt: Option<String>,
}

impl Mp4 {
    /// The file `out` of `command`, which gives a relative path from the folder `cwd`. `height` is its height with no
    /// `--resolution`. An error when the memory of `kept` cannot hold a chapter of it.
    pub fn new(
        command: &Command,
        cwd: &str,
        out: Option<&String>,
        height: u32,
        kept: &Kept,
    ) -> Result<Self, Failed> {
        let out = mp4_file(cwd, out.map_or("", String::as_str))?;
        let format = VideoFormat::new(command.resolution.unwrap_or(height), command.fps);
        holds_clip(kept, format)?;
        Ok(Self { out, format, captions: command.captions })
    }

    /// Writes the file of `film`.
    pub async fn write(
        &self,
        film: Film<'_>,
        files: &dyn Files,
        work: &WorkFolder<'_>,
        runner: &Runner,
    ) -> Result<Made, Failed> {
        let Context { ffmpeg, progress, .. } = runner.context();
        let count = film.times.video.chapters.iter().map(|one| one.frames.len()).sum();
        progress.count.store(count, Ordering::Relaxed);
        let Self { ref out, format, captions } = *self;
        let clips =
            in_order(film.clips.into_iter().enumerate().map(async |(at, (file, picture))| {
                let place = Place { sentence: at, ..Place::default() };
                run!(runner, place, Probe { file, picture })
            }));
        let clips = clips.await?;
        let plan = export_plan(
            film.times,
            &ExportOptions {
                work: &work.path.to_string_lossy(),
                out,
                chapters: film.names,
                format,
                captions,
                look: film.look,
                background: film.background,
                language: film.language,
                clips: &clips,
            },
        );
        let sound = aula_media::float_wav(film.sound, music::RATE as u32);
        write(files, Path::new(&plan.audio), &sound)?;
        let videos = plan.chapters.into_iter().zip(film.scenes).enumerate();
        let videos = videos.map(async |(at, (chapter, scene))| {
            let scene = Arc::clone(scene);
            let place = Place { chapter: at, ..Place::default() };
            run!(runner, place, Render { scene, chapter, format })
        });
        // The other programs end before the work folder goes.
        in_order(videos).await.inspect_err(|_| ffmpeg.stop.end())?;
        (progress.say)("writing the MP4 file".to_owned(), false);
        make_folder(files, Path::new(out).parent().unwrap_or(Path::new("/")))?;
        write(files, Path::new(&plan.concat.0), plan.concat.1.as_bytes())?;
        write(files, Path::new(&plan.captions.0), plan.captions.1.as_bytes())?;
        ffmpeg.run(&plan.ffmpeg)?;
        let written = started(ffmpeg.stop.run(&mut ffmpeg.with(&["-i", out])?, None)?)?;
        let seconds = written.seconds(out)?;
        export_sync(out, seconds, film.times.video.end.seconds, format.fps)?;
        if let Some(srt) = &plan.srt {
            write(files, Path::new(srt), plan.captions.1.as_bytes())?;
        }
        Ok(Made { seconds, srt: plan.srt })
    }
}
