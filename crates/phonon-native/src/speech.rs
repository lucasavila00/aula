//! The speech of a sentence: one Phonon model for each language, with its voices.

use std::collections::HashMap;
use std::path::PathBuf;
use std::{fs, thread};

use aula_site::catalog::{self, NarrationLanguage, Provider, languages, voices};
use ptts::flow_lm::{FlowLMState, NormalRng, StepInput};
use ptts::loader::{load_speaker_proj, load_voice_emb_from_bytes, load_weights};
use ptts::plan::{self, EosPolicy, FadeIn};
use ptts::preprocess::Normalize;
use ptts::tok::Tok;
use ptts::transformer::StreamingTransformerState;
use ptts::tts_model::{MAX_TOKENS_PER_CHUNK, TTSConfig, TTSModel, TTSState};
use ptts::wav::write_pcm_as_wav;
use xn::quantized::Q80F32;
use xn::{CPU, CpuDevice};

use crate::Failure;
use crate::files::Folder;

/// The fixed inputs of the runtime: those of `packages/aula-voice/src/phonon.ts`, which says why.
const REWRITES: &str = "codes,emails,urls,abbreviations,elongations";
const TEMPERATURE: f32 = 0.3;
const SEED: u64 = 4_242_424_242_424_242;

/// The Phonon voices of aula, loaded.
pub struct Speech {
    models: HashMap<&'static str, Model>,
}

/// The model of a language.
struct Model {
    model: TTSModel<Q80F32>,
    config: TTSConfig,
    normalize: Normalize,
    voices: HashMap<&'static str, Voice>,
}

/// The state of the model after it read the voice: each sentence starts from a copy of it.
struct Voice {
    state: StreamingTransformerState<f32, CpuDevice>,
    /// The positions that the voice fills.
    len: usize,
}

/// The files of a model, and the file of each of its voices.
struct Files {
    language: NarrationLanguage,
    model: [PathBuf; 3],
    voices: Vec<(&'static str, PathBuf)>,
}

/// Why a sentence has no speech.
pub enum Refused {
    /// The caller can correct the request.
    Request(String),
    Server(String),
}

impl From<ptts::Error> for Refused {
    fn from(error: ptts::Error) -> Self {
        match error {
            ptts::Error::InvalidArgument(message) => Self::Request(message),
            error => Self::Server(error.to_string()),
        }
    }
}

impl From<xn::Error> for Refused {
    fn from(error: xn::Error) -> Self {
        Self::Server(error.to_string())
    }
}

impl Speech {
    /// Loads all the Phonon voices of aula from `folder`.
    pub async fn load(folder: &Folder) -> Result<Self, Failure> {
        let mut files = Vec::new();
        for language in languages() {
            files.push(Files::of(language.language, folder).await?);
        }
        // Each model on its own thread.
        let models = thread::scope(|scope| {
            let loads = files.iter().map(|files| scope.spawn(|| Model::load(files)));
            let loads: Vec<_> = loads.collect();
            let tags = files.iter().map(|files| files.language.tag());
            tags.zip(loads)
                .map(|(tag, load)| match load.join() {
                    Ok(model) => {
                        Ok((tag, model.map_err(|error| format!("the {tag} model: {error}"))?))
                    }
                    Err(_) => Err(format!("the {tag} model did not load")),
                })
                .collect::<Result<_, String>>()
        })?;
        Ok(Self { models })
    }

