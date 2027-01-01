//! The MP4 file of a video, from its scenes and its sound: `aula-render` draws the frames, and ffmpeg encodes them.
//! `aula export` saves the scenes and the sound in its run, and `aula export-cloud` has those that a build saved.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process;
use std::sync::{Arc, Mutex, OnceLock};

use aula_caption::CaptionedVideo;
use aula_check::numbers::duration_text;
use aula_contract::{ChapterTimes, DrawnFrames, NarrationLanguage, VideoTimes};
use aula_diagnostic::Diagnostic;
use aula_sound::mix::{ChapterAudio, join};
use aula_timing::SAMPLE_RATE;
use cached_dag::{both, in_order};
use serde::Serialize;

use crate::chapters::Failed;
use crate::command::{Command, ExportCaptions};
use crate::draw::{Encoder, Scene, clip, clip_memory, make_folder, write};
use crate::export::plan::{
    ExportChapter, ExportOptions, HeardClip, VideoFormat, chapter_args, clip_input, export_plan,
    export_sync, heard_clips, mp4_file, sound_args,
};
use crate::export_cloud::Folder;
use crate::ffmpeg::{Ran, Stop, cannot_run};
use crate::host::{Failure, random_name, read, remove};
use crate::kept::Kept;
use crate::kept_answer::Build;
use crate::nodes::{Context, MORE, Place, Runner, run, too_large};
use crate::progress::Say;
use crate::{Files, StartFfmpeg, lock};

/// The arguments of an ffmpeg that writes only errors, and asks nothing.
const QUIET: [&str; 5] = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"];

/// The memory of the sound of a video with `samples` samples: the sound of each chapter, all of it, its WAV file, and an ffmpeg.
pub fn sound_memory(samples: u32) -> u64 {
    (72 << 20) + 16 * u64::from(samples)
}

/// The folder of the files that the command needs only until its end: the drop removes it.
pub struct WorkFolder<'a> {
    files: &'a dyn Files,
    pub path: PathBuf,
}

impl<'a> WorkFolder<'a> {
    /// A new folder in `temp`, the folder of the temporary files.
    pub fn new(files: &'a dyn Files, temp: &str) -> Result<Self, Failure> {
        let path = Path::new(temp).join(format!("aula-{}", random_name()?));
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
    let held = kept.queue.holds(&what, clip_memory(format, 0));
    held.map_err(|error| too_large(&error, &fix))
}

/// The ffmpeg on the PATH.
pub struct Ffmpeg {
    pub command: StartFfmpeg,
    pub stop: Arc<Stop>,
    /// What it says of its version, how it was built and its libraries: [`Self::starts`] asks it.
    build: OnceLock<String>,
}

fn missing() -> Failed {
    Diagnostic::error("ffmpeg is not on the PATH").code("api-error").hint("install ffmpeg").into()
}

/// The end of an ffmpeg that is on the PATH.
fn started(ran: Option<Ran>) -> Result<Ran, Failed> {
    ran.ok_or_else(missing)
}

/// Makes the file `out`, with no bytes. Call it before the ffmpeg that writes the file: `files` gives a new file the rights that
/// the person wants, and ffmpeg keeps them. A file that ffmpeg itself makes has the rights of the umask of this process.
fn new_file(files: &dyn Files, out: &str) -> Result<(), Failure> {
    write(files, Path::new(out), &[]).map(drop)
}

impl Ffmpeg {
    pub fn new(command: StartFfmpeg, stop: Arc<Stop>) -> Self {
        Self { command, stop, build: OnceLock::new() }
    }

    fn with(&self, args: &[&str]) -> Result<process::Command, Failed> {
        let mut command = (self.command)().map_err(|error| match error.kind() {
            ErrorKind::NotFound => missing(),
            _ => cannot_run(&error).into(),
        })?;
        command.args(args);
        Ok(command)
    }

    /// Runs it with `args`, and gives an error when it fails.
    fn run(&self, args: &[String]) -> Result<(), Failed> {
        let mut command = self.with(&QUIET)?;
        command.args(args);
        started(self.stop.run(&mut command, None)?)?.passed()
    }

    /// An error when it does not start. Call it before the other work.
    pub fn starts(&self) -> Result<(), Failed> {
        let ran = started(self.stop.run(&mut self.with(&["-version"])?, None)?)?;
        ran.passed()?;
        self.build.get_or_init(|| ran.stdout);
        Ok(())
    }

    /// The build of ffmpeg: another one can make another file.
    fn build(&self) -> &str {
        self.build.get().map_or("", String::as_str)
    }
}

/// The progress of the pictures of an MP4 file.
pub struct Progress {
    pub say: Arc<Say>,
    /// The drawn frames of each chapter, and all its frames.
    frames: Mutex<Vec<(usize, usize)>>,
}

impl Progress {
    pub fn new(say: Arc<Say>) -> Self {
        Self { say, frames: Mutex::default() }
    }

    fn starts(&self, frames: impl Iterator<Item = usize>) {
        *lock(&self.frames) = frames.map(|count| (0, count)).collect();
    }

