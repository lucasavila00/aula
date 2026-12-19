//! Conversions between the engine's Rust types and the WIT records.

use aula_diagnostic as d;
use aula_stage::narration as n;
use aula_stage::text as t;
use aula_stage::timeline as tl;

use crate::bindings::aula::engine::types::{
    ChapterText, Diagnostic, Embed, EmbedKind, Frame, Location, Move, Note, ParagraphText, Readers,
    Related, Say, Severity,
};
use crate::bindings::exports::aula::engine::engine as w;
use crate::bindings::exports::aula::engine::engine::{
    ArrowFact, Narration, NarrationCue, NarrationSentence, NarrationWord, PictureFact,
    Rect as BoxRecord, RegionFact, StageFacts, TextFact,
};

/// The WIT form of the readers with a reading for one word.
pub(crate) fn readers_wit(r: &t::Readers) -> Readers {
    let mut out = Readers::empty();
    out.set(Readers::PHONEMES, r.phonemes);
    out.set(Readers::TEXT, r.text);
    out
}

/// The engine's form of the readers with a reading for one word.
pub(crate) fn readers(p: Readers) -> t::Readers {
    t::Readers { phonemes: p.contains(Readers::PHONEMES), text: p.contains(Readers::TEXT) }
}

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

pub(crate) fn location(l: &d::Location) -> Location {
    Location { file: l.file.clone(), line: l.line, col: l.col }
}

pub(crate) fn place(l: &Location) -> d::Location {
    d::Location::new(l.file.clone(), l.line, l.col)
}

/// The line `line` (from 1) of the file text `text`: split on `\n`, a final empty line after
/// the last `\n` is not a line, and a trailing `\r` is dropped. None when there is no such
/// line.
fn source_line(text: &str, line: u32) -> Option<String> {
    if line < 1 {
        return None;
    }
    let mut lines: Vec<&str> = text.split('\n').collect();
    if lines.last() == Some(&"") {
        lines.pop();
    }
    let found = *lines.get((line - 1) as usize)?;
    Some(found.strip_suffix('\r').unwrap_or(found).to_string())
}

