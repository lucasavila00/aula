//! The `aula.json` of a repository, checked in Rust from its text: its six fields, the language tag
//! in the catalog, and the voice ids of `bundle.voices` (#1756). The messages and hints are the
//! ones of the Beff parser that TypeScript used before, and of the old TypeScript checks.

use aula_diagnostic::{Diagnostic, Location};
use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use crate::catalog::{self, NarrationLanguage};

/// The voices that `bundle.voices` of `aula.json` bundles (#1560): every voice, or the ids it
/// names.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "tag", content = "val", rename_all = "lowercase")]
pub enum BundledVoices {
    /// Every voice of the catalog.
    All,
    /// The voice ids that the field lists.
    Ids(Vec<String>),
}

/// The fields of an `aula.json`: its entry and theme modules as written, whether `theme` is a
/// package specifier (#1444), the language of the catalog, `bundle.voices` (none when the file
/// has no `bundle`) and `warningsAreErrors` (false when the file has no value).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AulaJsonFields {
    /// The `entry` field as written.
    pub entry: String,
    /// The `theme` field as written.
    pub theme: String,
    /// True when `theme` is a package specifier (#1444), not a relative path.
    pub theme_is_package: bool,
    /// The narration language whose tag is the `language` field.
    pub language: NarrationLanguage,
    /// The `bundle.voices` field: none when the file has no `bundle` (or `bundle` is null).
    pub bundle_voices: Option<BundledVoices>,
    /// The `warningsAreErrors` field: false when the file has none (or it is null).
    pub warnings_are_errors: bool,
    /// The `cloud` field: the URL of the aula-cloud install that the hosted files come from, with
    /// no `/` at its end; none when the file has none (or it is null).
    pub cloud: Option<String>,
}

/// The module that an `aula.json` names: its entry module or its theme module.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModuleKind {
    /// The `entry` module.
    Entry,
    /// The `theme` module.
    Theme,
}

impl ModuleKind {
    /// `entry` or `theme`, as the messages name it.
    fn name(self) -> &'static str {
        match self {
            ModuleKind::Entry => "entry",
            ModuleKind::Theme => "theme",
        }
    }
}

/// A value of the JSON file, or a field that is not there (JavaScript `undefined`).
#[derive(Clone, Debug, PartialEq)]
enum Input {
    Missing,
    Value(Value),
}

impl Input {
    /// The field `key` of an object, or missing.
    fn get(&self, key: &str) -> Input {
        match self {
            Input::Value(Value::Object(map)) => match map.get(key) {
                Some(value) => Input::Value(value.clone()),
                None => Input::Missing,
            },
            _ => Input::Missing,
        }
    }

    /// The object, when the value is one.
    fn as_object(&self) -> Option<&serde_json::Map<String, Value>> {
        match self {
            Input::Value(Value::Object(map)) => Some(map),
            _ => None,
        }
    }

    /// True for a JSON string.
    fn is_string(&self) -> bool {
        matches!(self, Input::Value(Value::String(_)))
    }

    /// True for a JSON boolean.
    fn is_bool(&self) -> bool {
        matches!(self, Input::Value(Value::Bool(_)))
    }

    /// True for a null value or a missing field.
    fn is_nullish(&self) -> bool {
        matches!(self, Input::Missing | Input::Value(Value::Null))
    }

    /// The text that Beff writes after `received: `.
    fn pretty(&self) -> String {
        match self {
            Input::Missing => "undefined".to_string(),
            Input::Value(value) => pretty(value),
        }
    }
}

/// A string as JSON.stringify writes it.
fn quote(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_default()
}

/// A number as JavaScript writes it in a template string.
fn js_number(number: &serde_json::Number) -> String {
    if let Some(value) = number.as_i64() {
        return value.to_string();
    }
    if let Some(value) = number.as_u64() {
        return value.to_string();
    }
    let value = number.as_f64().unwrap_or(0.0);
    if value.fract() == 0.0 && value.abs() < 1e21 {
        format!("{value:.0}")
    } else {
        format!("{value}")
    }
}

