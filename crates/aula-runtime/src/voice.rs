//! The voice of a run: the script of a text, and the speech and the times of its sentences, as nodes of the graph of the run.
//! `voice` of `aula-narration` speaks, with the files of the asset cache. A run first gets each model file that is not there (`hosted`).

use std::cell::Cell;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use aula_cdn::HostedFile;
use aula_contract::{NarrationLanguage, SpokenSentence};
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::cue::{CueTime, MEASURES, MeasuredCue, measured, time};
use aula_narration::lexicon::FrontEnd;
use aula_narration::script::{Cue, Lexicon, Script, VideoText};
use aula_narration::speech::{SentenceSpeech, SpokenSpeech};
use aula_narration::stored::SpeechKey;
use aula_narration::text::Reader;
use aula_narration::voice::{Voice, g2p_file, new_g2p, weight_file};
use cached_dag::results::MEASURED_FOLDER;
use cached_dag::{Claim, LockFiles, claim, in_order, kept_file};
use serde::Deserialize;
use tokio::sync::Semaphore;

use crate::Host;
use crate::chapters::Failed;
use crate::checking::tell;
use crate::files::lock_files;
use crate::host::Failure;
use crate::hosted::{self, Arrival, get_alone};
use crate::mp4::{Ffmpeg, Progress};
use crate::nodes::{Context, OfProject, Place, Runner, run};
use crate::outside::First;
use crate::project::Project;
use crate::run::State;

/// A language, which has one G2P and one live voice.
#[derive(Deserialize)]
pub(crate) struct VoiceCall {
    pub language: NarrationLanguage,
    /// The origin of the aula-cloud install that has the model files.
    pub cloud: Option<String>,
}

impl VoiceCall {
    /// The model file of the G2P.
    fn g2p(&self) -> HostedFile {
        g2p_file(self.language, self.cloud.as_deref())
    }

    /// The weight file of the voice.
    fn weights(&self) -> HostedFile {
        weight_file(self.language, self.cloud.as_deref())
    }
}

/// The error of a model file that could not be had.
fn no_file(failed: &hosted::Failed) -> Diagnostic {
    failed.diagnostic().code("voice-download")
}

/// The voice of a run, for the future of its command.
#[derive(Clone)]
pub struct Narrator {
    voice: Arc<Voice>,
    /// The asset cache.
    cache: PathBuf,
    /// Those of the asset cache.
    files: Arc<dyn LockFiles>,
    pub runner: Runner,
    g2p: Arrival,
    weights: Arrival,
    /// The cues that are measured at the same time. A cue has its lock while its sentences wait for a place, so only as many
    /// cues as places start.
    turns: Arc<Semaphore>,
}

impl Narrator {
    /// The voice of `project`, or of a phrase with no project. It starts to get the model files that are not there.
    pub fn new(
        state: &mut State,
        project: Option<Arc<Project>>,
        call: &VoiceCall,
    ) -> Result<Self, Failure> {
        let (cache, files) = (state.hosted.folder.clone(), lock_files(&state.hosted.files));
        let models = Arc::clone(&state.kept.models);
        let voice = Voice::new(call.language, cache.clone(), models, Arc::clone(&files));
        let voice = Arc::new(voice);
        let closed = || "only the first isolate of a run has a voice".to_owned();
        let isolate = Arc::clone(&state.isolates.as_ref().ok_or_else(closed)?.start);
        let first = First::of(state);
        let context = Context {
            files: Arc::clone(&state.files),
            cache: cache.clone(),
            build_id: isolate.build_id.clone(),
            ffmpeg: Ffmpeg::new(state.host.ffmpeg(), Arc::clone(&state.programs.0)),
            progress: Progress::new(Arc::new(move |line, working| tell(&first, line, working))),
            voice: Some(Arc::clone(&voice)),
            of_project: project.map(|project| OfProject { project, isolate }),
        };
        let runner = Runner::new(&state.kept.queue, state.own.run, Arc::clone(&files), context);
        if let Some(isolates) = &mut state.isolates {
            isolates.runner = Some(runner.clone());
        }
        Ok(Self {
            voice,
            cache,
            files,
            runner,
            g2p: hosted::begin(state, call.g2p())?,
            weights: hosted::begin(state, call.weights())?,
            turns: Arc::new(Semaphore::new(state.kept.queue.places())),
        })
    }

    /// The speech of `sentence`, to measure it.
    async fn measured(
        &self,
        place: Place,
        sentence: SpokenSentence,
    ) -> Result<SpokenSpeech, Failed> {
        run!(self.runner, place, Measure { sentence })
    }

    /// The narration script of `text`. The title and the chapters are read at the same time. `place` is that of the video. A text
    /// that is too long is an error at once: a voice never gets it.
    pub async fn script(&self, place: Place, text: &Arc<VideoText>) -> Result<Script, Failed> {
        text.check_length(self.voice.language)?;
        self.g2p.clone().await.map_err(|failed| no_file(&failed))?;
        let lexicon = Arc::new(Lexicon::default());
        let read = async |part| {
            let (text, lexicon) = (Arc::clone(text), Arc::clone(&lexicon));
            let place = Place { chapter: part, ..place };
            run!(self.runner, place, ReadScript { text, part, lexicon })
        };
        let parts = in_order((0..text.parts()).map(read)).await?;
        Ok(text.script(parts, FrontEnd::of(self.voice.language)))
    }

