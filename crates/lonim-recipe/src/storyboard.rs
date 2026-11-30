//! The storyboard of a recipe: the notes its scenes write (Chapter metaphor, paragraph
//! mechanism and labels, `todo` and `show` notes), and the checks of GUIDE.md that run
//! on them and on the narration timings. Every finding names its `scene.js` line. The
//! reviewer decides whether a storyboard is *good*.

use lonim_engine::narration::sample_at;
use lonim_engine::{Diagnostic, ParagraphText, Place, SectionText};

use crate::narration::Narration;

/// The most words of one label.
pub const MAX_LABEL_WORDS: usize = 3;
/// The least seconds between consecutive moves in one cue.
pub const MIN_MOVE_GAP: f64 = lonim_engine::scene::MIN_GAP;
/// Consecutive narration words that make a label an echo.
pub const ECHO_WORDS: usize = 3;
/// Storyboard words that describe a slide, not a picture.
pub const SLIDE_HINTS: &[&str] = &[
    "bullet",
    "caption",
    "text appears",
    "text reads",
    "list of",
    "pill",
    "card with",
    "title card",
    "quote",
    "question mark",
    "stamp",
    "knob",
    "gauge",
    "lever",
    "glows",
    "highlight",
];
/// Label words that say whose view a dashed shape is.
pub const ATTRIBUTION_WORDS: &[&str] = &[
    "view",
    "claim",
    "forecast",
    "estimate",
    "proposed",
    "external",
    "schematic",
    "not measured",
    "expected",
    "alleged",
];

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// A capitalised name with a possessive `'s` ("Smith's", "IMF’s").
fn possessive_name(label: &str) -> bool {
    let chars: Vec<char> = label.chars().collect();
    let run = |c: char| is_word_char(c) || matches!(c, '.' | '&' | '-');
    for start in 0..chars.len() {
        if !chars[start].is_ascii_uppercase() || (start > 0 && is_word_char(chars[start - 1])) {
            continue;
        }
        let mut j = start + 1;
        loop {
            if j + 1 < chars.len()
                && matches!(chars[j], '\'' | '’')
                && chars[j + 1] == 's'
                && chars.get(j + 2).is_none_or(|c| !is_word_char(*c))
            {
                return true;
            }
            if j < chars.len() && run(chars[j]) {
                j += 1;
            } else {
                break;
            }
        }
    }
    false
}

/// True if the label says whose view a dashed shape is ("Smith's view", "IMF forecast").
pub fn is_attribution(label: &str) -> bool {
    let lower = label.to_lowercase();
    ATTRIBUTION_WORDS.iter().any(|w| lower.contains(w)) || possessive_name(label)
}

/// True if a paragraph's notes draw something dashed but none of its labels is an
/// attribution tag.
pub fn unattributed_dashes(p: &ParagraphText) -> bool {
    p.moves.iter().any(|m| m.note.to_lowercase().contains("dashed"))
        && !p.labels.iter().any(|l| is_attribution(l))
}

/// The narration length line `check` prints (4–6 min is a target, not a rule).
pub fn narration_length(seconds: f64) -> String {
    format!("Narration: {:.1} min ({:.0} s)", seconds / 60.0, seconds)
}

/// The lowercase words of `text`: runs of `[a-z0-9$%]`.
pub fn words(text: &str) -> Vec<String> {
    let lower = text.to_lowercase();
    lower
        .split(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit() || c == '$' || c == '%'))
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect()
}

/// True if the label repeats [`ECHO_WORDS`] or more consecutive words of the narration.
pub fn echoes(label: &str, narration: &str) -> bool {
    let tokens = words(label);
    let spoken = words(narration).join(" ");
    tokens.windows(ECHO_WORDS).any(|w| spoken.contains(&w.join(" ")))
}

/// A string as Python's `repr` writes it, as the check messages always have.
pub fn repr(text: &str) -> String {
    let quote = if text.contains('\'') && !text.contains('"') { '"' } else { '\'' };
    let mut out = String::from(quote);
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c == quote => {
                out.push('\\');
                out.push(c);
            }
            c => out.push(c),
        }
    }
    out.push(quote);
    out
}

/// The section storyboards as one text for review: the recipe header, then per section
/// its heading and metaphor, and per paragraph its mechanism, labels and moves, each
/// with its `scene.js` line and the first words of the `say` it starts on.
pub fn view(header: &str, texts: &[SectionText]) -> String {
    let mut out = header.trim_end().to_string() + "\n";
    for (n, t) in texts.iter().enumerate() {
        let at = t.place.as_ref().map(|p| p.to_string()).unwrap_or_default();
        out += &format!("\n## Section {}: {}\n{at}\nMetaphor: {}\n", n + 1, t.heading, t.metaphor);
        for p in &t.paragraphs {
            let at = p.place.as_ref().map(|p| p.to_string()).unwrap_or_default();
            out += &format!(
                "\n### {at}\nMechanism: {}\nLabels: {}\n",
                p.mechanism,
                p.labels.join(", ")
            );
            for m in &p.moves {
                let word = m.say.map(|k| head(&p.says[k].text, 40)).unwrap_or_default();
                let state = if m.done { "show" } else { "todo" };
                out += &format!("- line {} {state} \"{word}…\": {}\n", m.place.line, m.note);
            }
        }
    }
    out
}

