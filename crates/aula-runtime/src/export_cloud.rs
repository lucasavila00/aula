//! `aula export-cloud`: the MP4 file of a video from the files that a build saved (docs/contracts/build-play.md). It loads no
//! project, runs no JavaScript, makes no speech and sends no request.

use std::path::PathBuf;
use std::process;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use aula_check::export::{VideoFormat, mp4_file, result_line};
use aula_check::saved::saved_video;
use aula_check::types::{SnapshotCaptions, SnapshotLook};
use aula_command::Command;
use aula_contract::{
    ChapterSound, ChapterTimes, PlayerVideo, SavedScene, ThemeCaptions, VIDEO_FILE, VideoTimes,
};
use aula_diagnostic::Diagnostic;
use aula_site::paths::resolve;
use aula_stage::mix::{Part, join};
use aula_stage::sound::decode;
use serde::de::DeserializeOwned;

use crate::Files;
use crate::chapters::{Failed, guarded};
use crate::checking::problems;
use crate::draw::Scene;
use crate::host::read;
use crate::jobs::Jobs;
use crate::kept::Kept;
use crate::mp4::{Did, Ffmpeg, Film, Made, Mp4, WorkFolder, Works};

/// The time between two lines of the progress of the drawing.
const QUIET: Duration = Duration::from_secs(5);

/// The height of the file, in pixels, with no `--resolution`.
const HEIGHT: u32 = 1080;

/// What `aula export-cloud` gets from its process.
pub struct ExportCloud<'a> {
    /// The files of the disk.
    pub files: &'a dyn Files,
    /// The current folder.
    pub cwd: String,
    /// The folder of the temporary files.
    pub temp: String,
    /// The number of cores that it can use.
    pub cores: u32,
    /// The free memory in bytes.
    pub free: u64,
    /// Gives the command that starts ffmpeg, with no argument.
    pub ffmpeg: &'a (dyn Fn() -> process::Command + Sync),
    /// Prints a line of the progress, or the result.
    pub say: &'a (dyn Fn(&str) + Sync),
}

/// The folder of the saved files of a video.
struct Folder<'a> {
    files: &'a dyn Files,
    path: PathBuf,
}

fn wrong_file(name: &str, why: impl std::fmt::Display) -> Failed {
    let error = Diagnostic::error(format!("the saved file {name}: {why}")).code("api-error");
    error.hint("use the files and the program of the version of aula that built the video").into()
}

impl Folder<'_> {
    fn path(&self, name: &str) -> String {
        self.path.join(name).to_string_lossy().into_owned()
    }

    fn json<T: DeserializeOwned>(&self, name: &str) -> Result<T, Failed> {
        let bytes = read(self.files, &self.path(name))?;
        serde_json::from_slice(&bytes).map_err(|error| wrong_file(name, error))
    }

    fn scene(&self, SavedScene { scene, pictures }: &SavedScene) -> Result<Scene, Failed> {
        let bytes = aula_scene::gunzip(&read(self.files, &self.path(&scene.name))?)
            .map_err(|error| wrong_file(&scene.name, error))?;
        // A scene names each picture by the SHA-256 of its bytes, which is the name of the file.
        let pictures = pictures
            .iter()
            .map(|one| Ok((one.name.clone(), read(self.files, &self.path(&one.name))?)));
        Ok(Scene { bytes, pictures: pictures.collect::<Result<_, Failed>>()? })
    }

    /// The final sound of `chapter`, with its tail.
    fn sound(&self, chapter: &ChapterTimes) -> Result<Vec<f32>, Failed> {
        let ChapterSound::Saved { file, tail } = &chapter.sound else {
            let error = Diagnostic::error("the video has no final sound: the browser speaks it");
            return Err(error.code("api-error").hint("build it with prebuilt sound").into());
        };
        let samples = (chapter.samples + tail) as usize;
        decode(&read(self.files, &self.path(file))?, samples).map_err(|why| wrong_file(file, why))
    }
}

/// The frames that are drawn, and the time of the last line about them.
struct Drawing<'a> {
    count: usize,
    now: Mutex<(usize, Instant)>,
    say: &'a (dyn Fn(&str) + Sync),
}

