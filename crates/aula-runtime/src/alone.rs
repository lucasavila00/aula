//! The functions of `host` that a caller can use with no isolate: `aula --host <function>`.

use std::error::Error;
use std::path::Path;

use aula_cdn::Pin;
use aula_media::probe_clip;
use aula_narration::cue;
use aula_narration::script::{Cue, narration};
use aula_narration::speech::{SentenceSpeech, SentenceTime};
use aula_narration::stored::SpeechKey;
use aula_timing::narration::Spoken;
use aula_voices::text_models::text_model;
use aula_voices::voice_files;
use cached_dag::kept_file;
use serde::Serialize;
use serde_json::{Value, json};

use crate::host::Either;
use crate::{Host, clips, highlight, hosted, voice};

/// What `speech.join` gives.
#[derive(Serialize)]
struct Joined {
    samples: Vec<f32>,
    /// The sample where each word starts.
    words: Vec<u32>,
    /// The sample where each sentence starts.
    sentences: Vec<u32>,
}

/// The answer, as JSON, of the function `name` of `host` for the arguments `args`, a JSON array.
///
/// # Errors
///
/// No function has the name here, or the arguments are not those of the function.
pub fn host_call(mut host: impl Host, name: &str, args: Value) -> Result<String, Box<dyn Error>> {
    let answer = match name {
        "clip" => {
            let (file, with_image): (String, bool) = serde_json::from_value(args)?;
            let probed = probe_clip(host.files().open(Path::new(&file))?)?;
            serde_json::to_string(&clips::clip(&file, probed, with_image))
        }
        "clipImage" => {
            let (file,): (String,) = serde_json::from_value(args)?;
            let probed = probe_clip(host.files().open(Path::new(&file))?)?;
            serde_json::to_string(&clips::clip_image(&file, probed))
        }
        "highlight" => {
            let (source,) = serde_json::from_value(args)?;
            serde_json::to_string(&highlight::highlight(&source))
        }
        "hosted" => {
            let (call,) = serde_json::from_value(args)?;
            serde_json::to_string(&Either::from(hosted::hosted_alone(&mut host, &call)))
        }
        "narrations" => {
            let (chapters, sample_rate): (Vec<(Vec<Cue>, Vec<Spoken>)>, f64) =
                serde_json::from_value(args)?;
            let one = |(cues, spoken): &(Vec<_>, Vec<_>)| narration(cues, spoken, sample_rate);
            let made: Result<Vec<_>, _> = chapters.iter().map(one).collect();
            serde_json::to_string(&Either::from(made))
        }
        "speech.join" => {
            let (speeches, pause): (Vec<SentenceSpeech>, f64) = serde_json::from_value(args)?;
            let time = |one: &SentenceSpeech| {
                let (samples, words) = (one.samples.len() as u32, one.words.clone());
                SentenceTime::Spoken { samples, words, spoken: None }
            };
            let time = cue::time(speeches.iter().map(time).collect(), pause);
            let (words, sentences) =
                time.map(|time| (time.words, time.sentences)).unwrap_or_default();
            serde_json::to_string(&Joined {
                samples: cue::joined(speeches, pause),
                words,
                sentences,
            })
        }
        "speech.name" => {
            let (language, sentence) = serde_json::from_value(args)?;
            let key = SpeechKey::live(language, &sentence);
            serde_json::to_string(&kept_file(Path::new(""), &key))
        }
        "voice.files" => {
            let (language,) = serde_json::from_value(args)?;
            let facts = |file: &Pin| {
                let Pin { key, bytes, sha256 } = file;
                json!({ "key": key, "bytes": bytes, "sha256": sha256 })
            };
            let files = [voice_files(language), text_model(language)];
            serde_json::to_string(&files.map(|files| files.iter().map(facts).collect::<Vec<_>>()))
        }
        "voice.script" => {
            let (call, text) = serde_json::from_value(args)?;
            serde_json::to_string(&Either::from(voice::script_alone(&mut host, &call, &text)))
        }
        _ => return Err(format!("no function {name} without an isolate").into()),
    };
    Ok(answer?)
}