/// Seconds after the section start of each move of paragraph `p` (cue `cue` of the
/// section `index`), from the narration word times or the estimate.
fn move_times(narration: &Narration, index: usize, cue: usize, p: &ParagraphText) -> Vec<f64> {
    let cues = narration.section_cues(index);
    let start = narration.sections[index].start_frame;
    let Some(item) = cues.get(cue) else { return vec![] };
    let engine = item.engine();
    p.moves
        .iter()
        .map(|m| (sample_at(&engine, p.move_start(m)) - start) as f64 / narration.sample_rate)
        .collect()
}

/// The timeline of section `index`: each `say` and move with its `scene.js` line and
/// its second after the section start.
pub fn timeline(narration: &Narration, index: usize, text: &SectionText) -> Vec<String> {
    let rate = narration.sample_rate;
    let start = narration.sections[index].start_frame;
    let cues = narration.section_cues(index);
    let mut out = vec![format!("{} ({:.1} s)", text.heading, narration.section_seconds(index))];
    for (n, p) in text.paragraphs.iter().enumerate() {
        let Some(cue) = cues.get(n + 1) else { break };
        let engine = cue.engine();
        let at = |char: usize| (sample_at(&engine, char) - start) as f64 / rate;
        let line = p.place.as_ref().map_or(0, |p| p.line);
        out.push(format!(
            "{line:>5} {:6.1}s paragraph",
            (cue.speech_start() - start) as f64 / rate
        ));
        for (k, say) in p.says.iter().enumerate() {
            out.push(format!(
                "{:>5} {:6.1}s   say  {}",
                say.place.line,
                at(p.say_start(k)),
                say.text
            ));
            for m in p.moves.iter().filter(|m| m.say == Some(k)) {
                let state = if m.done { "show" } else { "todo" };
                out.push(format!(
                    "{:>5} {:6.1}s   {state} {}",
                    m.place.line,
                    at(p.say_start(k)),
                    m.note
                ));
            }
        }
    }
    out
}

/// The findings of the GUIDE.md rules on the scene texts of a recipe (sections 1 on)
/// against `narration` (the real one or the estimate), each at its scene line
/// (`W-CHECK-*`). Sources are opaque strings: the check never resolves them.
pub fn check(texts: &[SectionText], narration: &Narration) -> Vec<Diagnostic> {
    let mut problems = Vec::new();
    let mut push = |code: &str, at: &Option<Place>, message: String, hint: &str| {
        let d = Diagnostic::warning(code, message).at_opt(at.clone());
        problems.push(if hint.is_empty() { d } else { d.hint(hint) });
    };
    for (n, t) in texts.iter().enumerate() {
        let index = n + 1;
        if t.metaphor.trim().is_empty() {
            push(
                "W-CHECK-NO-METAPHOR",
                &t.place,
                "s.chapter: no metaphor".into(),
                "name the one recurring picture of the section",
            );
        }
        if index >= narration.sections.len()
            || narration.section_cues(index).len() != t.paragraphs.len() + 1
        {
            push(
                "W-CHECK-NARRATION-STALE",
                &t.place,
                "the narration is out of date".into(),
                "run `lonim narrate <recipe>` again",
            );
            continue;
        }
        let spoken: Vec<String> = t.paragraphs.iter().map(ParagraphText::text).collect();
        let spoken = spoken.join(" ");
        for (k, p) in t.paragraphs.iter().enumerate() {
            let at = &p.place;
            if p.mechanism.trim().is_empty() {
                push(
                    "W-CHECK-NO-MECHANISM",
                    at,
                    "s.paragraph: no mechanism".into(),
                    "say in one sentence what the viewer must understand",
                );
            }
            if p.moves.is_empty() {
                push(
                    "W-CHECK-NO-MOVE",
                    at,
                    "the paragraph has no move".into(),
                    "add an s.todo(\"…\") with what changes on screen",
                );
            }
            if p.sources.is_empty() {
                push(
                    "W-CHECK-NO-SOURCES",
                    at,
                    "s.paragraph: no sources".into(),
                    "give the repository paths of the files that support it, or [\"recap\"]",
                );
            }
            if unattributed_dashes(p) {
                push(
                    "W-CHECK-UNATTRIBUTED-DASHES",
                    at,
                    "dashed shape without an attribution label (whose view?)".into(),
                    "add a label such as \"Smith's view\" or \"IMF forecast\"",
                );
            }
            for label in &p.labels {
                if label.split_whitespace().count() > MAX_LABEL_WORDS {
                    push(
                        "W-CHECK-LONG-LABEL",
                        at,
                        format!("label over {MAX_LABEL_WORDS} words: {}", repr(label)),
                        "",
                    );
                }
                if echoes(label, &spoken) {
                    push(
                        "W-CHECK-LABEL-ECHO",
                        at,
                        format!("label repeats the narration: {}", repr(label)),
                        "a label names a thing; it does not repeat the words spoken",
                    );
                }
            }
            for m in &p.moves {
                let note = m.note.to_lowercase();
                for hint in SLIDE_HINTS {
                    if note.contains(hint) {
                        push(
                            "W-CHECK-SLIDE-PATTERN",
                            &Some(m.place.clone()),
                            format!("slide pattern ({}) — show it, don't write it", repr(hint)),
                            "",
                        );
                    }
                }
            }
            let times = move_times(narration, index, k + 1, p);
            for (pair, m) in times.windows(2).zip(p.moves.iter().skip(1)) {
                let gap = pair[1] - pair[0];
                if gap < MIN_MOVE_GAP {
                    push(
                        "W-CHECK-MOVE-GAP",
                        &Some(m.place.clone()),
                        format!("only {gap:.1}s after the move before (min {MIN_MOVE_GAP}s)"),
                        "merge into one move or start it on a later say",
                    );
                }
            }
        }
    }
    let last = texts.last().and_then(|t| t.paragraphs.last());
    if !last.is_some_and(|p| p.sources == ["recap"]) {
        let at = last.and_then(|p| p.place.clone());
        push(
            "W-CHECK-NO-RECAP",
            &at,
            "the video must end with a recap paragraph (sources: [\"recap\"])".into(),
            "see GUIDE.md, Recap",
        );
    }
    problems
}