impl Drawing<'_> {
    fn did(&self, did: Did) {
        match did {
            Did::Frame => {
                let mut now = self.now.lock().unwrap_or_else(PoisonError::into_inner);
                let (drawn, last) = &mut *now;
                *drawn += 1;
                if *drawn == self.count || last.elapsed() >= QUIET {
                    *last = Instant::now();
                    (self.say)(&format!("drew {drawn}/{} frames", self.count));
                }
            }
            Did::Chapters => (self.say)("writing the MP4 file"),
        }
    }
}

/// `aula export-cloud <video> <file.mp4>`: writes the file, and says its progress and its result.
///
/// # Errors
///
/// An argument is wrong, a saved file is not there or is not right, or ffmpeg fails.
pub fn export_cloud(command: &Command, with: &ExportCloud<'_>) -> Result<(), Vec<Diagnostic>> {
    guarded(|| export(command, with)).map_err(problems)
}

fn export(command: &Command, with: &ExportCloud<'_>) -> Result<(), Failed> {
    let ExportCloud { files, cwd, temp, cores, free, ffmpeg, say } = with;
    let place = |at: usize| command.positional.get(at).map_or("", String::as_str);
    let out = mp4_file(cwd, place(1))?;
    let folder = Folder { files: *files, path: resolve(cwd, place(0)).into() };
    let video: PlayerVideo = folder.json(VIDEO_FILE)?;
    let voice = command.narrator.as_ref().unwrap_or(&video.narrator);
    let times = video.times.get(voice).ok_or_else(|| {
        let voices: Vec<_> = video.times.keys().map(String::as_str).collect();
        Diagnostic::error(format!("the video has no prebuilt voice {voice}"))
            .code("wrong-argument")
            .hint(format!("give one of its voices: {}", voices.join(", ")))
    })?;
    let kept = Arc::new(Kept::new(*cores));
    let jobs = Jobs::new(*cores, Arc::clone(&kept));
    let (stop, command_of) = (jobs.stop(), || Ok(ffmpeg()));
    let ffmpeg = Ffmpeg { command: &command_of, stop: &stop };
    ffmpeg.starts()?;

    say("reading the saved files");
    let times: VideoTimes = folder.json(times)?;
    let chapters = &times.chapters;
    let ended = Box::new(|| false);
    let works = Works { kept: &kept, run: 0, most: jobs.at_once(*free) as usize, ended };
    let sounds = works.at_once(chapters.iter().map(|one| || folder.sound(one)).collect())?;
    let parts = sounds.iter().zip(chapters);
    let parts: Vec<_> = parts.map(|(samples, one)| Part { samples, length: one.samples }).collect();
    let sound = join(&parts);
    let scenes = chapters.iter().map(|one| folder.scene(&one.scene));
    let scenes = scenes.collect::<Result<Vec<_>, _>>()?;
    let frames = scenes.iter().map(Scene::frames).collect::<Result<Vec<_>, _>>()?;

    let format = VideoFormat::new(Some(command.resolution.unwrap_or(HEIGHT)), command.fps);
    let all = saved_video(&times, &frames, format.fps);
    let clips = all.video.chapters.iter().flat_map(|chapter| &chapter.clips);
    let clips = clips.map(|one| {
        (folder.path(&one.path), one.image.as_ref().map(|picture| folder.path(picture)))
    });
    let ThemeCaptions { on, size, colors } = times.captions;
    let look = SnapshotLook {
        narrator: voice.clone(),
        notice: times.notice.clone(),
        captions: SnapshotCaptions { on, size, colors },
        // It is in the sound.
        music: None,
    };
    let names: Vec<_> = (0..chapters.len()).map(|at| format!("{at:02}")).collect();
    let film = Film {
        names: &names,
        scenes: &scenes,
        times: &all,
        sound: &sound,
        clips: clips.collect(),
        look: &look,
        background: chapters.first().map_or("", |one| &one.background),
        language: times.language,
    };
    let count = all.video.chapters.iter().map(|one| one.frames.len()).sum();
    let drawing = Drawing { count, now: Mutex::new((0, Instant::now())), say: *say };
    let file = Mp4 { out: &out, format, captions: command.captions };
    let work = WorkFolder::new(*files, temp)?;
    let Made { seconds, .. } =
        file.write(film, *files, &work, &ffmpeg, &works, &|did| drawing.did(did))?;
    say(&result_line(&out, seconds, Some(voice), None));
    Ok(())
}