/// A JSON value as Beff writes it after `received: `.
fn pretty(value: &Value) -> String {
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(value) => value.to_string(),
        Value::Number(number) => js_number(number),
        Value::String(text) => format!("\"{text}\""),
        Value::Array(_) => "Array".to_string(),
        Value::Object(_) => "Object".to_string(),
    }
}

/// One error of the Beff validation, as the parser of `aula.json` reported it.
#[derive(Clone, Debug, PartialEq)]
enum BeffError {
    Regular { path: Vec<String>, message: String, received: Input },
    Union { path: Vec<String>, received: Input, errors: Vec<BeffError> },
}

/// A regular error at `path`.
fn regular(path: &[String], message: impl Into<String>, received: &Input) -> BeffError {
    BeffError::Regular { path: path.to_vec(), message: message.into(), received: received.clone() }
}

impl BeffError {
    /// Prepends the path of the parent to this error's path.
    fn prepend_path(&mut self, base: &[String]) {
        let path = match self {
            BeffError::Regular { path, .. } | BeffError::Union { path, .. } => path,
        };
        let mut full = base.to_vec();
        full.append(path);
        *path = full;
    }
}

/// The depth of errors that Beff uses to keep the closest branch of a union.
fn max_depth(error: &BeffError) -> usize {
    match error {
        BeffError::Regular { path, .. } => path.len(),
        BeffError::Union { path, errors, .. } => {
            path.len() + errors.iter().map(max_depth).max().unwrap_or(0)
        }
    }
}

/// The error (or errors) of a union value, as Beff's AnyOfRuntype reports them.
fn union_error(base: &[String], received: &Input, branches: Vec<Vec<BeffError>>) -> Vec<BeffError> {
    let depths: Vec<usize> =
        branches.iter().map(|errors| errors.iter().map(max_depth).max().unwrap_or(0)).collect();
    let best = depths.iter().copied().max().unwrap_or(0);
    let filtered = branches
        .into_iter()
        .zip(depths)
        .filter(|(_, depth)| best == 0 || *depth == best)
        .flat_map(|(errors, _)| errors);
    let mut deduped: Vec<BeffError> = Vec::new();
    for error in filtered {
        if !deduped.contains(&error) {
            deduped.push(error);
        }
    }
    if deduped.len() == 1 {
        let mut error = deduped.remove(0);
        error.prepend_path(base);
        vec![error]
    } else {
        vec![BeffError::Union { path: base.to_vec(), received: received.clone(), errors: deduped }]
    }
}

/// The edit distance that Beff uses for its `Did you mean` suggestion (adjacent swaps count one).
fn edit_distance(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let mut distances = vec![vec![0usize; b.len() + 1]; a.len() + 1];
    for (index, row) in distances.iter_mut().enumerate() {
        row[0] = index;
    }
    for (index, value) in distances[0].iter_mut().enumerate() {
        *value = index;
    }
    for i in 1..=a.len() {
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            let mut distance = (distances[i - 1][j] + 1)
                .min(distances[i][j - 1] + 1)
                .min(distances[i - 1][j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                distance = distance.min(distances[i - 2][j - 2] + 1);
            }
            distances[i][j] = distance;
        }
    }
    distances[a.len()][b.len()]
}

/// The extra-property errors of `key` in an object that allows `allowed`, at `base`.
fn extra_errors(key: &str, allowed: &[&str], value: &Input, base: &[String]) -> Vec<BeffError> {
    let length = key.chars().count();
    let mut nearest: Option<&str> = None;
    let mut best = 1.max(length / 3);
    for candidate in allowed {
        let distance = edit_distance(key, candidate);
        if distance <= best && distance < length && (nearest.is_none() || distance < best) {
            nearest = Some(candidate);
            best = distance;
        }
    }
    let suggestion = match nearest {
        Some(candidate) => format!(" Did you mean {}?", quote(candidate)),
        None => String::new(),
    };
    let list = if allowed.is_empty() {
        "none".to_string()
    } else {
        allowed.iter().map(|candidate| quote(candidate)).collect::<Vec<_>>().join(", ")
    };
    let mut path = base.to_vec();
    path.push(key.to_string());
    vec![regular(&path, format!("extra property.{suggestion} Allowed: {list}"), value)]
}