fn head(text: &str, n: usize) -> String {
    text.chars().take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use lonim_engine::{Move, Say};

    fn at() -> Place {
        Place::new("scene.js", 7, 3)
    }

    fn paragraph(says: &[&str], moves: &[(usize, &str)], sources: &[&str]) -> ParagraphText {
        ParagraphText {
            place: Some(at()),
            sources: sources.iter().map(|s| s.to_string()).collect(),
            mechanism: "a deposit grows both sides.".into(),
            labels: vec!["cash".into(), "deposits".into()],
            says: says.iter().map(|t| Say { place: at(), text: t.to_string() }).collect(),
            moves: moves
                .iter()
                .map(|(k, note)| Move {
                    place: at(),
                    note: note.to_string(),
                    done: false,
                    say: Some(*k),
                })
                .collect(),
        }
    }

    fn section(paragraphs: Vec<ParagraphText>) -> SectionText {
        SectionText {
            place: Some(at()),
            heading: "Funding".into(),
            metaphor: "the sheet".into(),
            paragraphs,
        }
    }

    fn estimate(texts: &[SectionText]) -> Narration {
        let mut blocks = vec![crate::narration::Spoken {
            text: "T.".into(),
            heading: true,
            heading_level: 1,
            kind: "title".into(),
        }];
        for t in texts {
            blocks.push(crate::narration::Spoken {
                text: t.heading.clone(),
                heading: true,
                heading_level: 2,
                kind: "heading".into(),
            });
            for p in &t.paragraphs {
                blocks.push(crate::narration::Spoken {
                    text: p.text(),
                    heading: false,
                    heading_level: 0,
                    kind: "paragraph".into(),
                });
            }
        }
        Narration::estimate(blocks)
    }

    #[test]
    fn a_clean_section_passes() {
        let texts = [section(vec![
            paragraph(
                &[
                    "A new deposit adds cash",
                    "and adds the same to what the bank owes, so equity stays.",
                ],
                &[(0, "cash grows"), (1, "deposits grow")],
                &["Cargo.toml"],
            ),
            paragraph(&["So equity stays."], &[(0, "the cap holds")], &["recap"]),
        ])];
        assert_eq!(
            check(&texts, &estimate(&texts)),
            Vec::<Diagnostic>::new()
        );
    }

    #[test]
    fn moves_too_close_sources_and_recap() {
        let texts = [section(vec![paragraph(
            &["A deposit", "adds cash."],
            &[(0, "cash grows"), (1, "a dashed slab")],
            &["nowhere.md"],
        )])];
        let problems = check(&texts, &estimate(&texts));
        let codes: Vec<&str> = problems.iter().map(|p| p.code.as_str()).collect();
        for want in [
            "W-CHECK-MOVE-GAP",
            "W-CHECK-NO-RECAP",
            "W-CHECK-UNATTRIBUTED-DASHES",
        ] {
            assert!(codes.contains(&want), "{want}: {codes:?}");
        }
    }

    #[test]
    fn echo_detects_repeated_narration() {
        let narration =
            "Higher deposit rates can also squeeze margins on existing fixed-rate loans.";
        assert!(echoes("existing fixed-rate loans", narration));
        assert!(!echoes("deposit rate", narration));
    }

    #[test]
    fn attribution_labels() {
        for label in
            ["Smith's view", "IMF’s", "expected forecast", "schematic units", "alleged fraud"]
        {
            assert!(is_attribution(label), "{label}");
        }
        assert!(!is_attribution("deposits"));
    }

    #[test]
    fn narration_length_is_printed_not_judged() {
        assert_eq!(narration_length(363.0), "Narration: 6.0 min (363 s)");
    }

    #[test]
    fn repr_quotes_as_python() {
        assert_eq!(repr("a b"), "'a b'");
        assert_eq!(repr("Ann's"), "\"Ann's\"");
    }
}
