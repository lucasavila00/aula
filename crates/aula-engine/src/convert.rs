//! Conversions between the engine's Rust types and the WIT records.

use aula_diagnostic as d;
use aula_mobject::camera_effect::{CameraEffect, Change};
use aula_timing as t;
use aula_timing::narration as n;
use aula_timing::timeline as tl;

use crate::bindings::aula::engine::types::{
    CallFrame, ChapterText, Diagnostic, Embed, EmbedKind, Location, Move, Note, ParagraphText,
    Related, Say, SayPart, Severity,
};
use crate::bindings::exports::aula::engine::engine as w;
use crate::bindings::exports::aula::engine::engine::{
    ArrowFact, CameraFact, Narration, NarrationCue, NarrationSentence, NarrationWord, PictureFact,
    Rect, RegionFact, StageFacts, TextFact,
};

/// An error with `message`, `hint` and a stable `code`.
pub(crate) fn err_code(message: String, hint: Option<&str>, code: &str) -> Diagnostic {
    let mut x = d::Diagnostic::error(message).code(code);
    if let Some(h) = hint {
        x = x.hint(h);
    }
    diagnostic(&x)
}

/// The error of a limit of the engine ([`aula_mobject::limits`]): no place, so the JS side gives it
/// the place of the author's call.
pub(crate) fn breach(b: aula_mobject::limits::Breach) -> Diagnostic {
    err_code(b.message, Some(b.hint), b.code)
}

/// The error of `label`: none of the objects that it got has a size in the picture.
pub(crate) fn no_size(label: &str) -> Diagnostic {
    err_code(
        format!("{label}: no object has a size in the picture"),
        Some("give the parts of the picture: one object, or a list of objects"),
        "bad-argument",
    )
}

/// `x`, a finite number of 0 or more.
pub(crate) fn at_least_0(label: &str, param: &str, x: f64) -> Result<f64, Diagnostic> {
    if x >= 0.0 {
        return Ok(x);
    }
    Err(crate::wrong(label, param, "a number of 0 or more", format!("the number {x}")))
}

/// The engine's form of an effect of the camera.
pub(crate) fn camera_effect(effect: w::CameraEffect) -> CameraEffect {
    match effect {
        w::CameraEffect::Light => CameraEffect::Light,
        w::CameraEffect::Focus => CameraEffect::Focus,
    }
}

/// The change of `effect` with checked numbers.
pub(crate) fn camera_effect_change(
    effect: CameraEffect,
    change: &w::CameraEffectChange<'_>,
) -> Result<Change, Diagnostic> {
    let (label, strength) = match effect {
        CameraEffect::Light => ("s.camera.light.set", "strength"),
        CameraEffect::Focus => ("s.camera.focus.set", "blur"),
    };
    if let Some(x) = change.strength_or_blur
        && !(0.0..=1.0).contains(&x)
    {
        let given = format!("the number {}", aula_mobject::geometry::js_number(x));
        return Err(crate::wrong(label, strength, "a number from 0 to 1", given));
    }
    Ok(Change {
        area: change.area.as_ref().map(crate::mobject::of),
        soft_edge: change.soft_edge.map(|x| at_least_0(label, "softEdge", x)).transpose()?,
        strength: change.strength_or_blur,
    })
}

pub(crate) fn location(l: &d::Location) -> Location {
    let d::Location { file, line, col } = l.clone();
    Location { file, line, col }
}

pub(crate) fn place(l: &Location) -> d::Location {
    let Location { file, line, col } = l.clone();
    d::Location { file, line, col }
}

/// The WIT form of a diagnostic. It takes each field by name: a new field of one side is an error of the
/// compiler here.
pub(crate) fn diagnostic(x: &d::Diagnostic) -> Diagnostic {
    let d::Diagnostic { severity, code, message, location: at, chapter, stack, hint, related } =
        x.clone();
    let frame =
        |d::CallFrame { function, location: at }| CallFrame { function, location: location(&at) };
    Diagnostic {
        severity: match severity {
            d::Severity::Error => Severity::Error,
            d::Severity::Warning => Severity::Warning,
        },
        code,
        message,
        location: at.as_ref().map(location),
        chapter,
        stack: stack.into_iter().map(frame).collect(),
        hint,
        related: related
            .into_iter()
            .map(|(label, at)| Related { label, location: location(&at) })
            .collect(),
    }
}

