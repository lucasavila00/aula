//! The text of a settings file: `~/.config/aula/config.jsonc` of a computer, and those of the two servers of aula-cloud.

use std::fmt::Display;

use jsonc_parser::{ParseOptions, parse_to_serde_value, parse_to_value};
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::aula_json::{NULL, field, nulls};

/// The settings in `text`: JSON with comments. A text with no value has no settings, as `{}`.
///
/// # Errors
///
/// The text is not JSON, or a setting is wrong: its name, why, and the line when the type of its value is wrong. A `null` is not a
/// value, as in `aula.json`.
pub fn read<T: DeserializeOwned>(text: &str) -> Result<T, String> {
    let options = ParseOptions::default();
    let has_value = parse_to_value(text, &options).map_or(true, |value| value.is_some());
    let text = if has_value { text } else { "{}" };
    let of_setting = |name: &str, why: &dyn Display| match name {
        "" | "." => why.to_string(),
        name => format!("{name}: {why}"),
    };
    // None: the text is not JSON, and the parser below says why.
    let value = parse_to_serde_value::<Value>(text, &options).ok();
    let nulls = value.clone().map(nulls).unwrap_or_default();
    if !nulls.is_empty() {
        let all: Vec<_> = nulls.iter().map(|path| of_setting(&field(path), &NULL)).collect();
        return Err(all.join("; "));
    }
    parse_to_serde_value(text, &options).map_err(|error| {
        // The parser gives the line of a wrong value, but not the name of its setting.
        let wrong = value.and_then(|value| serde_path_to_error::deserialize::<_, T>(value).err());
        of_setting(&wrong.map(|wrong| wrong.path().to_string()).unwrap_or_default(), &error)
    })
}
