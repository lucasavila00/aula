//! The narration script (what `narrate.py` speaks: the title, then each chapter's
//! heading and paragraphs) and `narration.meta.json` (the cues and chapters of a
//! narration, as the commands read them), or an estimate from the script when it is not
//! narrated yet.

use lonim_engine::ChapterText;
use serde::{Deserialize, Serialize};

/// What a cue of the narration script is: it sets the speed and the pauses.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// The video title (the title card).
    Title,
    /// A chapter heading.
    Heading,
    /// A paragraph: its `say` texts joined with one space.
    Paragraph,
}

/// One cue of the narration script.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Line {
    /// The spoken text.
    pub text: String,
    /// What it is.
    pub kind: Kind,
    /// The chapter line of its `header` or `paragraph` row (`file:line`), none for the title.
    pub place: Option<String>,
}

/// Ends a heading that has no final mark with a period, as it is spoken.
fn with_stop(text: &str) -> String {
    let text = text.trim();
    if text.ends_with(['.', '!', '?']) { text.to_string() } else { format!("{text}.") }
}

/// The narration script of a video: the title, then for each chapter its heading and the
/// text of each paragraph.
pub fn script(title: &str, texts: &[ChapterText]) -> Vec<Line> {
    let mut lines = vec![Line { text: with_stop(title), kind: Kind::Title, place: None }];
    for t in texts {
        let place = |p: &Option<lonim_engine::Place>| p.as_ref().map(ToString::to_string);
        lines.push(Line {
            text: with_stop(&t.heading),
            kind: Kind::Heading,
            place: place(&t.place),
        });
        for p in &t.paragraphs {
            lines.push(Line { text: p.text(), kind: Kind::Paragraph, place: place(&p.place) });
        }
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
    pub fn speech_start(&self) -> i64 {
        self.speech_start_frame.unwrap_or(self.start_frame)
    }

    /// The cue as the engine's clock reads it.
    pub fn engine(&self) -> lonim_engine::narration::Cue {
        lonim_engine::narration::Cue {
            text: self.text.clone(),
            start_frame: self.start_frame,
            speech_start_frame: self.speech_start_frame,
            end_frame: self.end_frame,
            words: self.words.as_ref().map(|words| {
                words
                    .iter()
                    .map(|w| lonim_engine::narration::Word {
                        text: w.text.clone(),
                        char: w.char,
                        start_frame: w.start_frame,
                    })
                    .collect()
            }),
        }
    }
}

/// One chapter: a `#` or `##` heading and its cues.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Chapter {
    /// The heading without its final punctuation.
    #[serde(default)]
    pub title: String,
    /// Index of its first cue.
    pub first_cue: usize,
    /// First audio sample.
    #[serde(default)]
    pub start_frame: i64,
    /// Last audio sample (exclusive).
    #[serde(default)]
    pub end_frame: i64,
}

/// A narration, or its estimate.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Narration {
    /// Audio samples per second.
    pub sample_rate: f64,
    /// The length of the audio.
    pub duration_seconds: f64,
    /// All cues.
    pub cues: Vec<Cue>,
    /// All chapters.
    pub chapters: Vec<Chapter>,
    /// True for an estimate from the script text.
    #[serde(default)]
    pub estimated: bool,
}

/// Characters per second of Kokoro bf_emma at speed 1.0, measured on two narrations.
pub const CHARS_PER_SECOND: f64 = 17.4;
/// Frames per second of the estimated timeline.
pub const ESTIMATE_RATE: f64 = 100.0;

impl Narration {
    /// Parses the JSON of `narration.meta.json`.
    pub fn parse(json: &str) -> Result<Narration, serde_json::Error> {
        serde_json::from_str(json)
    }