/// The WIT form of a box.
fn wit_box(b: &aula_stage::Bounds) -> Rect {
    Rect { low: (b.low[0], b.low[1]), high: (b.high[0], b.high[1]) }
}

/// The engine form of a WIT box.
pub(crate) fn bounds(b: &Rect) -> aula_stage::Bounds {
    aula_stage::Bounds { low: [b.low.0, b.low.1], high: [b.high.0, b.high.1] }
}

/// The WIT form of the facts of the stage.
pub(crate) fn wit_stage(x: &aula_stage::StageFacts) -> StageFacts {
    let text = |t: &aula_stage::TextFact| TextFact {
        id: t.object.id as u32,
        kind: t.object.kind.to_string(),
        place: location(&t.object.place),
        box_: wit_box(&t.object.bounds),
        screen_box: wit_box(&t.object.screen_bounds),
        fixed_in_frame: t.object.fixed_in_frame,
        text: t.text.clone(),
        content: t.content.clone(),
        lines: t.lines.iter().map(wit_box).collect(),
        font_size: t.font_size,
        screen_font_size: t.screen_font_size,
        opacity: t.opacity,
        missing_glyphs: t.missing_glyphs.iter().map(char::to_string).collect(),
        contrast: t.contrast.clone(),
        lit: t.lit,
    };
    let region = |r: &aula_stage::RegionFact| RegionFact {
        id: r.object.id as u32,
        kind: r.object.kind.to_string(),
        place: location(&r.object.place),
        box_: wit_box(&r.object.bounds),
        screen_box: wit_box(&r.object.screen_bounds),
        fixed_in_frame: r.object.fixed_in_frame,
        opacity: r.opacity,
        in_arrow: r.in_arrow,
    };
    let arrow = |a: &aula_stage::ArrowFact| ArrowFact {
        id: a.object.id as u32,
        kind: a.object.kind.to_string(),
        place: location(&a.object.place),
        box_: wit_box(&a.object.bounds),
        screen_box: wit_box(&a.object.screen_bounds),
        fixed_in_frame: a.object.fixed_in_frame,
        start: (a.start[0], a.start[1]),
        end: (a.end[0], a.end[1]),
        opacity: a.opacity,
    };
    let picture = |p: &aula_stage::PictureFact| PictureFact {
        id: p.object.id as u32,
        kind: p.object.kind.to_string(),
        place: location(&p.object.place),
        box_: wit_box(&p.object.bounds),
        screen_box: wit_box(&p.object.screen_bounds),
        fixed_in_frame: p.object.fixed_in_frame,
        file: p.file.clone(),
        export_pixels: (p.export_pixels[0], p.export_pixels[1]),
    };
    StageFacts {
        place: location(&x.place),
        moves: x.moves as u32,
        frame: wit_box(&x.frame),
        camera: CameraFact { frame: wit_box(&x.camera.frame) },
        margin: (x.margin[0], x.margin[1]),
        safe_area: wit_box(&x.safe_area),
        notice_band: wit_box(&x.notice_band),
        caption_band: wit_box(&x.caption_band),
        texts: x.texts.iter().map(text).collect(),
        regions: x.regions.iter().map(region).collect(),
        arrows: x.arrows.iter().map(arrow).collect(),
        pictures: x.pictures.iter().map(picture).collect(),
        shared: x.shared.map(|(a, b)| (a as u32, b as u32)),
    }
}

/// The WIT form of a clip kind.
pub(crate) fn kind(x: t::EmbedKind) -> EmbedKind {
    match x {
        t::EmbedKind::Video => EmbedKind::Video,
        t::EmbedKind::Sound => EmbedKind::Sound,
    }
}

/// The engine's form of a WIT clip kind.
pub(crate) fn engine_kind(x: EmbedKind) -> t::EmbedKind {
    match x {
        EmbedKind::Video => t::EmbedKind::Video,
        EmbedKind::Sound => t::EmbedKind::Sound,
    }
}

