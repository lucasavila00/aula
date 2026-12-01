//! The narration script (what `aula render` and the web app speak: the title, then each
//! chapter's heading and paragraphs) and the narration JSON (the cues and chapters of a
//! narration, as the commands read them), or an estimate from the script when it is not
//! narrated.

use aula_engine::ChapterText;
use serde::{Deserialize, Serialize};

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
    /// paragraph, none after the last cue. The chapter card docks in the pause after its
    /// heading, before the first word.
    pub pause: f64,
}

impl Line {
    fn new(text: String, kind: Kind, place: Option<String>) -> Line {
        let (lead_in, pause) = match kind {
            Kind::Title => (0.8, 1.7),
            Kind::Heading => (1.4, 1.1),
            Kind::Paragraph => (0.0, 0.25),
        };
        Line { text, kind, place, lead_in, pause }
    }
}

/// Ends a heading that has no final mark with a period, as it is spoken.
fn with_stop(text: &str) -> String {
    let text = text.trim();
    if text.ends_with(['.', '!', '?']) { text.to_string() } else { format!("{text}.") }
}

/// The narration script of a project: the title, then for each chapter its heading and the
/// text of each paragraph.
pub fn script(title: &str, texts: &[ChapterText]) -> Vec<Line> {
    let mut lines = vec![Line::new(with_stop(title), Kind::Title, None)];
    for t in texts {
        let place = |p: &Option<aula_engine::Place>| p.as_ref().map(ToString::to_string);
        lines.push(Line::new(with_stop(&t.heading), Kind::Heading, place(&t.place)));
        for p in &t.paragraphs {
            lines.push(Line::new(p.text(), Kind::Paragraph, place(&p.place)));
        }
    }
    if let Some(last) = lines.last_mut() {
        last.pause = 0.0;
    }
    lines
}

/// One spoken word of a cue.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Word {
    /// The word as written.
    pub text: String,
    /// Character index of the word in the cue text.
    pub char: usize,
    /// Audio sample where the word starts.
    pub start_frame: i64,
}

/// One narration cue: the title, a chapter heading or a paragraph.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Cue {
    /// The spoken text.
    pub text: String,
    /// First audio sample of the cue (with its lead-in pause).
    pub start_frame: i64,
    /// Where speech starts, if after `start_frame`.
    #[serde(default)]
    pub speech_start_frame: Option<i64>,
    /// Where speech ends.
    pub end_frame: i64,
    /// Word timings.
    #[serde(default)]
    pub words: Option<Vec<Word>>,
}

impl Cue {
    /// Where speech starts.
    pub(crate) fn speech_start(&self) -> i64 {
        self.speech_start_frame.unwrap_or(self.start_frame)
    }

    /// The cue as the engine's clock reads it.
    pub fn engine(&self) -> aula_engine::narration::Cue {
        aula_engine::narration::Cue {
            text: self.text.clone(),
            start_frame: self.start_frame,
            speech_start_frame: self.speech_start_frame,
            end_frame: self.end_frame,
            words: self.words.as_ref().map(|words| {
                words
                    .iter()
                    .map(|w| aula_engine::narration::Word {
                        text: w.text.clone(),
                        char: w.char,
                        start_frame: w.start_frame,
                    })
                    .collect()
            }),
        }
    }
}

/// One chapter: its heading cue and its paragraph cues. Chapter 0 is the title card.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Chapter {
    /// The heading without its final punctuation.
    #[serde(default)]
    pub(crate) title: String,
    /// Index of its first cue.
    pub(crate) first_cue: usize,
    /// First audio sample.
    #[serde(default)]
    pub(crate) start_frame: i64,
    /// Last audio sample (exclusive).
    #[serde(default)]
    pub(crate) end_frame: i64,
}

/// A narration, or its estimate.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Narration {
    /// Audio samples per second.
    pub(crate) sample_rate: f64,
    /// The length of the audio.
    pub(crate) duration_seconds: f64,
    /// All cues.
    pub(crate) cues: Vec<Cue>,
    /// All chapters.
    pub chapters: Vec<Chapter>,
    /// True for an estimate from the script text.
    #[serde(default)]
    pub(crate) estimated: bool,
}

/// Characters per second of Kokoro bf_emma at speed 1.0, measured on two narrations.
pub(crate) const CHARS_PER_SECOND: f64 = 17.4;
/// Frames per second of the estimated timeline.
pub(crate) const ESTIMATE_RATE: f64 = 100.0;

impl Narration {
    /// Parses the narration JSON.
    pub fn parse(json: &str) -> Result<Narration, serde_json::Error> {
        serde_json::from_str(json)
    }