/// The fields of `aula.json`, in the sorted order of the generated Beff schema.
const REPOSITORY_FIELDS: [&str; 6] =
    ["bundle", "cloud", "entry", "language", "theme", "warningsAreErrors"];

/// The fields of `bundle` of `aula.json`.
const BUNDLE_FIELDS: [&str; 1] = ["voices"];

/// True when `input` is a valid `bundle` value: absent, null, or an object whose fields are valid.
fn valid_optional_bundle(input: &Input) -> bool {
    input.is_nullish() || valid_bundle(input)
}

/// True when `input` is an object with only `voices`, and valid voices.
fn valid_bundle(input: &Input) -> bool {
    let Some(object) = input.as_object() else {
        return false;
    };
    if object.keys().any(|key| key.as_str() != "voices") {
        return false;
    }
    valid_voices(&input.get("voices"))
}

/// True when `input` is `"all"` or a list of strings.
fn valid_voices(input: &Input) -> bool {
    match input {
        Input::Value(Value::String(text)) => text == "all",
        Input::Value(Value::Array(items)) => items.iter().all(Value::is_string),
        _ => false,
    }
}

/// True when `input` is a valid optional boolean: absent, null, or true or false.
fn valid_optional_bool(input: &Input) -> bool {
    input.is_nullish() || input.is_bool()
}

/// The errors of `bundle` where it may be absent, null or an object (Beff's any-of: nullish or
/// the `AulaJsonBundle` object).
fn report_bundle_optional(input: &Input, base: &[String]) -> Vec<BeffError> {
    let nullish = vec![regular(&[], "expected nullish value", input)];
    let bundle = report_bundle(input, &[]);
    union_error(base, input, vec![nullish, bundle])
}

/// The errors of the `AulaJsonBundle` object of `bundle`.
fn report_bundle(input: &Input, base: &[String]) -> Vec<BeffError> {
    let Some(object) = input.as_object() else {
        return vec![regular(base, "expected object", input)];
    };
    let extras: Vec<&str> =
        object.keys().map(String::as_str).filter(|key| *key != "voices").collect();
    if !extras.is_empty() {
        return extras
            .into_iter()
            .flat_map(|key| extra_errors(key, &BUNDLE_FIELDS, &input.get(key), base))
            .collect();
    }
    let voices = input.get("voices");
    if valid_voices(&voices) {
        return Vec::new();
    }
    let mut path = base.to_vec();
    path.push("voices".to_string());
    report_voices(&voices, &path)
}

/// The errors of `bundle.voices`: `"all"` or a list of strings (Beff's any-of).
fn report_voices(input: &Input, base: &[String]) -> Vec<BeffError> {
    let literal = if matches!(input, Input::Value(Value::String(text)) if text == "all") {
        Vec::new()
    } else {
        vec![regular(&[], "expected \"all\"", input)]
    };
    let list = match input {
        Input::Value(Value::Array(items)) => {
            let mut errors = Vec::new();
            for (index, item) in items.iter().enumerate() {
                let item = Input::Value(item.clone());
                if !item.is_string() {
                    let path = [format!("[{index}]")];
                    errors.push(regular(&path, "expected string", &item));
                }
            }
            errors
        }
        _ => vec![regular(&[], "expected array", input)],
    };
    union_error(base, input, vec![literal, list])
}

/// The errors of `cloud` where it may be absent, null or a string (Beff's any-of).
fn report_cloud_optional(input: &Input, base: &[String]) -> Vec<BeffError> {
    let nullish = vec![regular(&[], "expected nullish value", input)];
    let text = vec![regular(&[], "expected string", input)];
    union_error(base, input, vec![nullish, text])
}

