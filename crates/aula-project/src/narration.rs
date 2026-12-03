//! The narration script (what the web app speaks: the title card, then each chapter's heading
//! and paragraphs), the narration of a chapter from what the narrator spoke, and its estimate
//! from the script when it is not narrated.

use aula_engine::ChapterText;
use aula_engine::narration::{Cue, Narration, Word};

/// What a cue of the narration script is: it sets the speed and the pauses.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// The project title (the title card).
    Title,
    /// A chapter heading.
    Heading,
    /// A paragraph: its `say` texts joined with one space.
    Paragraph,
}

/// One cue of the narration script.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    /// The spoken text.
    pub text: String,
    /// What it is.
    pub kind: Kind,
    /// The chapter line of its `header` or `paragraph` row (`file:line`), none for the title.
    pub place: Option<String>,
    /// Seconds of silence before it: 0.8 before the title, 1.4 before a heading.
    pub lead_in: f64,
    /// Seconds of silence after it: 1.7 after the title, 1.1 after a heading, 0.25 after a
    /// paragraph, none after the last cue of the video. The chapter card docks in the pause
    /// after its heading, before the first word.
    pub pause: f64,
    /// The speed of the narrator: 0.9 for the title and the headings, 1.0 for a paragraph.
    pub speed: f64,
}

impl Line {
    fn new(text: String, kind: Kind, place: Option<String>) -> Line {
        let (lead_in, pause, speed) = match kind {
            Kind::Title => (0.8, 1.7, 0.9),
            Kind::Heading => (1.4, 1.1, 0.9),
            Kind::Paragraph => (0.0, 0.25, 1.0),
        };
        Line { text, kind, place, lead_in, pause, speed }
    }
}

/// Ends a heading that has no final mark with a period, as it is spoken.
fn with_stop(text: &str) -> String {
    let text = text.trim();
    if text.ends_with(['.', '!', '?']) { text.to_string() } else { format!("{text}.") }
}

/// The narration script of a project, one list of cues for each chapter: the title card (the
/// title), then each chapter (its heading and the text of each paragraph).
pub fn script(title: &str, texts: &[ChapterText]) -> Vec<Vec<Line>> {
    let mut chapters = vec![vec![Line::new(with_stop(title), Kind::Title, None)]];
    for t in texts {
        let place = |p: &Option<aula_engine::Place>| p.as_ref().map(ToString::to_string);
        let mut lines = vec![Line::new(with_stop(&t.heading), Kind::Heading, place(&t.place))];
        for p in &t.paragraphs {
            lines.push(Line::new(p.text(), Kind::Paragraph, place(&p.place)));
        }
        chapters.push(lines);
    }
    if let Some(last) = chapters.last_mut().and_then(|c| c.last_mut()) {
        last.pause = 0.0;
    }
    chapters
}

/// One word that the narrator spoke.
#[derive(Clone, Debug)]
pub struct SpokenWord {
    /// The word as written.
    pub text: String,
    /// Index of the word in the cue text, in Unicode characters (code points, as `chars()`
    /// counts them), not bytes or UTF-16 units.
    pub char: usize,
    /// Seconds from the start of the speech.
    pub start: f64,
}

/// What the narrator spoke for one cue: the length of the speech and its words.
#[derive(Clone, Debug)]
pub struct Spoken {
    /// Audio samples of the speech, with no silence around it.
    pub samples: i64,
    /// The words, none in an estimate.
    pub words: Vec<SpokenWord>,
}

/// The narration of a chapter from its script `lines` and the speech of each line (`spoken[i]`
/// speaks `lines[i]`; the caller gives as many). Each cue is its lead-in, its speech and its
/// pause, one after the other from sample 0; the audio ends after the pause of the last cue. The caller puts the samples of each speech at its `speech_start_frame`.
pub fn narration(lines: &[Line], spoken: &[Spoken], sample_rate: f64) -> Narration {
    let mut at = 0i64;
    let mut cues = Vec::new();
    for (line, speech) in lines.iter().zip(spoken) {
        let speech_start = at + (line.lead_in * sample_rate).round() as i64;
        let end = speech_start + speech.samples;
        let words = speech
            .words
            .iter()
            .map(|w| Word {
                text: w.text.clone(),
                char: w.char,
                start_frame: speech_start + (w.start * sample_rate).round() as i64,
            })
            .collect();
        cues.push(Cue {
            text: line.text.clone(),
            start_frame: at,
            speech_start_frame: speech_start,
            end_frame: end,
            words,
        });
        at = end + (line.pause * sample_rate).floor() as i64;
    }
    Narration { sample_rate, end_frame: at, cues }
}

