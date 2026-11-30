//! Conversions between the engine's Rust types and the WIT records.

use lonim_diagnostic as d;
use lonim_engine::text as t;

use crate::bindings::lonim::engine::types::{
    Diagnostic, Frame, Location, Move, ParagraphText, Related, Say, SectionText, Severity,
};

/// An error with `code`, `message` and `hint`.
pub(crate) fn err(code: &str, message: String, hint: Option<&str>) -> Diagnostic {
    diagnostic(&d::Diagnostic {
        hint: hint.map(str::to_string),
        ..d::Diagnostic::error(code, message)
    })
}

pub(crate) fn location(l: &d::Location) -> Location {
    Location { file: l.file.clone(), line: l.line, col: l.col }
}

pub(crate) fn place(l: &Location) -> d::Location {
    d::Location::new(l.file.clone(), l.line, l.col)
}

/// The WIT form of a diagnostic.
pub(crate) fn diagnostic(x: &d::Diagnostic) -> Diagnostic {
    Diagnostic {
        severity: match x.severity {
            d::Severity::Error => Severity::Error,
            d::Severity::Warning => Severity::Warning,
        },
        code: x.code.clone(),
        message: x.message.clone(),
        location: x.location.as_ref().map(location),
        source: x.source.clone(),
        stack: x
            .stack
            .iter()
            .map(|f| Frame { function: f.function.clone(), location: location(&f.location) })
            .collect(),
        hint: x.hint.clone(),
        related: x
            .related
            .iter()
            .map(|(label, at)| Related { label: label.clone(), location: location(at) })
            .collect(),
    }
}

/// The Rust form of a WIT diagnostic.
pub(crate) fn from_wit(x: Diagnostic) -> d::Diagnostic {
    d::Diagnostic {
        severity: match x.severity {
            Severity::Error => d::Severity::Error,
            Severity::Warning => d::Severity::Warning,
        },
        code: x.code,
        message: x.message,
        location: x.location.as_ref().map(place),
        source: x.source,
        stack: x
            .stack
            .iter()
            .map(|f| d::Frame { function: f.function.clone(), location: place(&f.location) })
            .collect(),
        hint: x.hint,
        related: x.related.iter().map(|r| (r.label.clone(), place(&r.location))).collect(),
    }
}

/// The WIT form of a section text.
pub(crate) fn wit_text(x: &t::SectionText) -> SectionText {
    SectionText {
        place: x.place.as_ref().map(location),
        heading: x.heading.clone(),
        metaphor: x.metaphor.clone(),
        paragraphs: x
            .paragraphs
            .iter()
            .map(|p| ParagraphText {
                place: p.place.as_ref().map(location),
                sources: p.sources.clone(),
                mechanism: p.mechanism.clone(),
                labels: p.labels.clone(),
                says: p
                    .says
                    .iter()
                    .map(|s| Say { place: location(&s.place), text: s.text.clone() })
                    .collect(),
                moves: p
                    .moves
                    .iter()
                    .map(|m| Move {
                        place: location(&m.place),
                        note: m.note.clone(),
                        done: m.done,
                        say: m.say.map(|k| k as u32),
                    })
                    .collect(),
            })
            .collect(),
    }
}

/// The Rust form of a WIT section text.
pub(crate) fn section_text(x: SectionText) -> t::SectionText {
    t::SectionText {
        place: x.place.as_ref().map(place),
        heading: x.heading,
        metaphor: x.metaphor,
        paragraphs: x
            .paragraphs
            .into_iter()
            .map(|p| t::ParagraphText {
                place: p.place.as_ref().map(place),
                sources: p.sources,
                mechanism: p.mechanism,
                labels: p.labels,
                says: p
                    .says
                    .into_iter()
                    .map(|s| t::Say { place: place(&s.place), text: s.text })
                    .collect(),
                moves: p
                    .moves
                    .into_iter()
                    .map(|m| t::Move {
                        place: place(&m.place),
                        note: m.note,
                        done: m.done,
                        say: m.say.map(|k| k as usize),
                    })
                    .collect(),
            })
            .collect(),
    }
}
