//! The `aula.json` of a repository. The CLI and the host of a build read it with [`read`].

use std::collections::BTreeMap;

use aula_diagnostic::{Diagnostic, Location};
use serde::de::{Error as _, IgnoredAny};
use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

use crate::NarrationLanguage;

/// The fields of an `aula.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", expecting = "an object")]
pub struct AulaJson {
    /// The path of the entry module, as written.
    pub entry: String,
    /// The path of the theme module, as written.
    pub theme: String,
    /// The language of the narration.
    pub language: NarrationLanguage,
    /// Whether each warning is an error: false when the file does not say it.
    #[serde(default, deserialize_with = "or_false")]
    pub warnings_are_errors: bool,
    /// The URL of the aula-cloud install that the hosted files come from, with no `/` at its end.
    #[serde(default, deserialize_with = "cloud")]
    pub cloud: Option<String>,
    /// The fields that aula does not know.
    #[serde(flatten, skip_serializing)]
    #[ts(skip)]
    unknown: BTreeMap<String, IgnoredAny>,
}

impl AulaJson {
    /// The same fields, or the error of a field that aula does not know. The CLI refuses it. A host does not: the
    /// repository can have the `aula.json` of another version of aula.
    ///
    /// # Errors
    ///
    /// The `bad-aula-json` diagnostic of the first unknown field of the file `shown`.
    pub fn known(self, shown: &str) -> Result<Self, Diagnostic> {
        match self.unknown.keys().next() {
            Some(field) => Err(bad(shown, 1, 0, &format!("unknown field `{field}`"))),
            None => Ok(self),
        }
    }
}

/// The fields of the `aula.json` `shown` from its `text`, which is `None` when the file cannot be read.
///
/// # Errors
///
/// The `bad-aula-json` diagnostic of the first problem: its place in the file, the field and the fix.
pub fn read(shown: &str, text: Option<&str>) -> Result<AulaJson, Diagnostic> {
    let text = text.ok_or_else(|| bad(shown, 1, 0, "the file cannot be read"))?;
    let mut json = serde_json::Deserializer::from_str(text);
    let fields = serde_path_to_error::deserialize(&mut json).map_err(|error| {
        let field = error.path().to_string();
        let message = match (&*field, reason(error.inner())) {
            (".", reason) => reason,
            (field, reason) => format!("{field}: {reason}"),
        };
        at(shown, error.inner(), &message)
    })?;
    json.end().map_err(|error| at(shown, &error, &reason(&error)))?;
    Ok(fields)
}

/// The text of `error`, with no place: the diagnostic has it.
fn reason(error: &serde_json::Error) -> String {
    let text = error.to_string();
    let place = format!(" at line {} column {}", error.line(), error.column());
    text.strip_suffix(&place).unwrap_or(&text).to_owned()
}

/// The diagnostic of `message` at the place of `error`.
fn at(shown: &str, error: &serde_json::Error, message: &str) -> Diagnostic {
    let place = |number| u32::try_from(number).unwrap_or(u32::MAX);
    bad(shown, place(error.line()).max(1), place(error.column()), message)
}

fn bad(shown: &str, line: u32, column: u32, message: &str) -> Diagnostic {
    let languages = NarrationLanguage::ALL.map(|language| format!("\"{}\"", language.tag()));
    Diagnostic::error(message)
        .code("bad-aula-json")
        .at(Location::new(shown, line, column))
        .hint(format!(
            r#"write {{"entry": "./video.ts", "theme": "./theme.ts", "language": "en"}}. "language" is one of {}. The optional fields are "warningsAreErrors": true and "cloud": "https://videos.example.com""#,
            languages.join(", ")
        ))
}

/// A boolean: false for null.
fn or_false<'de, D: Deserializer<'de>>(field: D) -> Result<bool, D::Error> {
    Ok(Option::deserialize(field)?.unwrap_or_default())
}

/// The URL of an install: `http://` or `https://`, a host, and no query or fragment.
fn cloud<'de, D: Deserializer<'de>>(field: D) -> Result<Option<String>, D::Error> {
    let Some(given) = Option::<String>::deserialize(field)? else { return Ok(None) };
    let rest = given.strip_prefix("https://").or_else(|| given.strip_prefix("http://"));
    let bad = |c: char| c.is_whitespace() || c == '?' || c == '#';
    if rest.is_none_or(|rest| rest.is_empty() || rest.starts_with('/') || rest.contains(bad)) {
        return Err(D::Error::custom(format!(
            "expected the URL of an aula-cloud install, like \"https://videos.example.com\", and not {given:?}"
        )));
    }
    Ok(Some(given.trim_end_matches('/').to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str = r#""entry": "./main.ts", "theme": "./theme.ts", "language": "pt-BR""#;

    fn with(more: &str) -> Result<AulaJson, Diagnostic> {
        read("aula.json", Some(&format!("{{{GOOD}{more}}}")))
    }

    #[test]
    fn a_field_that_is_null_or_not_there_has_its_default() {
        let fields = with("").unwrap();
        assert_eq!((&*fields.entry, &*fields.theme), ("./main.ts", "./theme.ts"));
        assert_eq!(fields.language, NarrationLanguage::PtBr);
        assert_eq!((fields.warnings_are_errors, &fields.cloud), (false, &None));
        assert_eq!(with(r#", "warningsAreErrors": null, "cloud": null"#).unwrap(), fields);

        let set = r#", "warningsAreErrors": true, "cloud": "https://videos.example.com/""#;
        let set = with(set).unwrap();
        assert!(set.warnings_are_errors);
        assert_eq!(set.cloud.as_deref(), Some("https://videos.example.com"));
    }

    #[test]
    fn an_error_has_its_field_and_its_place() {
        let cloud = r#"cloud: expected the URL of an aula-cloud install, like "https://videos.example.com", and not "#;
        for (text, line, message) in [
            ("{\n}".to_owned(), 2, "missing field `entry`".to_owned()),
            (
                "{\n\"language\": \"fr\"}".to_owned(),
                2,
                "language: unknown variant `fr`, expected one of `en`, `pt-BR`, `es`".to_owned(),
            ),
            (
                format!("{{{GOOD},\n\"warningsAreErrors\": \"yes\"}}"),
                2,
                "warningsAreErrors: invalid type: string \"yes\", expected a boolean".to_owned(),
            ),
            (
                "{\"entry\":\n\n1}".to_owned(),
                3,
                "entry: invalid type: integer `1`, expected a string".to_owned(),
            ),
            (
                format!("{{{GOOD},\n\"cloud\": \"videos.example.com\"}}"),
                2,
                format!("{cloud}\"videos.example.com\""),
            ),
            (format!("{{{GOOD}, \"cloud\": \"https:///\"}}"), 1, format!("{cloud}\"https:///\"")),
            ("[]".to_owned(), 1, "invalid type: sequence, expected an object".to_owned()),
            (format!("{{{GOOD}}}\n}}"), 2, "trailing characters".to_owned()),
        ] {
            let error = read("aula.json", Some(&text)).unwrap_err();
            assert_eq!((error.message, error.location.unwrap().line), (message, line), "{text}");
        }
        let unknown = with(r#", "extra": 1"#).unwrap().known("aula.json").unwrap_err();
        assert_eq!(unknown.message, "unknown field `extra`");
    }
}
