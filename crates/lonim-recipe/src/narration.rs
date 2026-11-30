//! `narration.meta.json`: the cues and sections of a narration, as the commands read
//! them, or an estimate from the script when it is not narrated yet.

use serde::{Deserialize, Serialize};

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

/// One narration cue: a heading, a paragraph, a list item, a table row or an equation.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Cue {
    /// The spoken text.
    pub text: String,
    /// True for a heading.
    #[serde(default)]
    pub heading: bool,
    /// 1 for the title, 2 for a section heading, 0 for body text.
    #[serde(default)]
    pub heading_level: u8,
    /// `title`, `heading`, `paragraph`, `list_item`, `table_row`, …
    #[serde(default)]
    pub kind: String,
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

/// One section: a `#` or `##` heading and its cues.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Section {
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
    /// All sections.
    pub sections: Vec<Section>,
    /// True for an estimate from the script text.
    #[serde(default)]
    pub estimated: bool,
}

/// One spoken block of a script, as the estimate needs it.
pub struct Spoken {
    /// The spoken text.
    pub text: String,
    /// True for a heading.
    pub heading: bool,
    /// 1 for the title, 2 for a section heading, 0 for body text.
    pub heading_level: u8,
    /// The block kind.
    pub kind: String,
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

    /// Timings estimated from the spoken blocks, without running Kokoro. Lead-ins and
    /// heading speed follow the narration. Good enough for `check` and `cues`; the
    /// real narration replaces it when the video is built.
    pub fn estimate(blocks: impl IntoIterator<Item = Spoken>) -> Narration {
        let (mut cues, mut sections, mut frame) = (Vec::new(), Vec::<Section>::new(), 0.0f64);
        for (index, block) in blocks.into_iter().enumerate() {
            if matches!(block.heading_level, 1 | 2) || sections.is_empty() {
                sections.push(Section {
                    title: block.text.trim_end_matches(['.', '!', '?']).to_string(),
                    first_cue: index,
                    start_frame: 0,
                    end_frame: 0,
                });
            }
            frame += if block.heading_level == 1 {
                0.8
            } else if block.heading {
                1.4
            } else {
                0.0
            };
            let start = frame;
            let speed = if block.heading { 0.9 } else { 1.0 };
            frame += block.text.chars().count() as f64 / CHARS_PER_SECOND / speed;
            cues.push(Cue {
                text: block.text,
                heading: block.heading,
                heading_level: block.heading_level,
                kind: block.kind,
                start_frame: (start * ESTIMATE_RATE).round_ties_even() as i64,
                speech_start_frame: None,
                end_frame: (frame * ESTIMATE_RATE).round_ties_even() as i64,
                words: None,
            });
        }
        let starts: Vec<i64> = sections.iter().map(|s| cues[s.first_cue].start_frame).collect();
        let end = cues.last().map_or(0, |c| c.end_frame);
        for (i, section) in sections.iter_mut().enumerate() {
            section.start_frame = starts[i];
            section.end_frame = starts.get(i + 1).copied().unwrap_or(end);
        }
        Narration {
            sample_rate: ESTIMATE_RATE,
            duration_seconds: frame,
            cues,
            sections,
            estimated: true,
        }
    }

    /// The cues of section `index`.
    pub fn section_cues(&self, index: usize) -> &[Cue] {
        let first = self.sections[index].first_cue;
        let stop = self.sections.get(index + 1).map_or(self.cues.len(), |s| s.first_cue);
        &self.cues[first..stop]
    }

    /// The audio seconds of section `index`.
    pub fn section_seconds(&self, index: usize) -> f64 {
        let s = &self.sections[index];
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

    fn spoken(text: &str, level: u8) -> Spoken {
        Spoken {
            text: text.into(),
            heading: level > 0,
            heading_level: level,
            kind: if level > 0 { "heading" } else { "paragraph" }.into(),
        }
    }

    #[test]
    fn the_estimate_follows_the_lead_ins_and_heading_speed() {
        let n =
            Narration::estimate([spoken("Title.", 1), spoken("A bank.", 0), spoken("Next.", 2)]);
        assert!(n.estimated);
        assert_eq!(n.sections.len(), 2);
        assert_eq!(n.sections[0].title, "Title");
        assert_eq!(n.sections[1].first_cue, 2);
        // 0.8 s lead-in, then 6 characters at 17.4 × 0.9 per second.
        assert_eq!(n.cues[0].start_frame, 80);
        assert_eq!(n.cues[0].end_frame, ((0.8 + 6.0 / 17.4 / 0.9) * 100.0f64).round() as i64);
        assert_eq!(n.section_cues(0).len(), 2);
        assert_eq!(n.sections[0].end_frame, n.sections[1].start_frame);
    }

    #[test]
    fn word_times_are_relative_to_speech_start() {
        let cue = Cue {
            text: "A bank".into(),
            heading: false,
            heading_level: 0,
            kind: "paragraph".into(),
            start_frame: 0,
            speech_start_frame: Some(24000),
            end_frame: 48000,
            words: Some(vec![
                Word { text: "A".into(), char: 0, start_frame: 24000 },
                Word { text: "bank".into(), char: 2, start_frame: 36000 },
            ]),
        };
        assert_eq!(word_times(&cue, 24000.0), [(0.0, "A".to_string()), (0.5, "bank".to_string())]);
        assert!(word_times(&Cue { words: None, ..cue }, 24000.0).is_empty());
    }
}
