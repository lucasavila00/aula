//! `aula export`: the check of a video, then its MP4 file. The narration, the drawing, the sound and the pictures are made here;
//! ffmpeg encodes them.

use std::process;
use std::sync::Arc;

use aula_check::export::{VideoFormat, drawn_line, mp4_file, result_line, stopped_line};
use aula_check::run::end;
use aula_check::steps::{LoadedVideo, SceneDrawn, SceneTimeline};
use aula_check::targets::run_targets;
use aula_check::types::{CheckEnd, CheckRun, SnapshotMusic, VideoOutcome};
use aula_check::video::VideoToCheck;
use aula_command::Command;
use aula_contract::ServerVoice;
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
use cached_dag::in_order;
use futures_util::future::FutureExt;

use super::saving::StoredVoice;
use super::speaking::Said;
use super::{Checking, made_of, say, text_of};
use crate::chapters::{Failed, Steps, of_json};
use crate::draw::Scene;
use crate::ffmpeg::cannot_run;
use crate::host::{Failure, read};
use crate::hosted;
use crate::mp4::{Did, Ffmpeg, Film, Made, Mp4, WorkFolder, holds_clip};
use crate::nodes::{Layer, Output, Place, VideoNode, wrong_kind};
use crate::run::State;
use crate::speech_server::SpeechServer;

/// An error of the music.
pub fn no_music(message: String) -> Failed {
    Diagnostic::error(message).code("music-error").into()
}

/// The memory of the final sound of a chapter with `samples` samples: to mix it, and to encode or to decode it.
pub fn mix_memory(samples: u32) -> u64 {
    (4 << 20) + 26 * u64::from(samples)
}