    /// The first `drawn` frames of the chapter `at` are drawn: with no number, all of them.
    fn drew(&self, at: usize, drawn: Option<usize>) {
        let mut frames = lock(&self.frames);
        let one = &mut frames[at];
        let drawn = drawn.unwrap_or(one.1);
        if one.0 == drawn {
            return;
        }
        one.0 = drawn;
        let (drawn, count) = frames.iter().fold((0, 0), |all, one| (all.0 + one.0, all.1 + one.1));
        (self.say)(DrawnFrames { drawn, count }.to_string(), drawn < count);
    }
}

/// Whether the clip `file` has sound. With no output file, ffmpeg always ends with an error.
fn heard(ffmpeg: &Ffmpeg, file: &str) -> Result<bool, Failed> {
    let mut command = ffmpeg.with(&[])?;
    command.args(clip_input(file));
    let ran = started(ffmpeg.stop.run(&mut command, None)?)?;
    if ran.reads() {
        return Ok(ran.sound());
    }
    let error = format!("ffmpeg cannot read the clip {file} as an MP4, WebM, WAV or MP3 file");
    Err(Diagnostic::error(error).code("api-error").hint("save the clip again as MP4").into())
}

/// The video of a chapter to make, with its clips.
pub struct ChapterToRender {
    /// The saved files of the video. The name of a file has the SHA-256 of its bytes.
    folder: Folder,
    /// The name of the file of its scene.
    scene_file: String,
    scene: Arc<Scene>,
    chapter: ExportChapter,
    format: VideoFormat,
    /// Its number in the video.
    at: usize,
    /// The file that ffmpeg writes.
    out: String,
}

impl ChapterToRender {
    pub fn memory(&self) -> u64 {
        clip_memory(self.format, self.chapter.clips.len())
    }

    /// What the name of its file in the asset cache is made from.
    pub fn key<'a>(&'a self, build: Build<'a>, ffmpeg: &'a Ffmpeg) -> impl Serialize + use<'a> {
        let Self { scene_file, chapter, format, .. } = self;
        (build, ffmpeg.build(), scene_file, chapter, format)
    }

    /// Makes the bytes of the MP4 file.
    pub fn render(&self, ffmpeg: &Ffmpeg, progress: &Progress) -> Result<Vec<u8>, Failed> {
        let Self { folder, scene, chapter, format, at, out, .. } = self;
        let mut command = ffmpeg.with(&QUIET)?;
        command.args(chapter_args(chapter, *format, &folder.path.to_string_lossy(), out));
        let encoder = Encoder { ffmpeg: &mut command, stop: &ffmpeg.stop };
        let size = (format.width as u16, format.height as u16);
        let drew = |drawn| progress.drew(*at, Some(drawn));
        new_file(&*folder.files, out)?;
        started(clip(scene, chapter, size, encoder, &drew)?)?.passed()?;
        Ok(read(&*folder.files, out)?)
    }
}

/// The sound of a video to make: the final sounds of its chapters, and its clips.
pub struct SoundToEncode {
    pub folder: Folder,
    pub times: Arc<VideoTimes>,
    /// The clips that can have sound.
    pub clips: Vec<HeardClip>,
    /// The WAV file that ffmpeg reads.
    pub wav: String,
    /// The file that ffmpeg writes.
    pub out: String,
}

impl SoundToEncode {
    pub fn memory(&self) -> u64 {
        sound_memory(self.times.chapters.iter().map(|chapter| chapter.samples).sum())
    }

    /// What the name of its file in the asset cache is made from.
    pub fn key<'a>(&'a self, build: Build<'a>, ffmpeg: &'a Ffmpeg) -> impl Serialize + use<'a> {
        let chapter = |one: &'a ChapterTimes| (&one.sound, one.samples);
        let chapters: Vec<_> = self.times.chapters.iter().map(chapter).collect();
        (build, ffmpeg.build(), chapters, &self.clips)
    }

    /// Makes the bytes of the AAC sound in an MP4 file.
    pub fn encode(&self, ffmpeg: &Ffmpeg) -> Result<Vec<u8>, Failed> {
        let Self { folder, times, clips, wav, out } = self;
        let sound = {
            let sounds = times.chapters.iter().map(|one| Ok((folder.sound(one)?, one.samples)));
            let sounds = sounds.collect::<Result<Vec<_>, Failed>>()?;
            let parts =
                sounds.iter().map(|(samples, length)| ChapterAudio { samples, length: *length });
            join(&parts.collect::<Vec<_>>())
        };
        write(&*folder.files, Path::new(wav), &aula_media::float_wav(&sound, SAMPLE_RATE as u32))?;
        drop(sound);
        let path = folder.path.to_string_lossy();
        let mut with_sound = Vec::new();
        for clip in clips {
            if heard(ffmpeg, &format!("{path}/{}", clip.file))? {
                with_sound.push(clip.clone());
            }
        }
        new_file(&*folder.files, out)?;
        ffmpeg.run(&sound_args(wav, &with_sound, &path, out))?;
        Ok(read(&*folder.files, out)?)
    }
}

