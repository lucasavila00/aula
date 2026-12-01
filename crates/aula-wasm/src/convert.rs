//! Conversions between the engine's Rust types and the WIT records.

use aula_diagnostic as d;
use aula_engine::narration as n;
use aula_engine::text as t;

use crate::bindings::aula::engine::types::{
    ChapterText, Diagnostic, Frame, Location, Move, Note, ParagraphText, Related, Say, Severity,
};
use crate::bindings::exports::aula::engine::engine::{
    Instant, Narration, NarrationChapter, NarrationCue, NarrationWord, Screen, Shown,
};

/// An error with `message` and `hint`.
pub(crate) fn err(message: String, hint: Option<&str>) -> Diagnostic {
    diagnostic(&d::Diagnostic { hint: hint.map(str::to_string), ..d::Diagnostic::error(message) })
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

/// The WIT form of what was on screen while a paragraph played.
pub(crate) fn wit_screen(x: &aula_engine::Screen) -> Screen {
    let shown = |s: &aula_engine::Shown| Shown {
        id: s.id as u32,
        place: location(&s.place),
        text: s.text.clone(),
        low: (s.low[0], s.low[1]),
        high: (s.high[0], s.high[1]),
    };
    let instant = |m: &aula_engine::Instant| Instant {
        texts: m.texts.iter().map(shown).collect(),
        dashed: m.dashed.iter().map(shown).collect(),
    };
    Screen { instants: x.instants.iter().map(instant).collect() }
}

/// The WIT form of a chapter text.
pub(crate) fn wit_text(x: &t::ChapterText) -> ChapterText {
    ChapterText {
        place: x.place.as_ref().map(location),
        heading: x.heading.clone(),
        metaphor: x.metaphor.clone(),
        paragraphs: x
            .paragraphs
            .iter()
            .map(|p| ParagraphText {
                place: p.place.as_ref().map(location),
                notes: p
                    .notes
                    .iter()
                    .map(|(key, values)| Note { key: key.clone(), values: values.clone() })
                    .collect(),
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
                        say: m.say as u32,
                    })
                    .collect(),
            })
            .collect(),
    }
}

/// The Rust form of a WIT chapter text.
pub(crate) fn chapter_text(x: ChapterText) -> t::ChapterText {
    t::ChapterText {
        place: x.place.as_ref().map(place),
        heading: x.heading,
        metaphor: x.metaphor,
        paragraphs: x
            .paragraphs
            .into_iter()
            .map(|p| t::ParagraphText {
                place: p.place.as_ref().map(place),
                notes: p.notes.into_iter().map(|n| (n.key, n.values)).collect(),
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
                        say: m.say as usize,
                    })
                    .collect(),
            })
            .collect(),
    }
}

/// The engine's form of a narration.
pub(crate) fn narration(x: Narration) -> n::Narration {
    n::Narration {
        sample_rate: x.sample_rate,
        duration_seconds: x.duration_seconds,
        cues: x
            .cues
            .into_iter()
            .map(|c| n::Cue {
                text: c.text,
                start_frame: c.start_frame.into(),
                speech_start_frame: c.speech_start_frame.into(),
                end_frame: c.end_frame.into(),
                words: c
                    .words
                    .into_iter()
                    .map(|w| n::Word {
                        text: w.text,
                        char: w.char as usize,
                        start_frame: w.start_frame.into(),
                    })
                    .collect(),
            })
            .collect(),
        chapters: x
            .chapters
            .into_iter()
            .map(|s| n::Chapter {
                first_cue: s.first_cue as usize,
                start_frame: s.start_frame.into(),
                end_frame: s.end_frame.into(),
            })
            .collect(),
    }
}

/// The WIT form of a narration (an estimate: its frames are positive and small).
pub(crate) fn narration_record(x: n::Narration) -> Narration {
    let frame = |f: i64| f as u32;
    Narration {
        sample_rate: x.sample_rate,
        duration_seconds: x.duration_seconds,
        cues: x
            .cues
            .into_iter()
            .map(|c| NarrationCue {
                text: c.text,
                start_frame: frame(c.start_frame),
                speech_start_frame: frame(c.speech_start_frame),
                end_frame: frame(c.end_frame),
                words: c
                    .words
                    .into_iter()
                    .map(|w| NarrationWord {
                        text: w.text,
                        char: w.char as u32,
                        start_frame: frame(w.start_frame),
                    })
                    .collect(),
            })
            .collect(),
        chapters: x
            .chapters
            .into_iter()
            .map(|s| NarrationChapter {
                first_cue: s.first_cue as u32,
                start_frame: frame(s.start_frame),
                end_frame: frame(s.end_frame),
            })
            .collect(),
    }
}
