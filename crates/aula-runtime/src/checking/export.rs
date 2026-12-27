//! `aula export`: the check of a video, then its MP4 file. The narration, the drawing, the sound and the pictures are made here;
//! ffmpeg encodes them.

use std::path::{Path, PathBuf};
use std::process;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use aula_check::export::{
    ClipFile, ExportOptions, VideoFormat, drawn_line, export_plan, export_sync, mp4_file,
    narrating_line, result_line, stopped_line,
};
use aula_check::run::end;
use aula_check::steps::{LoadedVideo, SceneDrawn, SceneTimeline};
use aula_check::targets::run_targets;
use aula_check::types::{CheckEnd, CheckRun, SnapshotMusic, VideoOutcome};
use aula_check::video::VideoToCheck;
use aula_command::Command;
use aula_contract::NarrationLanguage;
use aula_diagnostic::{Diagnostic, report};
use aula_narration::captions::captioned;
use aula_narration::chapters::{ChapterDrawing, DrawKeeps};
use aula_narration::cue::{CueSpeech, CueTime};
use aula_narration::lexicon::FrontEnd;
use aula_narration::script::Cue;
use aula_site::{HostedFile, catalog, hosted_file, stems};
use aula_stage::mix::{ChapterMix, Part, Sound, join};
use aula_stage::music::{self, Bed, Ducks, Mix};
use aula_stage::timeline::{ChapterTimeline, Timed, sounds};

use super::{Checking, ended, made_of, say, text_of};
use crate::Files;
use crate::chapters::{Failed, Steps, of_json};
use crate::draw::{Encoder, Scene, clip, make_folder};
use crate::ffmpeg::{Ran, cannot_run};
use crate::host::{Failure, read, remove};
use crate::hosted::{self, Got};
use crate::run::State;

/// The arguments of an ffmpeg that writes only errors, and asks nothing.
const QUIET: [&str; 5] = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"];

/// The folder of the files that the command needs only until its end: the drop removes it.
pub(super) struct WorkFolder<'a> {
    files: &'a dyn Files,
    pub path: PathBuf,
}

impl Drop for WorkFolder<'_> {
    fn drop(&mut self) {
        // It is in the folder of the temporary files: the system removes what stays.
        let _ = remove(self.files, &self.path);
    }
}

/// An error of the music.
pub(super) fn no_music(message: String) -> Failed {
    Diagnostic::error(message).code("music-error").into()
}

/// The end of an ffmpeg that is on the PATH.
fn started(ran: Option<Ran>) -> Result<Ran, Failed> {
    let missing =
        || Diagnostic::error("ffmpeg is not on the PATH").code("api-error").hint("install ffmpeg");
    ran.ok_or_else(|| missing().into())
}

/// The sound of chapter `index` of `count`: its music, and the speech of each cue at its place.
pub(super) fn mixed(
    bed: Option<&Bed>,
    timeline: &ChapterTimeline,
    speeches: &[CueSpeech],
    (index, count): (usize, usize),
) -> Result<Vec<f32>, String> {
    let speeches: Vec<_> = speeches.iter().map(|one| Some(&*one.samples)).collect();
    let chapter = || music::Chapter::of(timeline, &speeches, index as u32, count as u32);
    let mix = match bed {
        Some(bed) => ChapterMix::new(bed, &chapter())?,
        None => ChapterMix::silent(timeline.samples as u32),
    };
    let sounds = sounds(&timeline.cues, &speeches)?;
    let sounds: Vec<_> =
        sounds.iter().map(|(at, samples)| Sound { at: *at as u32, samples }).collect();
    mix.mix(&sounds)
}

/// Checks that this computer speaks the voice of an export: `asked` (`--narrator`), or else `narrator`, that of the video.
fn spoken(
    asked: Option<&str>,
    narrator: &String,
    language: NarrationLanguage,
) -> Result<(), Diagnostic> {
    let live = catalog::default_voice(language);
    match asked {
        Some(voice) if voice == live => Ok(()),
        Some(voice) => Err(Diagnostic::error(format!(
            "aula export cannot speak {voice} in a video with the language {}",
            language.tag()
        ))
        .code("wrong-argument")
        .hint(format!("give --narrator {live}"))),
        None => catalog::not_live(std::slice::from_ref(narrator), language).map_or(Ok(()), |problem| {
            Err(problem.hint(format!(
                "add --narrator {live} to export with the voice of aula, or share the link of aula-cloud"
            )))
        }),
    }
}