/// The sound of chapter `index` of `count`: its music, and the speech of each cue at its place.
pub fn mixed(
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

/// The drawn chapters.
type Drawn = Vec<(SceneTimeline, Scene)>;

/// The drawing of each of `chapters` (its index, its cues and their times), or the problems that stopped it. `drew` gets the
/// place of each one in `chapters`, and whether it has its picture.
pub(super) async fn drawn<'a>(
    steps: &Steps,
    chapters: impl IntoIterator<Item = (usize, &'a [Cue], Vec<CueTime>)>,
    drew: impl Fn(usize, bool),
) -> Result<Result<Drawn, Vec<Diagnostic>>, Failed> {
    let drawing = |(chapter, cues, times): (usize, &[Cue], _)| {
        Ok((chapter as u32, ChapterDrawing::new(cues, times, DrawKeeps::Scene)?))
    };
    let drawings = chapters.into_iter().map(drawing).collect::<Result<_, Diagnostic>>()?;
    let (mut drawn, mut problems, mut failed) = (Vec::new(), Vec::new(), false);
    for (at, (value, bytes)) in steps.draw(drawings).await?.into_iter().enumerate() {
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

/// The least memory of an export with more than 1440 lines, in GB. With less, only one or two chapters are made at a time.
const GIGABYTES_OF_4K: u64 = 8;
/// A computer that is sold with 8 GB gives a program a little less, for example 7.7 GB. It passes.
const LEAST_OF_4K: u64 = 7 << 30;

/// An error for a 4K export when the process can use only `memory` bytes. A person can start it on a small server, and it then
/// takes hours.
fn enough_memory(command: &Command, memory: u64) -> Result<(), Diagnostic> {
    let large = command.resolution.is_some_and(|height| height > 1440);
    if command.ignore_memory || !large || memory >= LEAST_OF_4K {
        return Ok(());
    }
    let has = (memory as f64 / f64::from(1 << 30) * 10.0).floor() / 10.0;
    let error = format!(
        "a 4K export needs {GIGABYTES_OF_4K} GB of memory, and aula can use {has} GB here. It would be very slow, or fail
  The limit is limits.maxMemoryGigabytes (4 when no file sets it), or the memory of the computer or container when that is less."
    );
    let fix = format!(
        "on your computer, set \"limits\": {{ \"maxMemoryGigabytes\": {GIGABYTES_OF_4K} }} in ~/.config/aula/config.jsonc
     in aula-cloud, set limits.maxMemoryGigabytes in aula-cloud.jsonc
     or use --resolution 1440
     or pass --ignore-memory to export anyway"
    );
    Err(Diagnostic::error(error).code("not-enough-memory").hint(fix))
}

impl Checking {
    /// The command of the ffmpeg of the run, with no argument.
    async fn ffmpeg(&self) -> Result<process::Command, Failed> {
        let command = self.first.ask(|scope| State::of(scope).host.ffmpeg());
        Ok(command.await.map_err(|error| cannot_run(&error))?)
    }

    pub(super) fn work_folder(&self) -> Result<WorkFolder<'_>, Failed> {
        Ok(WorkFolder::new(&*self.files, &self.temp)?)
    }

    /// Checks the video `id`, with each open move an error: the end of the check, and the script of each chapter.
    async fn before(
        &self,
        id: &str,
        loaded: LoadedVideo,
    ) -> Result<(CheckEnd, Vec<Vec<Cue>>), Failed> {
        let parts = self.thumbnail_of(id).await?.0.err().unwrap_or_default();
        let plan = run_targets(loaded.last_chapter(), &[])?;
        let video =
            VideoToCheck { parts, open_moves_are_errors: true, ..self.video(id, loaded, plan) };
        let warnings_are_errors = video.warnings_are_errors;
        let steps = Steps::new(&self.pool, id, Layer::Check, Place::default(), None);
        let made = made_of(&steps, &self.narrator, video).await;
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
    pub(super) async fn say(&self, lines: &[String]) -> Result<(), Failed> {
        let (printed, text) = (self.take_printed(), text_of(lines));
        let said = self.first.ask(move |scope| say(State::of(scope), printed, &text, false));
        Ok(said.await?)
    }

    /// The voice of an export of `video`: `asked` (`--narrator`), or else `narrator`, that of the video.
    async fn narrator(
        &self,
        video: &str,
        asked: Option<&str>,
        narrator: &str,
        server: Option<&Arc<SpeechServer>>,
    ) -> Result<ServerVoice, Failed> {
        let language = self.project.declared.json.language;
        let ids = [asked.unwrap_or(narrator).to_owned()];
        if server.is_none() {
            let live = catalog::default_voice(language);
            let more = format!(", or add --narrator {live} to use the voice of aula");
            if let Some(problem) = catalog::not_live(&ids, &more) {
                return Err(problem.into());
            }
        }
        let [id] = &ids;
        let voices = self.voices(&ids, server).await?;
        if let Some(voice) = voices.iter().find(|one| one.voice.id == *id) {
            return Ok(voice.clone());
        }
        if server.is_some()
            && let Some(problem) = catalog::not_on_server(video, &ids, &voices)
        {
            return Err(problem.into());
        }
        let voices: Vec<_> = voices.iter().map(|one| &*one.voice.id).collect();
        let message = format!(
            "aula export cannot speak {id} in a video with the language {}",
            language.tag()
        );
        let wrong = Diagnostic::error(message).code("wrong-argument");
        let hint = format!("give --narrator one of these voices: {}", voices.join(", "));
        Err(wrong.hint(hint).into())
    }

    /// The speech of the cues of each chapter of `cues` by `voice`.
    async fn narrated(
        &self,
        cues: &[Vec<Cue>],
        voice: &ServerVoice,
        server: Option<&Arc<SpeechServer>>,
    ) -> Result<Vec<Arc<Vec<CueSpeech>>>, Failed> {
        let cache = self.speech_cache().await;
        let said = Said { cues, voices: std::slice::from_ref(&voice.voice.id) };
        self.speak([said], std::slice::from_ref(voice), server, &cache).await?;
        let language = self.project.declared.json.language;
        let voice = StoredVoice { cache, voice: voice.clone(), language };
        let speech = cues.iter().map(|own| voice.speech(own).map(Arc::new));
        Ok(speech.collect::<Result<_, _>>()?)
    }

    /// The bytes of each of `files`, which come to the asset cache first.
    pub(super) async fn hosted(&self, files: Vec<HostedFile>) -> Result<Vec<Vec<u8>>, Failed> {
        let begun = self.first.ask(move |scope| {
            let state = State::of(scope);
            let one = |file| {
                let path = state.hosted.path(&file);
                hosted::begin(state, file).map(|got| (path, got))
            };
            let begun = files.into_iter().map(one).collect::<Result<Vec<_>, _>>()?;
            Ok::<_, Failure>((begun, Arc::clone(&state.hosted.files)))
        });
        let (begun, files) = begun.await?;
        let mut all = Vec::with_capacity(begun.len());
        for (path, got) in begun {
            got.await.map_err(|failed| failed.diagnostic())?;
            all.push(read(&*files, &path.to_string_lossy())?);
        }
        Ok(all)
    }

    /// The bed of the music of the video.
    pub(super) async fn bed(
        &self,
        SnapshotMusic { track, seed }: &SnapshotMusic,
    ) -> Result<Arc<Bed>, Failed> {
        let files = stems::pick(track, seed).map_err(no_music)?.files;
        let hosted = files.iter().map(|file| hosted_file(file, self.cloud.as_deref())).collect();
        let stems = self.hosted(hosted).await?.into_iter().zip(&files);
        let stems = stems.map(|(wav, file)| stems::samples(&wav, &file.name).map_err(no_music));
        let stems = stems.collect::<Result<_, _>>()?;
        Bed::of(track, stems, Mix::DEFAULT, &Ducks::DEFAULT).map(Arc::new).map_err(no_music)
    }

    /// `aula export`: checks the video as `aula check` does, with each open move an error, and stops on an error. Then it
    /// narrates the script, draws each chapter on the narration, mixes the sound, and writes one MP4 file (H.264 and AAC).
    pub(super) async fn export(&self, cwd: &str, command: &Command) -> Result<CheckEnd, Failed> {
        enough_memory(command, self.kept.queue.most_memory())?;
        let selected = self.select(command.name, command.video.as_deref(), true).await?;
        let id = selected.one()?;
        let loaded = self.load_one(&selected, None).await?;
        let out = mp4_file(cwd, command.positional.first().map_or("", String::as_str))?;
        let format = VideoFormat::new(command.resolution, command.fps);
        holds_clip(&self.kept, format)?;
        let language = self.project.declared.json.language;
        let asked = command.narrator.as_deref();
        let server = self.speech_server(command).await?;
        let voice = self.narrator(id, asked, &loaded.look.narrator, server.as_ref()).await?;
        let (names, look) = (loaded.names.clone(), loaded.look.clone());
        let background = loaded.background.clone();
        let (CheckEnd { mut lines, ok }, cues) = self.before(id, loaded).await?;
        if !ok {
            lines.push(stopped_line(id));
            return Ok(CheckEnd { lines, ok: false });
        }
        // The rest takes long: the person reads the warnings before it.
        self.say(&lines).await?;
        self.may_change().await?;
        let command_of = || self.ffmpeg().boxed_local();
        let ffmpeg = Ffmpeg { command: &command_of, stop: Arc::clone(&self.stop) };
        ffmpeg.starts().await?;

        let work = self.work_folder()?;
        let narrated = self.narrated(&cues, &voice, server.as_ref()).await?;
        let time = |CueSpeech { samples, words, sentences }: &CueSpeech| CueTime {
            samples: samples.len() as u32,
            words: words.clone(),
            sentences: sentences.clone(),
            spoken: None,
        };
        let timed = |own: &Arc<Vec<CueSpeech>>| own.iter().map(time).collect();
        let drew =
            |at: usize, ok| self.told(drawn_line(at + 1, names.len(), &names[at], ok), false);
        let steps = Steps::new(&self.pool, id, Layer::Draw, Place::default(), None);
        let drawings = cues.iter().zip(narrated.iter().map(timed)).enumerate();
        let drawings = drawings.map(|(at, (cues, times))| (at, &**cues, times));
        let drawn = drawn(&steps, drawings, drew).await;
        self.print(steps.printed());
        let chapters = match drawn? {
            Ok(chapters) => chapters,
            Err(problems) => {
                return Ok(CheckEnd { lines: report::error_lines(&problems), ok: false });
            }
        };
        let bed = match &look.music {
            Some(music) => Some(self.bed(music).await?),
            None => None,
        };
        let count = chapters.len();
        let mixes = chapters.iter().zip(&narrated).enumerate().map(
            async |(index, ((timeline, _), own))| {
                let (bed, speech) = (bed.clone(), Arc::clone(own));
                let chapter = timeline.chapter.clone();
                let place = Place { chapter: index, ..Place::default() };
                let node = VideoNode::Mix { bed, chapter, speech, index, count };
                match self.runner.run(place, node).await? {
                    Output::Sound(sound) => Ok(sound),
                    _ => Err(wrong_kind()),
                }
            },
        );
        let mixes = in_order(mixes).await?;
        let parts = chapters.iter().zip(&mixes);
        let parts: Vec<_> = parts
            .map(|((timeline, _), samples)| Part {
                samples,
                length: timeline.chapter.samples as u32,
            })
            .collect();
        let sound = join(&parts);

        let chapters = chapters.into_iter().map(|(timeline, scene)| (timeline, Arc::new(scene)));
        let (timelines, scenes): (Vec<_>, Vec<_>) = chapters.unzip();
        let timelines: Vec<_> =
            timelines.into_iter().map(|one| Timed::Drawn(one.chapter)).collect();
        let all = captioned(&timelines, format.fps.into(), FrontEnd::of(language));
        let clips = all.video.chapters.iter().flat_map(|chapter| &chapter.clips).map(|clip| {
            let picture = clip.image.as_ref().map(|image| self.project.file(image));
            Ok((self.project.file(&clip.path)?, picture.transpose()?))
        });
        let film = Film {
            names: &names,
            scenes: &scenes,
            times: &all,
            sound: &sound,
            clips: clips.collect::<Result<_, Failure>>()?,
            look: &look,
            background: &background,
            language,
        };
        let file = Mp4 { out: &out, format, captions: command.captions };
        let did: Arc<dyn Fn(Did) + Send + Sync> = Arc::new(|_| {});
        let written = file.write(film, &*self.files, &work, &ffmpeg, &self.runner, &did);
        let Made { seconds, srt } = written.await?;
        let music = look.music.as_ref().map(|music| music.track.as_str());
        let mut lines = vec![result_line(&out, seconds, asked, music)];
        lines.extend(srt);
        Ok(CheckEnd { lines, ok: true })
    }
}
