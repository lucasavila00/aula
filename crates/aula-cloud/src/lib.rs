//! The cloud component: everything that the aula-cloud Worker needs of the engine, and nothing
//! else. It is the world `cloud` of `crates/aula-engine/wit/engine.wit`: the diff of two
//! snapshots (`diff-snapshots`), the text of each sentence of a cue (`sentence-texts`), the origin
//! of aula's host (`hosted-origin`), the SHA-256 of a file of the host (`hosted-sha256`) and the
//! `Cache-Control` of an answer (`cache-control`). The Vite builds of the web apps name their files
//! with it too (`named-files`), with no engine.
//!
//! It is a separate crate so that the Worker loads only this Rust, not the whole engine. It calls
//! the same Rust functions as the engine (`aula-site`, `aula-script`): aula has one implementation
//! of each. A new need of the Worker is a new function of the world `cloud`.

use aula_diagnostic as d;

/// The bindings that wit-bindgen generates from the world `cloud` of `engine.wit`.
#[allow(unsafe_code, missing_docs, dead_code, clippy::all)]
mod bindings {
    wit_bindgen::generate!({
        world: "aula:engine/cloud",
        path: ["../aula-voice-g2p/espeak/wit", "../aula-engine/wit"],
    });
    use super::Component;
    export!(Component with_types_in self);
}

use bindings::aula::engine::types::{Diagnostic, Frame, Location, Related, Severity};
use bindings::{BundledContent, BundledFile, NamedFile};

struct Component;

impl bindings::Guest for Component {
    fn local_voices(tag: String) -> Vec<(String, String, String)> {
        use aula_site::catalog;
        let Some(language) = catalog::languages().iter().find(|row| row.tag == tag) else {
            return Vec::new();
        };
        catalog::voices()
            .iter()
            .filter(|voice| voice.speaks(language.language) && !voice.id.starts_with("cloud-"))
            .map(|voice| (voice.id.to_owned(), voice.name.to_owned(), voice.description.to_owned()))
            .collect()
    }

    fn diff_snapshots(base: Option<String>, head: String) -> Result<String, Diagnostic> {
        aula_site::snapshot::diff_snapshots(base.as_deref(), &head).map_err(diagnostic)
    }

    fn sentence_texts(words: Vec<String>, starts: Vec<u32>) -> Result<Vec<String>, Diagnostic> {
        aula_script::sentences::sentence_texts(&words, &starts)
            .map_err(|message| diagnostic(d::Diagnostic::error(message).code("speech-sentences")))
    }

    fn hosted_origin() -> String {
        aula_cdn::HOSTED_ORIGIN.to_owned()
    }

    fn hosted_sha256(key: String) -> Option<String> {
        aula_cdn::hosted_sha256(&key).map(str::to_owned)
    }

    fn cache_control(path: String, signed_in: bool) -> String {
        aula_cdn::cache_control(&path, signed_in).to_owned()
    }

    fn named_files(files: Vec<BundledFile>) -> Result<Vec<NamedFile>, Diagnostic> {
        let files: Vec<aula_site::BundledFile> = files
            .into_iter()
            .map(|file| aula_site::BundledFile {
                path: file.path,
                content: match file.content {
                    BundledContent::Text(text) => aula_site::BundledContent::Text(text),
                    BundledContent::Sha256(sha256) => aula_site::BundledContent::Sha256(sha256),
                },
            })
            .collect();
        Ok(aula_site::named_files(&files)
            .map_err(diagnostic)?
            .into_iter()
            .map(|file| NamedFile { path: file.path, text: file.text })
            .collect())
    }
}

/// The WIT form of a place.
fn location(l: d::Location) -> Location {
    Location { file: l.file, line: l.line, col: l.col }
}

/// The WIT form of a diagnostic.
fn diagnostic(x: d::Diagnostic) -> Diagnostic {
    Diagnostic {
        severity: match x.severity {
            d::Severity::Error => Severity::Error,
            d::Severity::Warning => Severity::Warning,
        },
        code: x.code,
        message: x.message,
        location: x.location.map(location),
        source: x.source,
        stack: x
            .stack
            .into_iter()
            .map(|f| Frame { function: f.function, location: location(f.location) })
            .collect(),
        hint: x.hint,
        related: x
            .related
            .into_iter()
            .map(|(label, at)| Related { label, location: location(at) })
            .collect(),
    }
}
