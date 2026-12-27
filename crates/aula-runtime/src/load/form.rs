//! The form of an import: the attributes after `with`, and the names that it takes from a file with one value.

use std::path::Path;

use aula_diagnostic::Diagnostic;
use aula_media::{FileUse, extension, is_asset_file};

use super::is_declaration;
use crate::imports::{How, Written};

const CODE: &str = "import-form";

/// The error of the import `one`, which names the file `path`. `None`: its form is right.
pub fn wrong_form(path: &str, one: &Written) -> Option<Diagnostic> {
    let json = extension(path) == "json";
    // TypeScript takes no `with` there, and the program does not load the file.
    let types = matches!(one.how, How::Types | How::TypeName);
    let needs_type = json && !types;
    let kind = if json { "a JSON file" } else { kind_of(path) };
    let error = |what: String, fix: String| Some(Diagnostic::error(what).code(CODE).hint(fix));

    if (json || is_asset_file(path))
        && let Some(name) = one.wrong_name()
    {
        let (value, line) = one.value(path, needs_type);
        let (what, then) = match name {
            "*" => ("`*`".to_owned(), String::new()),
            name if one.exports => (
                format!("the name `{name}`"),
                format!(", then `export const {name} = {value}.{name};`"),
            ),
            name => (format!("the name `{name}`"), format!(", then `{value}.{name}`")),
        };
        return error(
            format!(
                "{:?} is {kind}, with one value: an import cannot take {what} from it",
                one.specifier
            ),
            format!("write `{line}`{then}"),
        );
    }
    if one.assert {
        return error(
            "`assert` is the old form of `with`".to_owned(),
            format!("write `{}`", one.line(needs_type)),
        );
    }
    // The code computes the attributes: they are known when it runs.
    let with = one.with.as_deref()?;
    let is_json = matches!(with, [(key, value)] if key == "type" && value == "json");
    let line = one.line(needs_type);
    if needs_type && with.is_empty() {
        return error(
            format!("{:?} is a JSON file: its import needs the type", one.specifier),
            format!("write `{line}`"),
        );
    }
    if with.is_empty() || (needs_type && is_json) {
        return None;
    }
    if types {
        return error(
            "an import of a type takes no `with`".to_owned(),
            format!("remove it: write `{line}`"),
        );
    }
    if is_asset_file(path) || is_json {
        return error(
            format!("{:?} is {kind}: its import takes no `with`", one.specifier),
            format!("remove it: write `{line}`"),
        );
    }
    error(
        "aula takes only `with { type: \"json\" }`, for a JSON file".to_owned(),
        format!("write `{line}`"),
    )
}

/// The error of the import `one`, which takes a value from the file `path`. `None`: the file has values.
pub fn only_types(path: &str, one: &Written) -> Option<Diagnostic> {
    (is_declaration(Path::new(path)) && one.takes_names()).then(|| {
        Diagnostic::error(format!(
            "{:?} has only types: the code cannot use a value from it",
            one.specifier
        ))
        .code(CODE)
        .hint("write `import type`, or import a file with code")
    })
}

/// The error of the `require()` `one` of the file `path`.
pub fn required(path: &str, one: &Written) -> Diagnostic {
    let json = extension(path) == "json";
    let fix = if json || is_asset_file(path) {
        format!("write `{}`", one.value(path, json).1)
    } else {
        format!("write `import {{ … }} from {:?}`", one.specifier)
    };
    Diagnostic::error("`require` is CommonJS: aula loads only ES modules").code(CODE).hint(fix)
}

/// What the file `path` is, for a person.
fn kind_of(path: &str) -> &'static str {
    if FileUse::Image.takes(path) {
        "a picture"
    } else if FileUse::Font.takes(path) {
        "a font"
    } else if matches!(extension(path).as_str(), "wav" | "mp3") {
        "a sound"
    } else if FileUse::Embed.takes(path) {
        "a clip"
    } else {
        "a module"
    }
}
