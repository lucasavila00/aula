//! The functions of `host` that a caller can use with no isolate: `aula --host <function>`.

use std::error::Error;
use std::path::Path;

use aula_media::probe_clip;
use aula_narration::cue;
use aula_narration::script::{Cue, narration};
use aula_narration::stored::SpeechKey;
use aula_script::narration::Spoken;
use aula_site::catalog::voice_files;
use aula_site::text_models::text_model;
use cached_dag::kept_file;
use serde_json::Value;

use crate::host::Either;
use crate::{Host, clips, highlight, hosted, voice};

/// The answer, as JSON, of the function `name` of `host` for the arguments `args`, a JSON array. `version` is that of aula.
///
/// # Errors
///
/// No function has the name here, or the arguments are not those of the function.
pub fn host_call(
    mut host: impl Host,
    version: &str,
    name: &str,
    args: Value,
) -> Result<String, Box<dyn Error>> {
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
            serde_json::to_string(&Either::from(hosted::hosted_alone(&mut host, version, &call)))
        }
        "narrations" => {
            let (chapters, sample_rate): (Vec<(Vec<Cue>, Vec<Spoken>)>, f64) =
                serde_json::from_value(args)?;
            let one = |(cues, spoken): &(Vec<_>, Vec<_>)| narration(cues, spoken, sample_rate);
            let made: Result<Vec<_>, _> = chapters.iter().map(one).collect();
            serde_json::to_string(&Either::from(made))
        }
        "speech.join" => {
            let (sentences, pause) = serde_json::from_value(args)?;
            serde_json::to_string(&cue::joined(sentences, pause))
        }
        "speech.name" => {
            let (language, sentence) = serde_json::from_value(args)?;
            let key = SpeechKey::live(language, &sentence);
            serde_json::to_string(&kept_file(Path::new(""), &key))
        }
        "voice.files" => {
            let (language,) = serde_json::from_value(args)?;
            serde_json::to_string(&(voice_files(language), text_model(language)))
        }
        "voice.script" => {
            let (call, text) = serde_json::from_value(args)?;
            serde_json::to_string(&Either::from(voice::script_alone(
                &mut host, version, &call, &text,
            )))
        }
        _ => return Err(format!("no function {name} without an isolate").into()),
    };
    Ok(answer?)
}