    /// Timings estimated from the narration script, without running Kokoro. Lead-ins,
    /// the pauses after each cue and heading speed follow the narration. Good enough for `check` and `cues`; the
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
            frame += match line.kind {
                Kind::Title => 0.8,
                Kind::Heading => 1.4,
                Kind::Paragraph => 0.0,
            };
            let start = frame;
            let speed = if heading { 0.9 } else { 1.0 };
            frame += line.text.chars().count() as f64 / CHARS_PER_SECOND / speed;
            cues.push(Cue {
                text: line.text.clone(),
                start_frame: (start * ESTIMATE_RATE).round_ties_even() as i64,
                speech_start_frame: None,
                end_frame: (frame * ESTIMATE_RATE).round_ties_even() as i64,
                words: None,
            });
            if index + 1 < lines.len() {
                frame += match line.kind {
                    Kind::Title => 1.7,
                    Kind::Heading => 1.1,
                    Kind::Paragraph => 0.25,
                };
            }
        }
        let starts: Vec<i64> = chapters.iter().map(|s| cues[s.first_cue].start_frame).collect();
        let end = cues.last().map_or(0, |c| c.end_frame);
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
    pub fn chapter_cues(&self, index: usize) -> &[Cue] {
        let first = self.chapters[index].first_cue;
        let stop = self.chapters.get(index + 1).map_or(self.cues.len(), |s| s.first_cue);
        &self.cues[first..stop]
    }

    /// The audio seconds of chapter `index`.
    pub fn chapter_seconds(&self, index: usize) -> f64 {
        let s = &self.chapters[index];
        (s.end_frame - s.start_frame) as f64 / self.sample_rate
    }
}

/// `[(seconds after the cue's speech starts, word)]` from the narration word timings.
pub fn word_times(cue: &Cue, rate: f64) -> Vec<(f64, String)> {
    let start = cue.speech_start();
    cue.words
        .iter()
        .flatten()
        .map(|w| ((w.start_frame - start) as f64 / rate, w.text.clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, kind: Kind) -> Line {
        Line { text: text.into(), kind, place: None }
    }

    #[test]
    fn the_script_is_the_title_then_each_heading_and_paragraph() {
        use lonim_engine::{ParagraphText, Place, Say};
        let at = Place::new("a.ts", 4, 3);
        let says = ["A line ends there.", "It then restarts."]
            .map(|t| Say { place: at.clone(), text: t.into() })
            .to_vec();
        let text = ChapterText {
            place: Some(at.clone()),
            heading: "A line".into(),
            metaphor: String::new(),
            paragraphs: vec![ParagraphText { place: Some(at), says, moves: vec![] }],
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
        assert_eq!(n.cues[0].start_frame, 80);
        assert_eq!(n.cues[0].end_frame, ((0.8 + 6.0 / 17.4 / 0.9) * 100.0f64).round() as i64);
        assert_eq!(n.chapter_cues(0).len(), 2);
        assert_eq!(n.chapters[0].end_frame, n.chapters[1].start_frame);
    }

    #[test]
    fn the_estimate_pauses_after_each_cue_as_the_narration() {
        let n = Narration::estimate(&[
            line("Title.", Kind::Title),
            line("A heading.", Kind::Heading),
            line("A bank.", Kind::Paragraph),
            line("It owes.", Kind::Paragraph),
        ]);
        let gap = |i: usize| n.cues[i + 1].start_frame - n.cues[i].end_frame;
        // 1.7 s after the title (then the heading's 1.4 s lead-in), 1.1 s after a heading,
        // 0.25 s after a paragraph, none after the last cue; 1 frame of rounding.
        assert!((gap(0) - 310).abs() <= 1, "{}", gap(0));
        assert!((gap(1) - 110).abs() <= 1, "{}", gap(1));
        assert!((gap(2) - 25).abs() <= 1, "{}", gap(2));
        assert!((n.duration_seconds * 100.0 - n.cues[3].end_frame as f64).abs() <= 1.0);
    }

    #[test]
    fn word_times_are_relative_to_speech_start() {
        let cue = Cue {
            text: "A line".into(),
            start_frame: 0,
            speech_start_frame: Some(24000),
            end_frame: 48000,
            words: Some(vec![
                Word { text: "A".into(), char: 0, start_frame: 24000 },
                Word { text: "line".into(), char: 2, start_frame: 36000 },
            ]),
        };
        assert_eq!(word_times(&cue, 24000.0), [(0.0, "A".to_string()), (0.5, "line".to_string())]);
        assert!(word_times(&Cue { words: None, ..cue }, 24000.0).is_empty());
    }
}
