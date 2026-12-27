//! The functions of `host` that a caller can use with no isolate: `aula --host <function>`.

use std::error::Error;

use aula_narration::script::{Cue, narration};
use aula_script::narration::Spoken;
use serde_json::Value;

use crate::host::Either;
use crate::{Host, highlight, hosted, voice};

/// The answer, as JSON, of the function `name` of `host` for the arguments `args`, a JSON array.
///
/// # Errors
///
/// No function has the name here, or the arguments are not those of the function.
pub fn host_call(mut host: impl Host, name: &str, args: Value) -> Result<String, Box<dyn Error>> {
    let answer = match name {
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
        "voice.script" => {
            let (call, text) = serde_json::from_value(args)?;
            serde_json::to_string(&Either::from(voice::script_alone(&mut host, &call, &text)))
        }
        _ => return Err(format!("no function {name} without an isolate").into()),
    };
    Ok(answer?)
}