    /// Timings estimated from the narration script, without running Kokoro. Lead-ins,
    /// the pauses after each cue and heading speed follow the narration. Good enough for `check` and `timeline`; the
    /// real narration replaces it when the video is built.
    pub fn estimate(lines: &[Line]) -> Narration {
        let (mut cues, mut chapters, mut frame) = (Vec::new(), Vec::<Chapter>::new(), 0.0f64);
        for (index, line) in lines.iter().enumerate() {
            let heading = line.kind != Kind::Paragraph;
            if heading || chapters.is_empty() {
                chapters.push(Chapter {
                    title: line.text.trim_end_matches(['.', '!', '?']).to_string(),
                    first_cue: index,
                    start_frame: 0,
                    end_frame: 0,
                });
            }
            // As in the narration, a cue starts before its lead-in: the title's lead-in opens
            // the title chapter, and a heading's lead-in opens its chapter.
            let start = frame;
            frame += line.lead_in;
            let speech = frame;
            let speed = if heading { 0.9 } else { 1.0 };
            frame += line.text.chars().count() as f64 / CHARS_PER_SECOND / speed;
            let at = |seconds: f64| (seconds * ESTIMATE_RATE).round_ties_even() as i64;
            cues.push(Cue {
                text: line.text.clone(),
                start_frame: at(start),
                speech_start_frame: Some(at(speech)),
                end_frame: at(frame),
                words: None,
            });
            frame += line.pause;
        }
        let starts: Vec<i64> = chapters.iter().map(|s| cues[s.first_cue].start_frame).collect();
        // As in the narration, the last chapter ends with the audio, after the last pause.
        let end = (frame * ESTIMATE_RATE).round_ties_even() as i64;
        for (i, chapter) in chapters.iter_mut().enumerate() {
            chapter.start_frame = starts[i];
            chapter.end_frame = starts.get(i + 1).copied().unwrap_or(end);
        }
        Narration {
            sample_rate: ESTIMATE_RATE,
            duration_seconds: frame,
            cues,
            chapters,
            estimated: true,
        }
    }

    /// The cues of chapter `index`.
    pub(crate) fn chapter_cues(&self, index: usize) -> &[Cue] {
        let first = self.chapters[index].first_cue;
        let stop = self.chapters.get(index + 1).map_or(self.cues.len(), |s| s.first_cue);
        &self.cues[first..stop]
    }

    /// The audio seconds of chapter `index`.
    pub(crate) fn chapter_seconds(&self, index: usize) -> f64 {
        let s = &self.chapters[index];
        (s.end_frame - s.start_frame) as f64 / self.sample_rate
    }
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
        let lines = script("Lines!", &[text]);
        let texts: Vec<&str> = lines.iter().map(|l| l.text.as_str()).collect();
        assert_eq!(texts, ["Lines!", "A line.", "A line ends there. It then restarts."]);
        assert_eq!(lines[2].kind, Kind::Paragraph);
        assert_eq!(lines[1].place.as_deref(), Some("a.ts:4"));
        assert_eq!(lines[0].place, None);
    }

    #[test]
    fn the_estimate_follows_the_lead_ins_and_heading_speed() {
        let n = Narration::estimate(&[
            line("Title.", Kind::Title),
            line("A line.", Kind::Paragraph),
            line("Next.", Kind::Heading),
        ]);
        assert!(n.estimated);
        assert_eq!(n.chapters.len(), 2);
        assert_eq!(n.chapters[0].title, "Title");
        assert_eq!(n.chapters[1].first_cue, 2);
        // 0.8 s lead-in, then 6 characters at 17.4 × 0.9 per second.
        assert_eq!(n.cues[0].start_frame, 0);
        assert_eq!(n.cues[0].speech_start(), 80);
        assert_eq!(n.cues[0].end_frame, ((0.8 + 6.0 / 17.4 / 0.9) * 100.0f64).round() as i64);
        assert_eq!(n.chapter_cues(0).len(), 2);
        assert_eq!(n.chapters[0].end_frame, n.chapters[1].start_frame);
    }

    // The chapter videos of a preview cover the whole estimate: the title's lead-in is in the
    // title chapter and each heading's lead-in in its chapter (#193).
    #[test]
    fn the_chapters_cover_the_whole_estimate() {
        let n = Narration::estimate(&[
            line("Title.", Kind::Title),
            line("A heading.", Kind::Heading),
            line("A paragraph of words.", Kind::Paragraph),
            line("Another heading.", Kind::Heading),
            line("The last paragraph.", Kind::Paragraph),
        ]);
        assert_eq!(n.chapters[0].start_frame, 0);
        for pair in n.chapters.windows(2) {
            assert_eq!(pair[0].end_frame, pair[1].start_frame);
        }
        // The heading's lead-in opens its chapter.
        assert_eq!(n.chapters[1].start_frame, n.cues[1].start_frame);
        assert_eq!(n.cues[1].speech_start() - n.cues[1].start_frame, 140);
        let fps = 5.0;
        let frames = |sample: i64| (sample as f64 / n.sample_rate * fps).round_ties_even() as i64;
        let video: i64 =
            n.chapters.iter().map(|c| frames(c.end_frame) - frames(c.start_frame)).sum();
        let video = video as f64 / fps;
        assert!((video - n.duration_seconds).abs() <= 1.0 / fps, "{video} {}", n.duration_seconds);
    }
}