/// The WIT form of a chapter text.
pub(crate) fn wit_text(x: &t::ChapterText) -> ChapterText {
    ChapterText {
        place: x.place.as_ref().map(location),
        heading: x.heading.clone(),
        heading_parts: wit_parts(&x.heading_parts),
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
                pause: p.pause,
                says: p
                    .says
                    .iter()
                    .map(|s| Say {
                        place: location(&s.place),
                        text: s.text.clone(),
                        parts: wit_parts(&s.parts),
                    })
                    .collect(),
                moves: p
                    .moves
                    .iter()
                    .map(|m| Move {
                        place: location(&m.place),
                        note: m.note.clone(),
                        timing: m.timing.clone(),
                        done: m.done,
                        say: m.say as u32,
                    })
                    .collect(),
                embeds: p
                    .embeds
                    .iter()
                    .map(|e| Embed {
                        place: location(&e.place),
                        note: e.note.clone(),
                        path: e.path.clone(),
                        image: e.image.clone(),
                        kind: kind(e.kind),
                        frames: e.frames as u32,
                        say: e.say as u32,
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
        heading_parts: x.heading_parts.into_iter().map(say_part).collect(),
        metaphor: x.metaphor,
        paragraphs: x
            .paragraphs
            .into_iter()
            .map(|p| t::ParagraphText {
                place: p.place.as_ref().map(place),
                notes: p.notes.into_iter().map(|n| (n.key, n.values)).collect(),
                pause: p.pause,
                says: p
                    .says
                    .into_iter()
                    .map(|s| t::Say {
                        place: place(&s.place),
                        text: s.text,
                        parts: s.parts.into_iter().map(say_part).collect(),
                    })
                    .collect(),
                moves: p
                    .moves
                    .into_iter()
                    .map(|m| t::Move {
                        place: place(&m.place),
                        note: m.note,
                        timing: m.timing,
                        done: m.done,
                        say: m.say as usize,
                    })
                    .collect(),
                embeds: p
                    .embeds
                    .into_iter()
                    .map(|e| t::Embed {
                        place: place(&e.place),
                        note: e.note,
                        path: e.path,
                        image: e.image,
                        kind: engine_kind(e.kind),
                        frames: i64::from(e.frames),
                        say: e.say as usize,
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
        end: x.end.into(),
        cues: x
            .cues
            .into_iter()
            .map(|c| n::NarrationCue {
                text: c.text,
                speech_start: c.speech_start.into(),
                end: c.end.into(),
                words: c
                    .words
                    .into_iter()
                    .map(|w| n::Word { text: w.text, start: w.start.into() })
                    .collect(),
                spoken: c.spoken.map(|n| n as usize),
                sentences: c
                    .sentences
                    .into_iter()
                    .map(|s| n::Sentence { word: s.word as usize, start: s.start.into() })
                    .collect(),
            })
            .collect(),
    }
}

/// The WIT form of a narration (its samples are positive and fit in 32 bits).
pub(crate) fn narration_record(x: n::Narration) -> Narration {
    let sample = |sample: i64| sample as u32;
    Narration {
        sample_rate: x.sample_rate,
        end: sample(x.end),
        cues: x
            .cues
            .into_iter()
            .map(|c| NarrationCue {
                text: c.text,
                speech_start: sample(c.speech_start),
                end: sample(c.end),
                words: c
                    .words
                    .into_iter()
                    .map(|w| NarrationWord { text: w.text, start: sample(w.start) })
                    .collect(),
                spoken: c.spoken.map(|n| n as u32),
                sentences: c
                    .sentences
                    .into_iter()
                    .map(|s| NarrationSentence { word: s.word as u32, start: sample(s.start) })
                    .collect(),
            })
            .collect(),
    }
}

/// The WIT form of the pace of a chapter.
pub(crate) fn pace_record(
    x: &aula_timing::pace::Pace,
) -> crate::bindings::exports::aula::engine::engine::Pace {
    use crate::bindings::exports::aula::engine::engine::{Pace, PaceParagraph, PaceStretch};
    let stretch = |s: &aula_timing::pace::PaceStretch| PaceStretch {
        seconds: s.seconds,
        at: s.at,
        place: s.place.as_ref().map(location),
    };
    let aula_timing::pace::Pace {
        seconds,
        words,
        words_a_minute,
        silence,
        silence_share,
        longest_paragraph,
        longest_silence,
        longest_still,
        shots,
        shot_seconds,
        mean_shot,
        waits,
        wait_seconds,
    } = x;
    Pace {
        seconds: *seconds,
        words: *words as u32,
        words_a_minute: *words_a_minute,
        silence: *silence,
        silence_share: *silence_share,
        longest_paragraph: longest_paragraph.as_ref().map(|p| PaceParagraph {
            words: p.words as u32,
            seconds: p.seconds,
            place: p.place.as_ref().map(location),
        }),
        longest_silence: longest_silence.as_ref().map(stretch),
        longest_still: longest_still.as_ref().map(stretch),
        shots: *shots as u32,
        shot_seconds: *shot_seconds,
        mean_shot: *mean_shot,
        waits: *waits as u32,
        wait_seconds: *wait_seconds,
    }
}

/// The WIT form of a chapter timeline.
pub(crate) fn timeline_record(x: tl::SceneTimeline) -> w::DrawnTimeline {
    let tl::SceneTimeline { chapter: x, width, height, card_frame, stills, paragraphs } = x;
    let u = |v: i64| v as u32;
    w::DrawnTimeline {
        sample_rate: x.clock.rate,
        samples: u(x.samples),
        frames: u(x.frames),
        width,
        height,
        narration: narration_record(x.narration),
        cues: x
            .cues
            .into_iter()
            .map(|c| w::CuePlace {
                at: u(c.at),
                samples: u(c.samples),
                pieces: c
                    .pieces
                    .iter()
                    .map(|p| w::Piece { from: u(p.from), at: u(p.at), samples: u(p.samples) })
                    .collect(),
            })
            .collect(),
        clips: x
            .clips
            .into_iter()
            .map(|c| w::ChapterClip {
                path: c.path,
                image: c.image,
                kind: kind(c.kind),
                at: u(c.at),
                samples: u(c.samples),
                frame: u(c.frame),
                frames: u(c.frames),
                seconds: c.seconds,
            })
            .collect(),
        moves: x.moves.into_iter().map(u).collect(),
        lights: x.lights.into_iter().map(|(start, end)| (u(start), u(end))).collect(),
        card_frame,
        stills: stills
            .into_iter()
            .map(|s| w::Still {
                name: s.name,
                cue: s.cue,
                note: s.note,
                frame: s.frame,
                embed: s.embed.map(|e| w::StillEmbed {
                    path: e.path,
                    image: e.image,
                    kind: kind(e.kind),
                    length: e.length,
                }),
            })
            .collect(),
        paragraphs: paragraphs
            .into_iter()
            .map(|p| w::ParagraphView {
                window: p.window,
                still: p.still,
                alt: p.alt,
                has_embed: p.has_embed,
            })
            .collect(),
    }
}

impl From<crate::bindings::aula::engine::types::NarrationLanguage>
    for aula_contract::NarrationLanguage
{
    fn from(language: crate::bindings::aula::engine::types::NarrationLanguage) -> Self {
        use crate::bindings::aula::engine::types;
        match language {
            types::NarrationLanguage::En => Self::En,
            types::NarrationLanguage::PtBr => Self::PtBr,
            types::NarrationLanguage::Es => Self::Es,
        }
    }
}

impl From<aula_contract::NarrationLanguage>
    for crate::bindings::aula::engine::types::NarrationLanguage
{
    fn from(language: aula_contract::NarrationLanguage) -> Self {
        match language {
            aula_contract::NarrationLanguage::En => Self::En,
            aula_contract::NarrationLanguage::PtBr => Self::PtBr,
            aula_contract::NarrationLanguage::Es => Self::Es,
        }
    }
}

/// The part of a `say` as `aula-stage` has it.
pub(crate) fn say_part(SayPart { text, ipa }: SayPart) -> t::SayPart {
    t::SayPart { text, ipa }
}

/// The WIT form of the parts of a `say`.
fn wit_parts(parts: &[t::SayPart]) -> Vec<SayPart> {
    parts.iter().map(|part| SayPart { text: part.text.clone(), ipa: part.ipa.clone() }).collect()
}