/// What a video shows and says.
pub struct Film<'a> {
    /// The saved files of the video.
    pub folder: &'a Folder,
    /// The names of the chapters: those of their files in the work folder.
    pub names: &'a [String],
    /// The scene of each chapter.
    pub scenes: &'a [Arc<Scene>],
    /// The saved times of the video.
    pub saved: &'a Arc<VideoTimes>,
    /// The times, at the frame rate of the file.
    pub times: &'a CaptionedVideo,
    pub background: &'a str,
    pub language: NarrationLanguage,
}

/// The line of an export of the video `local_id` that stops after its check.
pub fn stopped_line(local_id: &str) -> String {
    format!("export {local_id}: stopped at check: fix the errors above")
}

/// The result of an export: the MP4 file, its length in seconds, its voice and the track of its music.
pub fn result_line(file: &str, seconds: f64, voice: &str, music: Option<&str>) -> String {
    let music = music.map(|track| format!(", music {track}")).unwrap_or_default();
    format!("{file}: {}, voice {voice}{music}", duration_text(seconds))
}

/// The file to write.
pub struct Mp4 {
    pub out: String,
    pub format: VideoFormat,
    pub captions: Option<ExportCaptions>,
}

/// What a finished file is.
pub struct Made {
    pub seconds: f64,
    /// The SRT file next to it.
    pub srt: Option<String>,
}

impl Mp4 {
    /// The file `out` of `command`, which gives a relative path from the folder `cwd`. An error when the memory of `kept` cannot hold a chapter of it.
    pub fn new(
        command: &Command,
        cwd: &str,
        out: Option<&String>,
        kept: &Kept,
    ) -> Result<Self, Failed> {
        let out = mp4_file(cwd, out.map_or("", String::as_str))?;
        let format = VideoFormat::new(command.resolution, command.fps);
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
        progress.starts(film.times.video.chapters.iter().map(|one| one.frames.len()));
        let Self { ref out, format, captions } = *self;
        let plan = export_plan(
            film.times,
            &ExportOptions {
                work: &work.path.to_string_lossy(),
                out,
                chapters: film.names,
                captions,
                theme: film.saved.captions,
                notice: film.saved.notice.as_deref(),
                background: film.background,
                language: film.language,
            },
        );
        let sound = async {
            let sound = Box::new(SoundToEncode {
                folder: film.folder.clone(),
                times: Arc::clone(film.saved),
                clips: heard_clips(&film.times.video),
                wav: format!("{}.wav", plan.audio),
                out: plan.audio.clone(),
            });
            let bytes = run!(runner, Place::default(), EncodeSound { sound })?;
            Ok::<_, Failed>(write(files, Path::new(&plan.audio), &bytes)?)
        };
        let videos = plan.chapters.into_iter().zip(film.scenes).zip(&film.saved.chapters);
        let videos = videos.enumerate().map(async |(at, (((out, chapter), scene), saved))| {
            let video = Box::new(ChapterToRender {
                folder: film.folder.clone(),
                scene_file: saved.scene.scene.name.clone(),
                scene: Arc::clone(scene),
                chapter,
                format,
                at,
                out: out.clone(),
            });
            let place = Place { chapter: at, ..Place::default() };
            let bytes = run!(runner, place, Render { video })?;
            progress.drew(at, None);
            Ok(write(files, Path::new(&out), &bytes)?)
        });
        // The other programs end before the work folder goes.
        both(sound, in_order(videos)).await.inspect_err(|_| ffmpeg.stop.end())?;
        (progress.say)("writing the MP4 file".to_owned(), false);
        make_folder(files, Path::new(out).parent().unwrap_or(Path::new("/")))?;
        write(files, Path::new(&plan.concat.0), plan.concat.1.as_bytes())?;
        write(files, Path::new(&plan.captions.0), plan.captions.1.as_bytes())?;
        new_file(files, out)?;
        ffmpeg.run(&plan.ffmpeg)?;
        let written = started(ffmpeg.stop.run(&mut ffmpeg.with(&["-i", out])?, None)?)?;
        let seconds = written.seconds(out)?;
        export_sync(out, seconds, film.times.video.end.seconds, format.fps)?;
        if let Some((file, text)) = &plan.srt {
            write(files, Path::new(file), text.as_bytes())?;
        }
        Ok(Made { seconds, srt: plan.srt.map(|(file, _)| file) })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_lines_of_an_export() {
        assert_eq!(stopped_line("demo"), "export demo: stopped at check: fix the errors above");
        let voice = "aula/george";
        assert_eq!(
            result_line("out.mp4", 252.0, voice, Some("major-125")),
            "out.mp4: 4 min 12 s, voice aula/george, music major-125"
        );
        assert_eq!(
            result_line("out.mp4", 12.44, voice, None),
            "out.mp4: 12.4 s, voice aula/george"
        );
    }
}
