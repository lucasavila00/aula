//! `host.highlight`: the colours of the source code of `m.Code`, from `aula-highlight`. The compiled grammars are
//! statics of that crate, so all the isolates of the process share them.

use aula_diagnostic::Diagnostic;
use aula_highlight::{Rgb, Style};
use serde::{Deserialize, Serialize};

use crate::host::Either;

/// The argument of `host.highlight`.
#[derive(Deserialize)]
pub struct Source {
    code: String,
    /// A language name or file extension. `None`: plain text.
    language: Option<String>,
    style: Style,
}

/// The record `highlighted-code` of the engine (crates/aula-engine/wit/engine.wit).
#[derive(Serialize)]
pub struct Highlighted {
    lines: Vec<Vec<(String, String)>>,
    numbers: String,
    panel: String,
    border: String,
}

fn hex([r, g, b]: Rgb) -> String {
    format!("#{r:02X}{g:02X}{b:02X}")
}

/// The lines of `source` with their colours. A language with no grammar is an error.
pub fn highlight(source: &Source) -> Either<Diagnostic, Highlighted> {
    let style = source.style;
    let language = match source.language.as_deref() {
        None => None,
        Some(name) => match aula_highlight::language(name) {
            Some(language) => Some(language),
            None => return Either::Left { left: no_grammar(name) },
        },
    };
    let lines = aula_highlight::highlight(&source.code, language, style)
        .into_iter()
        .map(|runs| runs.into_iter().map(|(text, color)| (text, hex(color))).collect())
        .collect();
    Either::Right {
        right: Highlighted {
            lines,
            numbers: hex(style.gutter()),
            panel: hex(style.panel()),
            border: hex(style.border()),
        },
    }
}

fn no_grammar(name: &str) -> Diagnostic {
    Diagnostic::error(format!("Code: aula has no grammar for the language {name:?}"))
        .code("code-no-grammar")
        .hint(format!(
            "give the name or a file extension of one of these grammars, or no language for plain text: {}",
            aula_highlight::languages().join(", ")
        ))
}