    /// The WAV file of `text` with the voice `voice`: 16-bit PCM, mono, 24 kHz.
    pub fn say(&self, voice: &str, language: &str, text: &str) -> Result<Vec<u8>, Refused> {
        let Some(model) = self.models.get(language) else {
            let tags: Vec<_> = languages().iter().map(|language| language.tag).collect();
            let tags = tags.join(", ");
            return Err(Refused::Request(format!(
                "no language \"{language}\": give one of {tags}"
            )));
        };
        let Some(voice) = model.voices.get(voice) else {
            let why = match catalog::voice(voice) {
                Some(known) if known.provider == Provider::Phonon => {
                    format!("the voice {voice} does not speak {language}")
                }
                _ => format!("no Phonon voice \"{voice}\""),
            };
            return Err(Refused::Request(why));
        };
        let samples = model.say(voice, text)?;
        let mut wav = Vec::new();
        write_pcm_as_wav(&mut wav, &samples, model.model.sample_rate() as u32, 1)
            .map_err(ptts::Error::from)?;
        Ok(wav)
    }
}

impl Files {
    async fn of(language: NarrationLanguage, folder: &Folder) -> Result<Self, Failure> {
        let mut model = None;
        let mut paths = Vec::new();
        let phonon = voices().iter().filter(|voice| voice.provider == Provider::Phonon);
        for voice in phonon.filter(|voice| voice.speaks(language)) {
            let files = voice.all_files();
            let [weights, tokenizer, config, own] = files.as_slice() else {
                return Err(format!("{} does not have four files", voice.id).into());
            };
            if model.is_none() {
                model = Some([
                    folder.file(weights).await?,
                    folder.file(tokenizer).await?,
                    folder.file(config).await?,
                ]);
            }
            paths.push((voice.id, folder.file(own).await?));
        }
        let model = model.ok_or_else(|| format!("no Phonon voice speaks {}", language.tag()))?;
        Ok(Self { language, model, voices: paths })
    }
}

impl Model {
    fn load(files: &Files) -> Result<Self, Failure> {
        let [weights, tokenizer, config] = &files.model;
        let config: TTSConfig = serde_json::from_slice(&fs::read(config)?)?;
        let weights = load_weights::<Q80F32>(weights, &CPU)?;
        let projection = load_speaker_proj(&weights, &config)?;
        let tokenizer = Box::new(Tok::open(tokenizer)?);
        let model = TTSModel::load(&weights, tokenizer, &config, &HashMap::new())?;
        // The runtime names a language with no region: `pt` for `pt-BR`.
        let tag = files.language.tag();
        let language: Normalize = tag.split('-').next().unwrap_or(tag).parse()?;
        let normalize = language.with_rules(REWRITES.parse()?);

        // The model reads each voice, on a thread of its own: that is most of the time of the start.
        let read = |file: &PathBuf| -> Result<Voice, Failure> {
            let extension = config.embeddings_ext.as_deref();
            let voice =
                load_voice_emb_from_bytes(&fs::read(file)?, extension, projection.as_ref(), &CPU)?;
            let len = model.voice_prompt_len(voice.dim(1usize)?);
            let mut state = model.init_flow_lm_state(1, len)?;
            model.prompt_audio(&mut state, &voice)?;
            Ok(Voice { state: state.flow_lm_state.transformer_state, len })
        };
        let voices = thread::scope(|scope| {
            let reads = files.voices.iter().map(|(id, file)| (*id, scope.spawn(|| read(file))));
            let reads: Vec<_> = reads.collect();
            let voices = reads.into_iter().map(|(id, read)| match read.join() {
                Ok(voice) => Ok((id, voice?)),
                Err(_) => Err(format!("the voice {id} did not load").into()),
            });
            voices.collect::<Result<_, Failure>>()
        })?;
        Ok(Self { model, config, normalize, voices })
    }

    /// The loop of the WebAssembly build of the runtime (`ptts-wasm`), on the thread of the caller.
    /// `ptts::synth` starts two threads for each sentence, and the time of each changes the frames that
    /// it decodes together.
    fn say(&self, voice: &Voice, text: &str) -> Result<Vec<f32>, Refused> {
        let Self { model, config, normalize, .. } = self;
        let mut noise = NormalRng::new(TEMPERATURE, SEED)?;
        let tokenizer = model.flow_lm.conditioner.tokenizer.as_deref();
        let tokenizer = tokenizer.ok_or_else(|| Refused::Server("no tokenizer".to_owned()))?;
        let rate = config.mimi.frame_rate;
        let chunks = plan::chunks(tokenizer, text, *normalize, MAX_TOKENS_PER_CHUNK, rate)?;
        let chunks = plan::fit_or_error(chunks, plan::MAX_FIT_TOKENS, tokenizer, rate)?;

        let longest = chunks.iter().map(|chunk| chunk.tokens.len() + chunk.frame_budget).max();
        let start = voice.state.with_seq_budget(voice.len + longest.unwrap_or(0))?;
        let mut samples = Vec::new();
        for chunk in chunks {
            // The chunks share the memory of `start`: each writes only after the voice.
            let transformer_state = start.clone();
            let mut state =
                TTSState { flow_lm_state: FlowLMState { transformer_state, conditions: None } };
            model.prompt_text(&mut state, &chunk.tokens)?;
            let mut decoder = model.init_mimi_state(1)?;
            let mut fade = FadeIn::new(model.sample_rate());
            let mut end = EosPolicy::new(chunk.frames_after_eos);
            let mut last = None;
            for _ in 0..chunk.frame_budget {
                let input = last.as_ref().map_or(StepInput::Bos { batch: 1 }, StepInput::Latent);
                let (latent, eos) = model.generate_step_parts(&mut state, input, &mut noise)?;
                let mut frame =
                    model.decode_latent(&latent, &mut decoder)?.flatten_all()?.to_vec()?;
                fade.apply(&mut frame);
                samples.extend(frame);
                last = Some(latent);
                if end.should_stop(model.eos_from_logit(&eos.to_vec()?)) {
                    break;
                }
            }
        }
        Ok(samples)
    }
}