/// The errors of `warningsAreErrors` where it may be absent, null or a boolean (Beff's any-of).
fn report_warnings_optional(input: &Input, base: &[String]) -> Vec<BeffError> {
    let nullish = vec![regular(&[], "expected nullish value", input)];
    let boolean =
        if input.is_bool() { Vec::new() } else { vec![regular(&[], "expected boolean", input)] };
    union_error(base, input, vec![nullish, boolean])
}

/// The errors of the top-level `aula.json` object, in the order and wording of Beff.
fn report_root(input: &Input, base: &[String]) -> Vec<BeffError> {
    let Some(object) = input.as_object() else {
        return vec![regular(base, "expected object", input)];
    };
    let extras: Vec<&str> =
        object.keys().map(String::as_str).filter(|key| !REPOSITORY_FIELDS.contains(key)).collect();
    if !extras.is_empty() {
        return extras
            .into_iter()
            .flat_map(|key| extra_errors(key, &REPOSITORY_FIELDS, &input.get(key), base))
            .collect();
    }
    let mut errors = Vec::new();
    for field in REPOSITORY_FIELDS {
        let value = input.get(field);
        let mut path = base.to_vec();
        path.push(field.to_string());
        match field {
            "bundle" => {
                if !valid_optional_bundle(&value) {
                    errors.extend(report_bundle_optional(&value, &path));
                }
            }
            "entry" | "language" | "theme" => {
                if !value.is_string() {
                    errors.push(regular(&path, "expected string", &value));
                }
            }
            "cloud" if !(value.is_nullish() || value.is_string()) => {
                errors.extend(report_cloud_optional(&value, &path));
            }
            "warningsAreErrors" if !valid_optional_bool(&value) => {
                errors.extend(report_warnings_optional(&value, &path));
            }
            _ => {}
        }
    }
    errors
}

/// The path of an error as Beff writes it: `(parent.child[0])`, or empty for the root.
fn print_path(parent: &[String], path: &[String]) -> String {
    let mut parts = parent.iter().chain(path.iter());
    let Some(first) = parts.next() else {
        return String::new();
    };
    let mut joined = first.to_string();
    for part in parts {
        if part.starts_with('[') {
            joined.push_str(part);
        } else {
            joined.push('.');
            joined.push_str(part);
        }
    }
    format!("({joined})")
}

/// Non-empty strings joined with one space, as Beff's printErrors joins them.
fn join_parts(parts: &[&str]) -> String {
    parts.iter().filter(|part| !part.is_empty()).copied().collect::<Vec<_>>().join(" ")
}

/// One error as Beff's printErrors writes it.
fn print_error(error: &BeffError, parent: &[String], show_received: bool) -> String {
    match error {
        BeffError::Regular { path, message, received } => {
            let path = print_path(parent, path);
            let message = if show_received {
                format!("{message}, received: {}", received.pretty())
            } else {
                message.clone()
            };
            join_parts(&[&path, &message])
        }
        BeffError::Union { path, received, errors } => {
            let path = print_path(parent, path);
            let printed: Vec<String> =
                errors.iter().map(|error| print_error(error, &[], false)).collect();
            let inner = if printed.len() > 5 {
                format!("{} and more...", printed[..5].join(" OR "))
            } else {
                printed.join(" | ")
            };
            let message =
                format!("Failed to decode one of ({inner}), received: {}", received.pretty());
            join_parts(&[&path, &message])
        }
    }
}

/// All errors as `printErrors` of Beff writes them: one message, or `#0 … | #1 …`.
fn print_errors(errors: &[BeffError]) -> String {
    let printed: Vec<String> = errors.iter().map(|error| print_error(error, &[], true)).collect();
    if printed.len() == 1 {
        return printed[0].clone();
    }
    printed
        .iter()
        .enumerate()
        .map(|(index, message)| format!("#{index} {message}"))
        .collect::<Vec<_>>()
        .join(" | ")
}

/// The tags of the languages of the catalog, as Beff lists them in a hint: `"en", "pt-BR" or "es"`.
fn tag_list() -> String {
    let tags: Vec<String> = catalog::languages().iter().map(|row| quote(row.tag)).collect();
    if tags.len() < 2 {
        tags.join("")
    } else {
        format!("{} or {}", tags[..tags.len() - 1].join(", "), tags[tags.len() - 1])
    }
}