/// The drawn chapters.
type Drawn = Vec<(SceneTimeline, Scene)>;

impl Checking {
    /// The ffmpeg of the run, with `args`.
    fn ffmpeg(&self, args: &[&str]) -> Result<process::Command, Failed> {
        let command = self.first.ask(|scope| State::of(scope).host.ffmpeg());
        let mut command = command.ok_or_else(ended)?.map_err(|error| cannot_run(&error))?;
        command.args(args);
        Ok(command)
    }

    /// Runs ffmpeg with `args`, and gives an error when it fails.
    fn run_ffmpeg(&self, args: &[String]) -> Result<(), Failed> {
        let mut command = self.ffmpeg(&QUIET)?;
        command.args(args);
        Ok(started(self.stop.run(command, None)?)?.passed()?)
    }

    /// What ffmpeg says about the media file `file`. With no output file, it always ends with an error.
    fn probed(&self, file: &str) -> Result<Ran, Failed> {
        started(self.stop.run(self.ffmpeg(&["-i", file])?, None)?)
    }

    pub(super) fn write(&self, file: &str, bytes: &[u8]) -> Result<(), Failure> {
        let failed = |error| Failure::of_file(&error, &format!("write {file}"));
        self.files.write(Path::new(file), bytes).map_err(failed)
    }

