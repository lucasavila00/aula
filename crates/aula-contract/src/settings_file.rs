//! The text of a settings file: `~/.config/aula/config.jsonc` of a computer, and those of the two servers of aula-cloud.

use jsonc_parser::{ParseOptions, parse_to_serde_value};
use serde::de::DeserializeOwned;
use serde_json::Value;

/// The settings in `text`: JSON with comments. A text with no value is `null`.
///
/// # Errors
///
/// The text is not JSON, or a setting is wrong: its name, why, and its line.
pub fn read<T: DeserializeOwned>(text: &str) -> Result<T, String> {
    let options = ParseOptions::default();
    parse_to_serde_value(text, &options).map_err(|error| {
        // The parser gives the line of a wrong value, but not the name of its setting.
        let value = parse_to_serde_value::<Value>(text, &options).ok();
        let wrong = value.and_then(|value| serde_path_to_error::deserialize::<_, T>(value).err());
        match wrong.map(|wrong| wrong.path().to_string()).filter(|name| name != ".") {
            Some(name) => format!("{name}: {error}"),
            None => error.to_string(),
        }
    })
}
