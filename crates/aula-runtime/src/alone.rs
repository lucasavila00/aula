//! The functions of `host` that a caller can use with no isolate: `aula --host <function>`.

use std::error::Error;

use serde_json::Value;

use crate::host::Either;
use crate::{Files, highlight, voice};

/// The answer, as JSON, of the function `name` of `host` for the arguments `args`, a JSON array.
///
/// # Errors
///
/// No function has the name here, or the arguments are not those of the function.
pub fn host_call(files: &dyn Files, name: &str, args: Value) -> Result<String, Box<dyn Error>> {
    let answer = match name {
        "highlight" => {
            let (source,) = serde_json::from_value(args)?;
            serde_json::to_string(&highlight::highlight(&source))
        }
        "voice.script" => {
            let (call, text) = serde_json::from_value(args)?;
            serde_json::to_string(&Either::from(voice::script_alone(files, &call, &text)))
        }
        _ => return Err(format!("no function {name} without an isolate").into()),
    };
    Ok(answer?)
}