/// The `bad-aula-json` error of the `aula.json` at `shown`, with the reason of its problem.
fn bad_aula_json(shown: &str, reason: &str) -> Diagnostic {
    Diagnostic::error(format!("{shown}: {reason}"))
        .code("bad-aula-json")
        .at(Location::new(shown, 1, 0))
        .hint(format!(
            "aula.json has the fields {{\"entry\": \"./video.ts\", \"theme\": \"./theme.ts\", \"language\": \"en\"}}; \"language\" is {}",
            tag_list()
        ))
}

/// The reason of an `aula.json` whose `language` is `given`, not a tag of the catalog.
fn not_a_language(given: &str) -> String {
    let tags: Vec<String> = catalog::languages().iter().map(|row| quote(row.tag)).collect();
    format!("(language) expected one of {}, received: {}", tags.join(", "), quote(given))
}

/// The `cloud` field `given` with no `/` at its end, when it is the URL of an aula-cloud install:
/// `http://` or `https://`, a host, and no query or fragment.
fn cloud_url(given: &str) -> Option<String> {
    let rest = given.strip_prefix("https://").or_else(|| given.strip_prefix("http://"))?;
    let host = rest.split('/').next().unwrap_or("");
    let bad = |c: char| c.is_whitespace() || c == '?' || c == '#';
    if host.is_empty() || rest.contains(bad) {
        return None;
    }
    Some(given.trim_end_matches('/').to_string())
}

/// The `aula.json` `shown` from its text (`text` is none when the file cannot be read): its
/// fields, or the `bad-aula-json` diagnostic of the first problem, in the documented order: the
/// file can be read, the text is JSON, the six fields have their types, `language` is a tag of
/// the catalog, each id of `bundle.voices` is a voice of the catalog, and `cloud` is a URL.
pub fn read(shown: &str, text: Option<&str>) -> Result<AulaJsonFields, Diagnostic> {
    let Some(text) = text else {
        return Err(bad_aula_json(shown, "cannot be read"));
    };
    let value: Value =
        serde_json::from_str(text).map_err(|_| bad_aula_json(shown, "invalid JSON"))?;
    let input = Input::Value(value);
    let errors = report_root(&input, &[]);
    if !errors.is_empty() {
        return Err(bad_aula_json(shown, &print_errors(&errors)));
    }
    let Some(object) = input.as_object() else {
        return Err(bad_aula_json(shown, "invalid JSON"));
    };
    let Some(entry) = object.get("entry").and_then(Value::as_str) else {
        return Err(bad_aula_json(shown, "invalid JSON"));
    };
    let Some(theme) = object.get("theme").and_then(Value::as_str) else {
        return Err(bad_aula_json(shown, "invalid JSON"));
    };
    let Some(language_tag) = object.get("language").and_then(Value::as_str) else {
        return Err(bad_aula_json(shown, "invalid JSON"));
    };
    let found = catalog::languages().iter().find(|row| row.tag == language_tag);
    let Some(language) = found.map(|row| row.language) else {
        return Err(bad_aula_json(shown, &not_a_language(language_tag)));
    };
    let bundle_voices = match object.get("bundle") {
        Some(Value::Object(bundle)) => match bundle.get("voices") {
            Some(Value::String(text)) if text == "all" => Some(BundledVoices::All),
            Some(Value::Array(items)) => {
                let ids: Vec<String> =
                    items.iter().filter_map(Value::as_str).map(str::to_string).collect();
                Some(BundledVoices::Ids(ids))
            }
            _ => None,
        },
        _ => None,
    };
    if let Some(BundledVoices::Ids(ids)) = &bundle_voices {
        let known = catalog::voices();
        if let Some(index) = ids.iter().position(|id| !known.iter().any(|voice| voice.id == id)) {
            let at = format!(
                "(bundle.voices[{index}]) expected a voice id, received: {}",
                quote(&ids[index])
            );
            let list = known.iter().map(|voice| voice.id).collect::<Vec<_>>().join(", ");
            let known = format!("bundle.voices is \"all\" or a list of these voice ids: {list}");
            return Err(bad_aula_json(shown, &format!("{at}; {known}")));
        }
    }
    let cloud = match object.get("cloud").and_then(Value::as_str) {
        Some(given) => Some(cloud_url(given).ok_or_else(|| {
            bad_aula_json(
                shown,
                &format!(
                    "(cloud) expected the URL of an aula-cloud install, like \"https://videos.example.com\", received: {}",
                    quote(given)
                ),
            )
        })?),
        None => None,
    };
    Ok(AulaJsonFields {
        entry: entry.to_string(),
        theme: theme.to_string(),
        theme_is_package: !theme.starts_with("./") && !theme.starts_with("../"),
        language,
        bundle_voices,
        warnings_are_errors: object
            .get("warningsAreErrors")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        cloud,
    })
}

