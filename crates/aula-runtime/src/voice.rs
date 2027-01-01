//! The voice of a run: the script of a text, and the speech and the times of its sentences, as nodes of the graph of the run.
//! `voice` of `aula-narration` speaks, with the files of the asset cache. A run first gets each model file that is not there (`hosted`).

use std::cell::Cell;
use std::sync::Arc;

use aula_cdn::HostedFile;
use aula_contract::NarrationLanguage;
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::cue::CueTime;
use aula_narration::models::{g2p_file, weight_file};
use aula_narration::script::{Script, ScriptCue, SpokenSentence, VideoText};
use aula_narration::speech::{MeasuredSentence, SentenceSpeech};
use aula_narration::voice::{LiveVoice, Models};
use cached_dag::in_order;
use serde::Deserialize;

use crate::ThisProcess;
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
    voice: Arc<LiveVoice>,
    pub runner: Runner,
    g2p: Arrival,
    weights: Arrival,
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
        let voice = LiveVoice::new(call.language, cache.clone(), models, Arc::clone(&files));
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
        let runner = Runner::new(&state.kept.queue, state.own.run, files, context);
        if let Some(isolates) = &mut state.isolates {
            isolates.runner = Some(runner.clone());
        }
        Ok(Self {
            voice,
            runner,
            g2p: hosted::begin(state, call.g2p())?,
            weights: hosted::begin(state, call.weights())?,
        })
    }

    /// The narration script of `text`. The title and the chapters are read at the same time. `place` is that of the video. A text
    /// that is too long is an error at once: a voice never gets it.
    pub async fn script(&self, place: Place, text: &Arc<VideoText>) -> Result<Script, Failed> {
        text.check_length(self.voice.language)?;
        self.g2p.clone().await.map_err(|failed| no_file(&failed))?;
        if text.has_silent_card() {
            let got = self.weights.clone().await;
            got.map_err(|failed| no_file(&failed).at(text.place().clone()))?;
        }
        let read = async |part| {
            let (text, place) = (Arc::clone(text), Place { chapter: part, ..place });
            run!(self.runner, place, ReadScript { text, part })
        };
        let parts = in_order((0..text.parts()).map(read)).await?;
        Ok(text.script(parts, self.voice.language))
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

    /// The measures of the speech of `sentence`. They are in the asset cache after the first call.
    pub async fn measures(
        &self,
        place: Place,
        sentence: &SpokenSentence,
    ) -> Result<MeasuredSentence, Failed> {
        self.ready().await?;
        run!(self.runner, place, Measure { sentence: sentence.clone() })
    }

    /// The predicted time of each of `cues`: `None` for one with nothing to say. The time of a sentence is in the asset cache
    /// after the first call. `file` is that of an error of the voice file. `done` gets the number of the cues that have their
    /// time. `place` is that of the video.
    pub async fn times(
        &self,
        place: Place,
        cues: &[&ScriptCue],
        file: &Location,
        done: impl Fn(usize),
    ) -> Result<Vec<Option<CueTime>>, Failed> {
        if cues.is_empty() {
            return Ok(Vec::new());
        }
        let got = self.weights.clone().await;
        got.map_err(|failed| no_file(&failed).at(file.clone()))?;
        let ends = Cell::new(0);
        let cue = async |(at, cue): (usize, &&ScriptCue)| {
            let place = Place { sentence: at, ..place };
            let sentences = cue.spoken_sentences()?.into_iter();
            let times = sentences.map(async |sentence| run!(self.runner, place, Time { sentence }));
            let time = cue.time(in_order(times).await?);
            ends.set(ends.get() + 1);
            done(ends.get());
            Ok(time)
        };
        in_order(cues.iter().enumerate().map(cue)).await
    }
}

/// What `voice.script` gives, with no isolate.
pub(crate) fn script_alone(
    process: &ThisProcess,
    call: &VoiceCall,
    text: &VideoText,
) -> Result<Script, Diagnostic> {
    get_alone(process, call.g2p())?;
    if text.has_silent_card() {
        get_alone(process, call.weights())?;
    }
    let (cache, files) = (process.env.cache.clone(), lock_files(&process.files()));
    let voice = LiveVoice::new(call.language, cache, Arc::<Models>::default(), files);
    let parts = (0..text.parts()).map(|part| voice.read(text, part)).collect::<Result<_, _>>()?;
    Ok(text.script(parts, call.language))
}