    pub(super) fn work_folder(&self) -> Result<WorkFolder<'_>, Failed> {
        let mut random = [0; 8];
        getrandom::fill(&mut random).map_err(|error| Failure::from(error.to_string()))?;
        let path = Path::new(&self.temp).join(format!("aula-{:016x}", u64::from_ne_bytes(random)));
        make_folder(&*self.files, &path)?;
        Ok(WorkFolder { files: &*self.files, path })
    }

    /// Checks the video `id`, with each open move an error: the end of the check, and the script of each chapter.
    fn before(&self, id: &str, loaded: LoadedVideo) -> Result<(CheckEnd, Vec<Vec<Cue>>), Failed> {
        let parts = self.thumbnail_of(id)?.0.err().unwrap_or_default();
        let plan = run_targets(loaded.last_chapter(), &[])?;
        let video =
            VideoToCheck { parts, open_moves_are_errors: true, ..self.video(id, loaded, plan) };
        let warnings_are_errors = video.warnings_are_errors;
        let steps = Steps::new(Arc::clone(&self.pool), id.to_owned(), None);
        let made = made_of(&steps, &self.narrator.another(), video);
        self.print(steps.printed());
        let ((model, _), _, cues) = made?;
        let end = end(CheckRun {
            label: id.to_owned(),
            videos: vec![VideoOutcome::Checked { model: Box::new(model) }],
            playlist: vec![],
            json: false,
            warnings_are_errors,
            site: false,
        });
        Ok((end, cues))
    }

    /// Writes what the code of the chapters wrote, then `lines`.
    pub(super) fn say(&self, lines: &[String]) -> Result<(), Failed> {
        let (printed, text) = (self.take_printed(), text_of(lines));
        let said = self.first.ask(move |scope| say(State::of(scope), printed, &text, false));
        Ok(said.ok_or_else(ended)??)
    }

    /// The speech of the cues of each chapter of `cues`.
    fn narrated(&self, cues: &[Vec<Cue>]) -> Result<Vec<Vec<CueSpeech>>, Failed> {
        let all: Vec<_> = cues.iter().flatten().collect();
        let speaking = |at: usize| {
            self.told(narrating_line(at + 1, all.len(), &all[at].text), false);
        };
        let mut speech = self.narrator.another().speak(&all, self.most()?, speaking)?.into_iter();
        Ok(cues.iter().map(|own| speech.by_ref().take(own.len()).collect()).collect())
    }

    /// The drawing of each chapter of the video `id` on the times of its cues, or the problems that stopped it. `drew` gets
    /// the index of each chapter, and whether it has its picture.
    pub(super) fn drawn(
        &self,
        id: &str,
        chapters: impl Iterator<Item = (Vec<Cue>, Vec<CueTime>)>,
        drew: impl Fn(usize, bool),
    ) -> Result<Result<Drawn, Vec<Diagnostic>>, Failed> {
        let drawing = |(chapter, (cues, times)): (u32, (Vec<Cue>, _))| {
            Ok((chapter, ChapterDrawing::new(&cues, times, DrawKeeps::Scene)?))
        };
        let drawings = (0..).zip(chapters).map(drawing).collect::<Result<_, Diagnostic>>()?;
        let steps = Steps::new(Arc::clone(&self.pool), id.to_owned(), None);
        let made = steps.draw(drawings);
        self.print(steps.printed());
        let (mut drawn, mut problems, mut failed) = (Vec::new(), Vec::new(), false);
        for (at, (value, bytes)) in made?.into_iter().enumerate() {
            let SceneDrawn { diagnostics, timeline, pictures } = of_json(&value)?;
            let chapter = timeline.zip(Scene::of(bytes, pictures));
            drew(at, chapter.is_some());
            match chapter {
                Some(chapter) => drawn.push(chapter),
                None => {
                    failed = true;
                    problems.extend(diagnostics);
                }
            }
        }
        Ok(if failed { Err(problems) } else { Ok(drawn) })
    }

    /// The bytes of each of `files`, which come to the asset cache first.
    pub(super) fn hosted(&self, files: Vec<HostedFile>) -> Result<Vec<Vec<u8>>, Failed> {
        let begun = self.first.ask(move |scope| {
            let state = State::of(scope);
            let one = |file| {
                let path = state.hosted.path(&file);
                hosted::begin(state, file).map(|got| (path, got))
            };
            let begun = files.into_iter().map(one).collect::<Result<Vec<_>, _>>()?;
            Ok::<_, Failure>((begun, Arc::clone(&state.hosted.files)))
        });
        let (begun, files) = begun.ok_or_else(ended)??;
        let one = |(path, got): (PathBuf, Receiver<Got>)| {
            let got = hosted::wait(&got, || self.own.ended()).ok_or_else(ended)?;
            got.map_err(|failed| failed.diagnostic())?;
            Ok(read(&*files, &path.to_string_lossy())?)
        };
        begun.into_iter().map(one).collect()
    }

    /// The bed of the music of the video.
    pub(super) fn bed(&self, SnapshotMusic { track, seed }: &SnapshotMusic) -> Result<Bed, Failed> {
        let files = stems::pick(track, seed).map_err(no_music)?.files;
        let hosted = files.iter().map(|file| hosted_file(file, self.cloud.as_deref())).collect();
        let stems = self.hosted(hosted)?.into_iter().zip(&files);
        let stems = stems.map(|(wav, file)| stems::samples(&wav, &file.name).map_err(no_music));
        let stems = stems.collect::<Result<_, _>>()?;
        Bed::of(track, stems, Mix::DEFAULT, &Ducks::DEFAULT).map_err(no_music)
    }

    /// `aula export`: checks the video as `aula check` does, with each open move an error, and stops on an error. Then it
    /// narrates the script, draws each chapter on the narration, mixes the sound, and writes one MP4 file (H.264 and AAC).
    pub(super) fn export(&self, cwd: &str, command: &Command) -> Result<CheckEnd, Failed> {
        let selected = self.select(command.name, command.video.as_deref(), true)?;
        let id = selected.one()?;
        let loaded = self.load_one(&selected, None)?;
        let out = mp4_file(cwd, command.positional.first().map_or("", String::as_str))?;
        let language = self.project.declared.json.language;
        let asked = command.narrator.as_deref();
        spoken(asked, &loaded.look.narrator, language)?;
        let (names, look) = (loaded.names.clone(), loaded.look.clone());
        let background = loaded.background.clone();
        let (CheckEnd { mut lines, ok }, cues) = self.before(id, loaded)?;
        if !ok {
            lines.push(stopped_line(id));
            return Ok(CheckEnd { lines, ok: false });
        }
        // The rest takes long: the person reads the warnings before it.
        self.say(&lines)?;
        self.may_change()?;
        self.run_ffmpeg(&["-version".to_owned()])?;

        let work = self.work_folder()?;
        let narrated = self.narrated(&cues)?;
        let time = |CueSpeech { samples, words, sentences }: &CueSpeech| CueTime {
            samples: samples.len() as u32,
            words: words.clone(),
            sentences: sentences.clone(),
            spoken: None,
        };
        let timed = |own: &Vec<CueSpeech>| own.iter().map(time).collect();
        let drew =
            |at: usize, ok| self.told(drawn_line(at + 1, names.len(), &names[at], ok), false);
        let drawn = self.drawn(id, cues.into_iter().zip(narrated.iter().map(timed)), drew)?;
        let chapters = match drawn {
            Ok(chapters) => chapters,
            Err(problems) => {
                return Ok(CheckEnd { lines: report::error_lines(&problems), ok: false });
            }
        };
        let bed = look.music.as_ref().map(|music| self.bed(music)).transpose()?;
        let count = chapters.len();
        let mixes =
            chapters.iter().zip(&narrated).enumerate().map(|(index, ((timeline, _), own))| {
                let bed = bed.as_ref();
                move || mixed(bed, &timeline.chapter, own, (index, count)).map_err(no_music)
            });
        let mixes = self.at_once(mixes.collect())?;
        let parts = chapters.iter().zip(&mixes);
        let parts: Vec<_> = parts
            .map(|((timeline, _), samples)| Part {
                samples,
                length: timeline.chapter.samples as u32,
            })
            .collect();
        let sound = aula_media::float_wav(&join(&parts), music::RATE as u32);

        let format = VideoFormat::new(command.resolution, command.fps);
        let (timelines, scenes): (Vec<_>, Vec<_>) = chapters.into_iter().unzip();
        let timelines: Vec<_> =
            timelines.into_iter().map(|one| Timed::Drawn(one.chapter)).collect();
        let all = captioned(&timelines, format.fps.into(), FrontEnd::of(language));
        let clips = all.video.chapters.iter().flat_map(|chapter| &chapter.clips).map(|clip| {
            move || {
                let file = self.project.file(&clip.path)?;
                let picture = clip.image.as_ref().map(|image| self.project.file(image));
                let heard = self.probed(&file)?.sound();
                Ok(ClipFile { file, picture: picture.transpose()?, heard })
            }
        });
        let clips = self.at_once(clips.collect())?;
        let plan = export_plan(
            &all,
            &ExportOptions {
                work: &work.path.to_string_lossy(),
                out: &out,
                chapters: &names,
                format,
                captions: command.captions,
                look: &look,
                background: &background,
                language,
                clips: &clips,
            },
        );
        self.write(&plan.audio, &sound)?;
        let size = (format.width as u16, format.height as u16);
        let videos = plan.chapters.iter().zip(&scenes).map(|(chapter, scene)| {
            let stop = &self.stop;
            move || {
                let mut ffmpeg = self.ffmpeg(&QUIET)?;
                ffmpeg.args(&chapter.ffmpeg);
                Ok(started(clip(scene, chapter, size, Encoder { ffmpeg, stop })?)?.passed()?)
            }
        });
        self.at_once(videos.collect())?;
        make_folder(&*self.files, Path::new(&out).parent().unwrap_or(Path::new("/")))?;
        self.write(&plan.concat.0, plan.concat.1.as_bytes())?;
        self.write(&plan.captions.0, plan.captions.1.as_bytes())?;
        self.run_ffmpeg(&plan.ffmpeg)?;
        let seconds = self.probed(&out)?.seconds(&out)?;
        export_sync(&out, seconds, all.video.end.seconds, format.fps)?;
        let music = look.music.as_ref().map(|music| music.track.as_str());
        let mut lines = vec![result_line(&out, seconds, asked, music)];
        if let Some(srt) = plan.srt {
            self.write(&srt, plan.captions.1.as_bytes())?;
            lines.push(srt);
        }
        Ok(CheckEnd { lines, ok: true })
    }
}