    /// Waits for the model files of the speech.
    async fn ready(&self) -> Result<(), Diagnostic> {
        self.g2p.clone().await.map_err(|failed| no_file(&failed))?;
        self.weights.clone().await.map_err(|failed| no_file(&failed))
    }

    /// The speech of `sentence`. It is in the asset cache after the first call.
    pub async fn sentence(
        &self,
        place: Place,
        sentence: &SpokenSentence,
    ) -> Result<SentenceSpeech, Failed> {
        self.ready().await?;
        run!(self.runner, place, Speak { sentence: sentence.clone() })
    }

    /// The file of the measured cue of `sentences` with `pause` seconds between them.
    fn measured_file(&self, sentences: &[SpokenSentence], pause: f64) -> PathBuf {
        let sentences: Vec<_> =
            sentences.iter().map(|one| SpeechKey::live(self.voice.language, one)).collect();
        kept_file(&self.cache.join(MEASURED_FOLDER), &(sentences, pause, MEASURES))
    }

    /// The measured cue in the file `path`, or `None` when it is not there.
    fn kept(&self, path: &Path) -> Result<Option<MeasuredCue>, Diagnostic> {
        let failed =
            |why: &str| Diagnostic::error(format!("read {} failed: {why}", path.display()));
        match self.files.read(path) {
            Ok(bytes) => {
                MeasuredCue::from_bytes(&bytes).map(Some).map_err(|error| failed(&error.message))
            }
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(failed(&error.to_string())),
        }
    }

    /// Each of `cues` measured in its speech. It is in the asset cache after the first call. `new` gets the number of the
    /// sentences that are not in the cache, and `done` that of the sentences that ended after its last call. `place` is that of the chapter.
    pub async fn measure(
        &self,
        place: Place,
        cues: &[Cue],
        new: impl Fn(usize),
        done: impl Fn(usize),
    ) -> Result<Vec<MeasuredCue>, Failed> {
        self.ready().await?;
        let kept = |cue: &Cue| {
            let sentences = cue.spoken_sentences()?;
            let file = self.measured_file(&sentences, cue.sentence_pause);
            let kept = self.kept(&file)?;
            Ok((cue.sentence_pause, sentences, file, kept))
        };
        let all = cues.iter().map(kept).collect::<Result<Vec<_>, Diagnostic>>()?;
        let missing = all.iter().filter(|(.., kept)| kept.is_none());
        new(missing.map(|(_, sentences, ..)| sentences.len()).sum());
        let cue =
            async |(at, (pause, sentences, file, kept)): (usize, (f64, Vec<_>, PathBuf, _))| {
                let place = Place { sentence: at, ..place };
                if let Some(kept) = kept {
                    return Ok(kept);
                }
                let turn = || async {
                    self.turns.acquire().await.map_err(|error| Failed::Isolate(error.to_string()))
                };
                let (making, _turn) = match claim(&self.files, &file, turn).await? {
                    Claim::Here(bytes) => {
                        done(sentences.len());
                        return Ok(MeasuredCue::from_bytes(&bytes)?);
                    }
                    Claim::Own(making, turn) => (making, turn),
                };
                let speech = in_order(sentences.iter().map(async |sentence: &SpokenSentence| {
                    let speech = self.measured(place, sentence.clone()).await?;
                    done(1);
                    Ok::<_, Failed>(speech)
                }));
                let bytes = measured(speech.await?, pause).to_bytes();
                making.keep(&bytes)?;
                Ok(MeasuredCue::from_bytes(&bytes)?)
            };
        in_order(all.into_iter().enumerate().map(cue)).await
    }

    /// The predicted time of each of `cues`: `None` for one with nothing to say. The time of a sentence is in the asset cache
    /// after the first call. `file` is that of an error of the voice file. `done` gets the number of the cues that have their
    /// time. `place` is that of the video.
    pub async fn times(
        &self,
        place: Place,
        cues: &[&Cue],
        file: &Location,
        done: impl Fn(usize),
    ) -> Result<Vec<Option<CueTime>>, Failed> {
        if cues.is_empty() {
            return Ok(Vec::new());
        }
        let got = self.weights.clone().await;
        got.map_err(|failed| no_file(&failed).at(file.clone()))?;
        let ends = Cell::new(0);
        let cue = async |(at, cue): (usize, &&Cue)| {
            let place = Place { sentence: at, ..place };
            let sentences = cue.spoken_sentences()?.into_iter();
            let times = sentences.map(async |sentence| run!(self.runner, place, Time { sentence }));
            let time = time(in_order(times).await?, cue.sentence_pause);
            ends.set(ends.get() + 1);
            done(ends.get());
            Ok(time)
        };
        in_order(cues.iter().enumerate().map(cue)).await
    }
}

/// What `voice.script` gives, with no isolate.
pub(crate) fn script_alone(
    host: &mut dyn Host,
    call: &VoiceCall,
    text: &VideoText,
) -> Result<Script, Diagnostic> {
    let front_end = FrontEnd::of(call.language);
    let file = get_alone(host, call.g2p())?;
    let mut g2p = new_g2p(&*lock_files(&host.own_files()), call.language, &file)?;
    let mut reader = Reader { front_end, g2p: &mut g2p };
    let lexicon = Lexicon::default();
    let parts = (0..text.parts()).map(|part| text.read(part, &lexicon, &mut reader)).collect();
    Ok(text.script(parts, front_end))
}
