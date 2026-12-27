//! The MP4 file of a video, from its scenes and its sound: `aula-render` draws the frames, and ffmpeg encodes them.
//! `aula export` makes the scenes and the sound in its run, and `aula export-cloud` reads those that a build saved.

use std::path::{Path, PathBuf};
use std::process::Command;

use aula_check::export::{
    ClipFile, ExportOptions, VideoFormat, clip_input, export_plan, export_sync,
};
use aula_check::types::SnapshotLook;
use aula_command::Captions;
use aula_contract::NarrationLanguage;
use aula_diagnostic::Diagnostic;
use aula_narration::captions::CaptionedVideo;
use aula_stage::music;

use crate::Files;
use crate::chapters::Failed;
use crate::draw::{Encoder, Scene, clip, clip_memory, make_folder, write};
use crate::ffmpeg::{Ran, Stop};
use crate::host::{Failure, remove};
use crate::jobs::{self, Piece};
use crate::kept::Kept;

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
pub fn holds_clip(kept: &Kept, format: VideoFormat) -> Result<(), Diagnostic> {
    let what = format!("a chapter at --resolution {}", format.height);
    let fix = "use a lower --resolution, set a larger limits.maxMemoryGigabytes, or give the computer or the container more memory";
    kept.gate.holds(&what, clip_memory(format), fix)
}

/// The ffmpeg on the PATH.
pub struct Ffmpeg<'a> {
    /// Gives its command, with no argument.
    pub command: &'a (dyn Fn() -> Result<Command, Failed> + Sync),
    pub stop: &'a Stop,
}

/// The end of an ffmpeg that is on the PATH.
fn started(ran: Option<Ran>) -> Result<Ran, Failed> {
    let missing =
        || Diagnostic::error("ffmpeg is not on the PATH").code("api-error").hint("install ffmpeg");
    ran.ok_or_else(|| missing().into())
}

impl Ffmpeg<'_> {
    fn with(&self, args: &[&str]) -> Result<Command, Failed> {
        let mut command = (self.command)()?;
        command.args(args);
        Ok(command)
    }

    /// Runs it with `args`, and gives an error when it fails.
    fn run(&self, args: &[String]) -> Result<(), Failed> {
        let mut command = self.with(&QUIET)?;
        command.args(args);
        started(self.stop.run(command, None)?)?.passed()
    }

    /// An error when it does not start.
    pub fn starts(&self) -> Result<(), Failed> {
        self.run(&["-version".to_owned()])
    }

    /// What it says about the media file of `input`. With no output file, it always ends with an error.
    fn probed(&self, input: &[&str]) -> Result<Ran, Failed> {
        started(self.stop.run(self.with(input)?, None)?)
    }

    /// Whether the clip `file` has sound.
    pub fn heard(&self, file: &str) -> Result<bool, Failed> {
        let ran = self.probed(&clip_input(file).each_ref().map(String::as_str))?;
        if ran.reads() {
            return Ok(ran.sound());
        }
        let error = format!("ffmpeg cannot read the clip {file} as an MP4, WebM, WAV or MP3 file");
        Err(Diagnostic::error(error).code("api-error").hint("save the clip again as MP4").into())
    }
}

/// What a video shows and says.
pub struct Film<'a> {
    /// The names of the chapters: those of their files in the work folder.
    pub names: &'a [String],
    /// The scene of each chapter.
    pub scenes: &'a [Scene],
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
pub struct Mp4<'a> {
    pub out: &'a str,
    pub format: VideoFormat,
    pub captions: Option<Captions>,
}

/// What a finished file is.
pub struct Made {
    pub seconds: f64,
    /// The SRT file next to it.
    pub srt: Option<String>,
}

/// What the command did now.
#[derive(Clone, Copy)]
pub enum Did {
    /// It drew a frame.
    Frame,
    /// It encoded each chapter, and starts to put them in one file with the sound.
    Chapters,
}

/// Where the works of the command run, at the same time.
pub struct Works<'a> {
    pub kept: &'a Kept,
    /// The number of the run.
    pub run: u64,
    pub ended: Box<dyn Fn() -> bool + Sync + 'a>,
}

impl Works<'_> {
    /// Does `pieces` at the same time: what each one gave, in their order.
    pub fn at_once<T: Send>(
        &self,
        pieces: impl IntoIterator<Item = Piece<impl FnOnce() -> Result<T, Failed> + Send>>,
    ) -> Result<Vec<T>, Failed> {
        let pieces = pieces.into_iter().collect();
        let made = jobs::at_once(self.kept, self.run, &self.ended, pieces);
        made.ok_or_else(|| Failed::Isolate("the run ended".to_owned()))?.into_iter().collect()
    }
}

impl Mp4<'_> {
    /// Writes the file of `film`. `did` gets the progress.
    pub fn write(
        &self,
        film: Film<'_>,
        files: &dyn Files,
        work: &WorkFolder<'_>,
        ffmpeg: &Ffmpeg<'_>,
        works: &Works<'_>,
        did: &(dyn Fn(Did) + Sync),
    ) -> Result<Made, Failed> {
        let Self { out, format, captions } = *self;
        let clips = film.clips.into_iter().map(|(file, picture)| {
            let work = move || {
                let heard = ffmpeg.heard(&file)?;
                Ok(ClipFile { file, picture, heard })
            };
            Piece { memory: PROBE_MEMORY, work }
        });
        let clips = works.at_once(clips)?;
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
        let size = (format.width as u16, format.height as u16);
        let videos = plan.chapters.iter().zip(film.scenes).map(|(chapter, scene)| {
            let work = move || {
                let mut command = ffmpeg.with(&QUIET)?;
                command.args(&chapter.ffmpeg);
                let encoder = Encoder { ffmpeg: command, stop: ffmpeg.stop };
                started(clip(scene, chapter, size, encoder, &|| did(Did::Frame))?)?.passed()
            };
            Piece { memory: clip_memory(format), work }
        });
        works.at_once(videos)?;
        did(Did::Chapters);
        make_folder(files, Path::new(out).parent().unwrap_or(Path::new("/")))?;
        write(files, Path::new(&plan.concat.0), plan.concat.1.as_bytes())?;
        write(files, Path::new(&plan.captions.0), plan.captions.1.as_bytes())?;
        ffmpeg.run(&plan.ffmpeg)?;
        let seconds = ffmpeg.probed(&["-i", out])?.seconds(out)?;
        export_sync(out, seconds, film.times.video.end.seconds, format.fps)?;
        if let Some(srt) = &plan.srt {
            write(files, Path::new(srt), plan.captions.1.as_bytes())?;
        }
        Ok(Made { seconds, srt: plan.srt })
    }
}