/// Characters per second of the aula-voice narrator at speed 1.0: its clock (`time`) on the 73
/// paragraphs of `projects/` (15,402 characters in 921 seconds; the paragraphs of `examples/`
/// give the same rate).
pub(crate) const CHARS_PER_SECOND: f64 = 16.7;
/// Audio samples per second of the estimate.
pub(crate) const ESTIMATE_RATE: f64 = 100.0;

/// The narration of a chapter estimated from its script `lines`, without running the narrator:
/// each cue speaks [`CHARS_PER_SECOND`] at its speed, with no word times. The web app uses it for
/// the length of a chapter until the chapter is narrated; the tests use it as a fixed clock.
pub fn estimate(lines: &[Line]) -> Narration {
    let spoken: Vec<Spoken> = lines
        .iter()
        .map(|line| {
            let seconds = line.text.chars().count() as f64 / CHARS_PER_SECOND / line.speed;
            Spoken { samples: (seconds * ESTIMATE_RATE).round() as i64, words: vec![] }
        })
        .collect();
    narration(lines, &spoken, ESTIMATE_RATE)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, kind: Kind) -> Line {
        Line::new(text.into(), kind, None)
    }

    #[test]
    fn the_script_is_the_title_then_each_heading_and_paragraph() {
        use aula_engine::{ParagraphText, Place, Say};
        let at = Place::new("a.ts", 4, 3);
        let says = ["A line ends there.", "It then restarts."]
            .map(|t| Say { place: at.clone(), text: t.into() })
            .to_vec();
        let text = ChapterText {
            place: Some(at.clone()),
            heading: "A line".into(),
            metaphor: String::new(),
            paragraphs: vec![ParagraphText { place: Some(at), notes: vec![], says, moves: vec![] }],
        };
        let chapters = script("Lines!", &[text]);
        let texts: Vec<Vec<&str>> =
            chapters.iter().map(|c| c.iter().map(|l| l.text.as_str()).collect()).collect();
        assert_eq!(
            texts,
            [vec!["Lines!"], vec!["A line.", "A line ends there. It then restarts."]]
        );
        assert_eq!(chapters[1][1].kind, Kind::Paragraph);
        assert_eq!(chapters[1][0].place.as_deref(), Some("a.ts:4"));
        assert_eq!(chapters[0][0].place, None);
        assert_eq!(chapters[0][0].pause, 1.7);
        assert_eq!(chapters[1][1].pause, 0.0);
    }

    #[test]
    fn the_estimate_follows_the_lead_ins_and_heading_speed() {
        let n = estimate(&[line("Next.", Kind::Heading), line("A line.", Kind::Paragraph)]);
        // 1.4 s lead-in, then 5 characters at 16.7 × 0.9 per second, then a 1.1 s pause.
        assert_eq!(n.cues[0].start_frame, 0);
        assert_eq!(n.cues[0].speech_start_frame, 140);
        assert_eq!(n.cues[0].end_frame, 140 + (5.0 / 16.7 / 0.9 * 100.0f64).round() as i64);
        assert_eq!(n.cues[1].start_frame, n.cues[0].end_frame + 110);
        assert_eq!(n.end_frame, n.cues[1].end_frame + 25);
    }

    #[test]
    fn a_narration_puts_each_speech_after_its_lead_in() {
        let lines = [line("Next.", Kind::Heading), line("A line.", Kind::Paragraph)];
        let word = |text: &str, char, start| SpokenWord { text: text.into(), char, start };
        let spoken = [
            Spoken { samples: 1000, words: vec![word("Next", 0, 0.0)] },
            Spoken { samples: 2000, words: vec![word("A", 0, 0.0), word("line", 2, 0.5)] },
        ];
        let n = narration(&lines, &spoken, 1000.0);
        let starts: Vec<(i64, i64, i64)> =
            n.cues.iter().map(|c| (c.start_frame, c.speech_start_frame, c.end_frame)).collect();
        assert_eq!(starts, [(0, 1400, 2400), (3500, 3500, 5500)]);
        assert_eq!(n.cues[1].words[1].start_frame, 4000);
        assert_eq!(n.end_frame, 5750);
        // A prefix is the start of the whole narration.
        let prefix = narration(&lines, &spoken[..1], 1000.0);
        assert_eq!(prefix.cues.len(), 1);
        assert_eq!(prefix.end_frame, 3500);
    }
}