/// The `bad-entry` diagnostic of the module `written` that `aula.json` `shown` names as `kind`:
/// it does not exist. `module` is the display path of the module, none for a `theme` package
/// specifier.
pub fn missing_module(
    shown: &str,
    kind: ModuleKind,
    written: &str,
    module: Option<&str>,
) -> Diagnostic {
    let kind = kind.name();
    let missing = match module {
        Some(module) => format!("but {module} does not exist"),
        None => "but it does not exist".to_string(),
    };
    Diagnostic::error(format!("{shown} declares {kind} \"{written}\", {missing}"))
        .code("bad-entry")
        .at(Location::new(shown, 1, 0))
        .hint(format!("create the {kind} module, or fix the {kind} field of aula.json"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The `aula.json` with the extra text `more` after its language.
    fn read_with(more: &str) -> Result<AulaJsonFields, Diagnostic> {
        let text = format!(
            r#"{{"entry": "./main.ts", "theme": "my-kit/theme", "language": "pt-BR"{more}}}"#
        );
        read("aula.json", Some(&text))
    }

    #[test]
    fn the_fields_that_a_file_does_not_have_get_their_defaults() {
        let fields = AulaJsonFields {
            entry: "./main.ts".into(),
            theme: "my-kit/theme".into(),
            theme_is_package: true,
            language: NarrationLanguage::PtBr,
            bundle_voices: None,
            warnings_are_errors: false,
            cloud: None,
        };
        assert_eq!(read_with(""), Ok(fields.clone()));
        assert_eq!(
            read_with(r#", "warningsAreErrors": true"#),
            Ok(AulaJsonFields { warnings_are_errors: true, ..fields })
        );
        let error = read_with(r#", "warningsAreErrors": "yes""#).unwrap_err();
        assert!(error.message.contains("(warningsAreErrors)"), "{}", error.message);
    }

    #[test]
    fn bundle_voices_is_all_or_a_list_of_voice_ids() {
        let voices = |json: &str| {
            read_with(&format!(r#", "bundle": {json}"#)).map(|fields| fields.bundle_voices)
        };
        assert_eq!(voices(r#"{"voices": "all"}"#), Ok(Some(BundledVoices::All)));
        assert_eq!(
            voices(r#"{"voices": ["phonon/hugh"]}"#),
            Ok(Some(BundledVoices::Ids(vec!["phonon/hugh".into()])))
        );
        let wrong = voices(r#"{"voices": ["phonon/nope"]}"#).unwrap_err();
        assert_eq!(wrong.code.as_deref(), Some("bad-aula-json"));
        let ids: Vec<&str> = catalog::voices().iter().map(|voice| voice.id).collect();
        assert_eq!(
            wrong.message,
            format!(
                "aula.json: (bundle.voices[0]) expected a voice id, received: \"phonon/nope\"; \
                 bundle.voices is \"all\" or a list of these voice ids: {}",
                ids.join(", ")
            )
        );
        let list = voices(r#"["phonon/hugh"]"#).unwrap_err();
        assert!(
            list.message.contains(
                "(bundle) Failed to decode one of (expected nullish value | expected object)"
            ),
            "{}",
            list.message
        );
    }
}