/// `d` with its `source` line from the file text `text`, when it has a location and no source
/// yet (`with-source`, and the text of `render-diagnostic`).
pub(crate) fn with_source(mut d: d::Diagnostic, text: &str) -> d::Diagnostic {
    if d.source.is_some() {
        return d;
    }
    let Some(at) = &d.location else { return d };
    let line = at.line;
    if let Some(source) = source_line(text, line) {
        d.source = Some(source);
    }
    d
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

/// The WIT form of a box.
pub(crate) fn wit_box(b: &aula_stage::Bounds) -> BoxRecord {
    BoxRecord { low: (b.low[0], b.low[1]), high: (b.high[0], b.high[1]) }
}

/// The engine form of a WIT box.
pub(crate) fn bounds(b: &BoxRecord) -> aula_stage::Bounds {
    aula_stage::Bounds { low: [b.low.0, b.low.1], high: [b.high.0, b.high.1] }
}

/// The WIT form of the facts of the stage.
pub(crate) fn wit_stage(x: &aula_stage::StageFacts) -> StageFacts {
    let text = |t: &aula_stage::TextFact| TextFact {
        id: t.object.id as u32,
        kind: t.object.kind.to_string(),
        place: location(&t.object.place),
        box_: wit_box(&t.object.bounds),
        chrome: t.object.chrome,
        text: t.text.clone(),
        content: t.content.clone(),
        lines: t.lines.iter().map(wit_box).collect(),
        font_size: t.font_size,
        opacity: t.opacity,
        missing_glyphs: t.missing_glyphs.iter().map(char::to_string).collect(),
        contrast: t.contrast.clone(),
    };
    let region = |r: &aula_stage::RegionFact| RegionFact {
        id: r.object.id as u32,
        kind: r.object.kind.to_string(),
        place: location(&r.object.place),
        box_: wit_box(&r.object.bounds),
        chrome: r.object.chrome,
        opacity: r.opacity,
        in_arrow: r.in_arrow,
    };
    let arrow = |a: &aula_stage::ArrowFact| ArrowFact {
        id: a.object.id as u32,
        kind: a.object.kind.to_string(),
        place: location(&a.object.place),
        box_: wit_box(&a.object.bounds),
        chrome: a.object.chrome,
        start: (a.start[0], a.start[1]),
        end: (a.end[0], a.end[1]),
        opacity: a.opacity,
    };
    let picture = |p: &aula_stage::PictureFact| PictureFact {
        id: p.object.id as u32,
        kind: p.object.kind.to_string(),
        place: location(&p.object.place),
        box_: wit_box(&p.object.bounds),
        chrome: p.object.chrome,
        file: p.file.clone(),
        export_pixels: (p.export_pixels[0], p.export_pixels[1]),
    };
    StageFacts {
        place: location(&x.place),
        moves: x.moves as u32,
        frame: wit_box(&x.frame),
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
        heading_spoken: x.heading_spoken.clone(),
        heading_plain: x.heading_plain.clone(),
        heading_readers: x.heading_readers.iter().map(readers_wit).collect(),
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
                    .map(|s| Say {
                        place: location(&s.place),
                        text: s.text.clone(),
                        spoken: s.spoken.clone(),
                        plain: s.plain.clone(),
                        readers: s.readers.iter().map(readers_wit).collect(),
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
        heading_spoken: x.heading_spoken,
        heading_plain: x.heading_plain,
        heading_readers: x.heading_readers.into_iter().map(readers).collect(),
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
                    .map(|s| t::Say {
                        place: place(&s.place),
                        text: s.text,
                        spoken: s.spoken,
                        plain: s.plain,
                        readers: s.readers.into_iter().map(readers).collect(),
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
        end_frame: x.end_frame.into(),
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
                    .map(|w| n::Word { text: w.text, start_frame: w.start_frame.into() })
                    .collect(),
                spoken: c.spoken.map(|n| n as usize),
                sentences: c
                    .sentences
                    .into_iter()
                    .map(|s| n::Sentence {
                        word: s.word as usize,
                        start_frame: s.start_frame.into(),
                    })
                    .collect(),
            })
            .collect(),
    }
}

/// The WIT form of a narration (its frames are positive and fit in 32 bits).
pub(crate) fn narration_record(x: n::Narration) -> Narration {
    let frame = |f: i64| f as u32;
    Narration {
        sample_rate: x.sample_rate,
        end_frame: frame(x.end_frame),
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
                    .map(|w| NarrationWord { text: w.text, start_frame: frame(w.start_frame) })
                    .collect(),
                spoken: c.spoken.map(|n| n as u32),
                sentences: c
                    .sentences
                    .into_iter()
                    .map(|s| NarrationSentence {
                        word: s.word as u32,
                        start_frame: frame(s.start_frame),
                    })
                    .collect(),
            })
            .collect(),
    }
}

/// The WIT form of the pace of a chapter or of a video, with its derived numbers.
pub(crate) fn pace_record(
    x: &aula_stage::Pace,
) -> crate::bindings::exports::aula::engine::engine::Pace {
    use crate::bindings::exports::aula::engine::engine::{Pace, PaceParagraph, PaceStretch};
    let stretch = |s: &aula_stage::pace::Stretch| PaceStretch {
        seconds: s.seconds,
        at: s.at,
        place: s.place.as_ref().map(location),
    };
    Pace {
        seconds: x.seconds,
        words: x.words as u32,
        words_a_minute: x.words_a_minute(),
        silence: x.silence,
        silence_share: x.silence_share(),
        longest_paragraph: x.longest_paragraph.as_ref().map(|p| PaceParagraph {
            words: p.words as u32,
            seconds: p.seconds,
            place: p.place.as_ref().map(location),
        }),
        longest_silence: x.longest_silence.as_ref().map(stretch),
        longest_still: x.longest_still.as_ref().map(stretch),
        shots: x.shots as u32,
        shot_seconds: x.shot_seconds,
        mean_shot: x.mean_shot(),
        waits: x.waits as u32,
        wait_seconds: x.wait_seconds,
    }
}

/// The engine's pace from its WIT form (the derived numbers are computed again).
pub(crate) fn engine_pace(
    x: &crate::bindings::exports::aula::engine::engine::Pace,
) -> aula_stage::Pace {
    use aula_stage::pace::{Paragraph, Stretch};
    let stretch = |s: &crate::bindings::exports::aula::engine::engine::PaceStretch| Stretch {
        seconds: s.seconds,
        at: s.at,
        place: s.place.as_ref().map(place),
    };
    aula_stage::Pace {
        seconds: x.seconds,
        words: x.words as usize,
        silence: x.silence,
        longest_paragraph: x.longest_paragraph.as_ref().map(|p| Paragraph {
            words: p.words as usize,
            seconds: p.seconds,
            place: p.place.as_ref().map(place),
        }),
        longest_silence: x.longest_silence.as_ref().map(stretch),
        longest_still: x.longest_still.as_ref().map(stretch),
        shots: x.shots as usize,
        shot_seconds: x.shot_seconds,
        waits: x.waits as usize,
        wait_seconds: x.wait_seconds,
    }
}

/// The WIT form of a chapter timeline.
pub(crate) fn timeline_record(x: tl::ChapterTimeline) -> w::DrawnTimeline {
    let u = |v: i64| v as u32;
    w::DrawnTimeline {
        sample_rate: x.clock.rate,
        samples: u(x.samples),
        frames: u(x.frames),
        // The size of every scene of the engine (`Recording::scene`).
        width: aula_mobject::PIXEL_WIDTH,
        height: aula_mobject::PIXEL_HEIGHT,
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
        // The stills of the text of the chapter (`plan::stills::drawn_timeline`).
        card_frame: 0,
        stills: vec![],
        paragraphs: vec![],
    }
}

/// The engine's form of a WIT chapter timeline.
pub(crate) fn timeline(x: w::DrawnTimeline) -> tl::ChapterTimeline {
    let i = i64::from;
    tl::ChapterTimeline {
        clock: aula_stage::Clock { rate: x.sample_rate, fps: aula_stage::chapter::FPS },
        samples: i(x.samples),
        frames: i(x.frames),
        narration: narration(x.narration),
        cues: x
            .cues
            .into_iter()
            .map(|c| tl::CuePlace {
                at: i(c.at),
                samples: i(c.samples),
                pieces: c
                    .pieces
                    .iter()
                    .map(|p| tl::Piece { from: i(p.from), at: i(p.at), samples: i(p.samples) })
                    .collect(),
            })
            .collect(),
        clips: x
            .clips
            .into_iter()
            .map(|c| tl::Clip {
                path: c.path,
                image: c.image,
                kind: engine_kind(c.kind),
                at: i(c.at),
                samples: i(c.samples),
                frame: i(c.frame),
                frames: i(c.frames),
                seconds: c.seconds,
            })
            .collect(),
        moves: x.moves.into_iter().map(i).collect(),
    }
}

/// The WIT form of a time.
pub(crate) fn time(x: tl::Time) -> w::Time {
    w::Time { sample: x.sample as u32, seconds: x.seconds }
}

/// The WIT form of a video timeline.
pub(crate) fn video_record(
    x: tl::Video,
    captions: Vec<Vec<crate::caption::Block>>,
) -> w::TimedVideo {
    w::TimedVideo {
        sample_rate: x.clock.rate,
        end: time(x.end),
        chapters: x
            .chapters
            .into_iter()
            .zip(captions)
            .map(|(c, captions)| w::VideoChapter {
                start: time(c.start),
                end: time(c.end),
                frames: c.frames.into_iter().map(|f| f as u32).collect(),
                cues: c
                    .cues
                    .into_iter()
                    .map(|(start, end)| w::VideoCue { start: time(start), end: time(end) })
                    .collect(),
                clips: c
                    .clips
                    .into_iter()
                    .map(|v| w::VideoClip {
                        path: v.path,
                        image: v.image,
                        kind: kind(v.kind),
                        start: time(v.start),
                        end: time(v.end),
                    })
                    .collect(),
                captions: captions.into_iter().map(caption_record).collect(),
            })
            .collect(),
    }
}

/// The WIT form of a caption block.
fn caption_record(b: crate::caption::Block) -> w::CaptionBlock {
    w::CaptionBlock {
        start: time(b.start),
        end: time(b.end),
        from: b.from,
        to: b.to,
        lines: b.lines,
        words: b
            .words
            .into_iter()
            .map(|(text, start)| w::CaptionWord { text, start: start.map(time) })
            .collect(),
    }
}

/// The engine's form of a WIT caption block.
pub(crate) fn caption_block(b: w::CaptionBlock) -> crate::caption::Block {
    let at = |t: w::Time| tl::Time { sample: i64::from(t.sample), seconds: t.seconds };
    crate::caption::Block {
        start: at(b.start),
        end: at(b.end),
        from: b.from,
        to: b.to,
        lines: b.lines,
        words: b.words.into_iter().map(|w| (w.text, w.start.map(at))).collect(),
    }
}

/// The engine's form of a WIT timed chapter.
pub(crate) fn timed(x: w::ChapterSource) -> tl::Timed {
    match x {
        w::ChapterSource::Drawn(t) => tl::Timed::Drawn(timeline(t)),
        w::ChapterSource::Estimate(n) => tl::Timed::Estimate(narration(n)),
    }
}

impl From<crate::bindings::aula::engine::types::NarrationLanguage>
    for aula_site::catalog::NarrationLanguage
{
    fn from(language: crate::bindings::aula::engine::types::NarrationLanguage) -> Self {
        use crate::bindings::aula::engine::types::NarrationLanguage as Wit;
        match language {
            Wit::En => Self::En,
            Wit::PtBr => Self::PtBr,
            Wit::Es => Self::Es,
        }
    }
}

impl From<aula_site::catalog::NarrationLanguage>
    for crate::bindings::aula::engine::types::NarrationLanguage
{
    fn from(language: aula_site::catalog::NarrationLanguage) -> Self {
        use aula_site::catalog::NarrationLanguage as Site;
        match language {
            Site::En => Self::En,
            Site::PtBr => Self::PtBr,
            Site::Es => Self::Es,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn source_line_splits_like_the_node_host() {
        assert_eq!(source_line("one\n two\r\n", 1).as_deref(), Some("one"));
        assert_eq!(source_line("one\n two\r\n", 2).as_deref(), Some(" two"));
        assert_eq!(source_line("one\n", 2), None);
        assert_eq!(source_line("one", 0), None);
        assert_eq!(source_line("", 1), None);
    }

    #[test]
    fn with_source_fills_only_a_missing_source_at_its_line() {
        let mut d = d::Diagnostic::error("message").at(d::Location::new("file.ts", 2, 0));
        let with = with_source(d.clone(), "one\ntwo\n");
        assert_eq!(with.source.as_deref(), Some("two"));
        d.source = Some("kept".into());
        assert_eq!(with_source(d, "one\ntwo\n").source.as_deref(), Some("kept"));
        let no_place = d::Diagnostic::error("message");
        assert!(with_source(no_place, "one\n").source.is_none());
    }
}
