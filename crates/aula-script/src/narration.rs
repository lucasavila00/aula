//! The narration script (what the web app speaks: the title card, then each chapter's heading
//! and paragraphs), the narration of a chapter from what the narrator spoke, and its estimate
//! from the script when it is not narrated.

use aula_timing::narration::{Cue, Narration, Sentence, Word};

use crate::pace::{LEAD_MARGIN, TRAIL_MARGIN};
use aula_diagnostic::Location;
use aula_timing::{ChapterText, Clock};
use serde::{Deserialize, Serialize};

/// What a cue of the narration script is: it sets the pauses.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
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
    /// The text as written: the word times are on its words ([`aula_timing::words`]).
    pub text: String,
    /// The words that the narrator speaks, one for each word of `text`: each `pronounce` word
    /// and each word of the project lexicon is in the inline form (`[word](/phonemes/)`). The narrator gives the start of each.
    pub words: Vec<String>,
    /// What it is.
    pub kind: Kind,
    /// The chapter line of its `header` or `paragraph` item, none for the title.
    pub place: Option<Location>,
    /// Seconds of silence after it ([`TITLE_PAUSE`], [`HEADING_PAUSE`], or the own pause of the
    /// paragraph or the pause between paragraphs of [`Pauses`]), from its last sound to the first
    /// sound of the next cue. The last cue of a chapter has at least [`CHAPTER_GAP`], and the last cue of the video has none. The
    /// margins of each speech ([`LEAD_MARGIN`], [`TRAIL_MARGIN`]) are part of the pause, so a
    /// pause shorter than the two margins is heard as the two margins.
    pub pause: f64,
    /// The first word of each sentence ([`crate::sentences::sentence_starts`] of the written
    /// words): the narrator puts `sentence_pause` seconds between two sentences, from the last
    /// sound of one to the first sound of the next.
    pub sentences: Vec<usize>,
    /// Seconds between two sentences of the cue (the pause between sentences of [`Pauses`]).
    pub sentence_pause: f64,
}

/// The `m.card` of `@beff/aula` is gone 1.0 second after the heading cue ends (it holds 0.3 s,
/// then fades out in 0.7 s). The first word of the chapter must not come before
/// that: if it does, the narration waits for the card. So the pause after a heading, and after
/// the title, is at least this.
const CARD_GONE: f64 = 1.0;
/// Seconds of silence after the title: the card goes, then 0.7 s before the next chapter.
pub const TITLE_PAUSE: f64 = CARD_GONE + 0.7;
/// Seconds of silence after a heading: the card goes, then 0.5 s before the first word.
pub const HEADING_PAUSE: f64 = CARD_GONE + 0.5;
/// Seconds of silence at the end of a chapter, before the next chapter: the pause of the last
/// cue of a chapter is at least this. It is at the end of the chapter, so a chapter starts at
/// once when the viewer picks it.
pub const CHAPTER_GAP: f64 = 2.0;

/// The pauses of the theme of a project (`paragraphPauseSeconds` and `sentencePauseSeconds` of
/// `theme.narration`), in seconds from the last sound to the next first sound.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pauses {
    /// Between two paragraphs of a chapter.
    pub paragraphs: f64,
    /// Between two sentences of a cue: the narrator puts it ([`Line::words`] are spoken as one).
    pub sentences: f64,
}

#[cfg(test)]
impl Default for Pauses {
    /// The defaults of the theme of the video.
    fn default() -> Pauses {
        Pauses { paragraphs: 2.0, sentences: 1.0 }
    }
}

impl Line {
    /// The cue with no pauses: [`pace`] sets them.
    fn new(text: String, words: Vec<String>, kind: Kind, place: Option<Location>) -> Line {
        let sentences = crate::sentences::sentence_starts(&aula_timing::words(&text));
        Line { text, words, kind, place, pause: 0.0, sentences, sentence_pause: 0.0 }
    }

    /// A cue that is spoken as it is written.
    #[cfg(test)]
    fn plain(text: String, kind: Kind, place: Option<Location>) -> Line {
        let words = aula_timing::words(&text).into_iter().map(str::to_string).collect();
        let mut line = [Line::new(text, words, kind, place)];
        set_pauses(&mut line, Pauses::default());
        let [line] = line;
        line
    }
}

/// One text that the narrator speaks: the title, a heading or a paragraph.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Text {
    /// The text as written.
    pub text: String,
    /// The words that the narrator speaks: one for each of the [`aula_timing::words`] of `text`.
    pub words: Vec<String>,
    /// Where it is.
    pub place: Option<Location>,
    /// The pause of a paragraph that has one of its own ([`aula_timing::ParagraphText::pause`]).
    pub pause: Option<f64>,
}

impl Text {
    /// The text `text`, spoken as it is written.
    pub fn written(text: &str) -> Text {
        let words = aula_timing::words(text).into_iter().map(str::to_string).collect();
        Text { text: text.to_string(), words, place: None, pause: None }
    }

    /// The cue of the text of a card (a title or a heading): it ends with a period when the written text has no
    /// final mark.
    fn card(mut self, kind: Kind) -> Line {
        self.text = self.text.trim().to_string();
        if !self.text.is_empty() && !crate::sentences::ends_sentence(&self.text) {
            self.text.push('.');
            if let Some(last) = self.words.last_mut() {
                last.push('.');
            }
        }
        self.line(kind)
    }

    fn line(self, kind: Kind) -> Line {
        Line::new(self.text, self.words, kind, self.place)
    }
}

/// The texts of a chapter: its heading, then its paragraphs.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Texts {
    /// The heading.
    pub heading: Text,
    /// The text of each paragraph.
    pub paragraphs: Vec<Text>,
}

impl Texts {
    /// The texts of `chapter`, spoken as they are written.
    pub fn written(chapter: &ChapterText) -> Texts {
        let paragraph = |p: &aula_timing::ParagraphText| Text {
            place: p.place.clone(),
            pause: p.pause,
            ..Text::written(&p.text())
        };
        Texts {
            heading: Text { place: chapter.place.clone(), ..Text::written(&chapter.heading) },
            paragraphs: chapter.paragraphs.iter().map(paragraph).collect(),
        }
    }
}

/// The narration script of a project, one list of cues for each chapter: the title card (the
/// title), then each chapter (its heading and the text of each paragraph). `pauses` sets the
/// pause after each paragraph with no pause of its own.
pub fn script(title: Text, chapters: Vec<Texts>, pauses: Pauses) -> Vec<Vec<Line>> {
    let mut out = vec![vec![title.card(Kind::Title)]];
    let mut own: Vec<Vec<Option<f64>>> = vec![vec![None]];
    for Texts { heading, paragraphs } in chapters {
        own.push(std::iter::once(None).chain(paragraphs.iter().map(|p| p.pause)).collect());
        let mut lines = vec![heading.card(Kind::Heading)];
        lines.extend(paragraphs.into_iter().map(|p| p.line(Kind::Paragraph)));
        out.push(lines);
    }
    pace(&mut out, &own, pauses);
    out
}

/// Sets the pauses of each cue of `chapters` from the pauses `pauses` of the theme and the own pause of each cue.
fn pace(chapters: &mut [Vec<Line>], own: &[Vec<Option<f64>>], pauses: Pauses) {
    for (lines, own) in chapters.iter_mut().zip(own) {
        set_pauses(lines, pauses);
        for (line, own) in lines.iter_mut().zip(own) {
            line.pause = own.unwrap_or(line.pause);
        }
        if let Some(last) = lines.last_mut() {
            last.pause = last.pause.max(CHAPTER_GAP);
        }
    }
    if let Some(last) = chapters.last_mut().and_then(|c| c.last_mut()) {
        last.pause = 0.0;
    }
}

/// Sets the pauses of each of `lines`, as if a cue came after it in its chapter.
fn set_pauses(lines: &mut [Line], pauses: Pauses) {
    for line in lines {
        line.pause = match line.kind {
            Kind::Title => TITLE_PAUSE,
            Kind::Heading => HEADING_PAUSE,
            Kind::Paragraph => pauses.paragraphs,
        };
        line.sentence_pause = pauses.sentences;
    }
}

/// What the narrator spoke for one cue: the length of the speech and the start of each word, in
/// samples from the start of the speech.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct Spoken {
    /// Audio samples of the speech: [`LEAD_MARGIN`] before its first sound and [`TRAIL_MARGIN`]
    /// after its last sound.
    pub samples: i64,
    /// The start of each word of the cue ([`Line::words`]), in order. None in an estimate: it has
    /// no word times.
    pub words: Option<Vec<i64>>,
    /// The start of the samples of each sentence of the cue ([`Line::sentences`]), in order:
    /// before the first sound of the sentence, with its [`LEAD_MARGIN`]. None in an estimate: its
    /// first sentence starts with its speech.
    pub sentences: Option<Vec<i64>>,
    /// The number of words that the narrator spoke, after its text normalization (a number is
    /// its words: "1,024" is four). None when the narrator did not count them (an estimate).
    pub spoken: Option<usize>,
}

/// The narration of a chapter from its script `lines` and the speech of each line (`spoken[i]`
/// speaks the words of `lines[i]`; the caller gives as many). Start i is the start of written
/// word i ([`aula_timing::words`] of the text). Each cue is its speech and its pause, one
/// after the other from sample 0; the audio ends after the pause of the last cue. The pause is
/// from the last sound of a speech to the first sound of the next. A speech with sentence starts
/// ([`Spoken::sentences`]: a voice) has its margins: [`LEAD_MARGIN`] before its
/// first sound and [`TRAIL_MARGIN`] after its last sound. So the silence after the samples of a
/// speech is the pause less the margins on each side of it, and never less than none. A speech
/// with no sentence starts (an estimate, a fake narrator) has no margins. After the last cue, the
/// next speech is of the same narrator: the first cue of the next chapter.
/// The caller puts the samples of each speech at its `speech_start_frame`. A speech with
/// another number of starts than its words is an error.
pub fn narration(lines: &[Line], spoken: &[Spoken], sample_rate: f64) -> Result<Narration, String> {
    let clock = Clock { rate: sample_rate, fps: aula_timing::FPS };
    // The margins of a speech, in samples: none when it has no sentence starts.
    let margins = |speech: &Spoken| match speech.sentences {
        Some(_) => (clock.samples(LEAD_MARGIN), clock.samples(TRAIL_MARGIN)),
        None => (0, 0),
    };
    // The end of the samples of the speech before, and the sample where the next first sound
    // comes after its pause.
    let mut before: Option<(i64, i64)> = None;
    let mut last_lead = 0;
    let mut cues = Vec::new();
    for (line, speech) in lines.iter().zip(spoken) {
        let (lead, trail) = margins(speech);
        let speech_start = before.map_or(0, |(end, sound)| end.max(sound - lead));
        let at = speech_start;
        let end = speech_start + speech.samples;
        let mut words = Vec::new();
        if let Some(starts) = &speech.words {
            let written = aula_timing::words(&line.text);
            if starts.len() != line.words.len() || written.len() != line.words.len() {
                return Err(format!(
                    "the narrator gave {} word starts for the {} words of {:?}",
                    starts.len(),
                    written.len(),
                    line.text
                ));
            }
            words = written
                .iter()
                .zip(starts)
                .map(|(text, start)| Word {
                    text: (*text).to_string(),
                    start_frame: speech_start + start,
                })
                .collect();
        }
        let sentences = match &speech.sentences {
            Some(starts) if starts.len() != line.sentences.len() => {
                return Err(format!(
                    "the narrator gave {} sentence starts for the {} sentences of {:?}",
                    starts.len(),
                    line.sentences.len(),
                    line.text
                ));
            }
            Some(starts) => line
                .sentences
                .iter()
                .zip(starts)
                .map(|(&word, start)| Sentence { word, start_frame: speech_start + start })
                .collect(),
            None => line
                .sentences
                .first()
                .map(|&word| Sentence { word, start_frame: speech_start })
                .into_iter()
                .collect(),
        };
        cues.push(Cue {
            text: line.text.clone(),
            spoken: speech.spoken,
            start_frame: at,
            speech_start_frame: speech_start,
            end_frame: end,
            words,
            sentences,
        });
        before = Some((end, end - trail + clock.samples(line.pause)));
        last_lead = lead;
    }
    let end_frame = before.map_or(0, |(end, sound)| end.max(sound - last_lead));
    Ok(Narration { sample_rate, end_frame, cues })
}

/// Characters per second of the sound of the aula-voice narrator: its clock (`time`) on the
/// paragraphs of `projects/`, with no pause between sentences.
pub const CHARS_PER_SECOND: f64 = 17.6;

/// Characters a second of the pt-BR aula-voice on the paragraphs of `fixtures/language-pt-br/`
/// (#1429): 637 characters over 41.9 s of sound (48.0 s measured, less 4 s of pauses between
/// sentences and 2.1 s of margins), measured with the pinned narrator's clock on those
/// paragraphs, with no pause between sentences and no margins (the same measure as the English
/// rate).
pub const PT_CHARS_PER_SECOND: f64 = 15.2;

/// Characters a second of the Spanish aula-voice on the paragraphs of `fixtures/language-es/`
/// (#1418): 670 characters over 42.4 s of sound (48.5 s measured, less 4 s of pauses between
/// sentences and 2.1 s of margins), measured the same way as `PT_CHARS_PER_SECOND`.
pub const ES_CHARS_PER_SECOND: f64 = 15.8;

/// Audio samples per second of the estimate.
pub(crate) const ESTIMATE_RATE: f64 = 100.0;

/// The narration of a chapter estimated from its script `lines`, without running the narrator:
/// each cue speaks `CHARS_PER_SECOND`, with its pause between two sentences, and no word times
/// and no margins: so a chapter has the length of its narration. The
/// tests use it as a fixed clock.
pub fn estimate(lines: &[Line]) -> Narration {
    estimate_with(lines, CHARS_PER_SECOND)
}

/// [`estimate`] at `chars_per_second`: the estimate of a narrator of another language, whose
/// characters a second `aula-engine` measures on its paragraphs (#1429).
pub fn estimate_with(lines: &[Line], chars_per_second: f64) -> Narration {
    let spoken: Vec<Spoken> = lines
        .iter()
        .map(|line| {
            let pauses = line.sentences.len().saturating_sub(1) as f64 * line.sentence_pause;
            let seconds = line.text.chars().count() as f64 / chars_per_second + pauses;
            Spoken {
                samples: Clock { rate: ESTIMATE_RATE, fps: aula_timing::FPS }.samples(seconds),
                words: None,
                sentences: None,
                spoken: None,
            }
        })
        .collect();
    narration(lines, &spoken, ESTIMATE_RATE).expect("an estimate has no word starts")
}

/// The seconds of the narration of a video, from the script `chapters`: the [`estimate_with`] of each chapter, with 1 second or
/// more for each sentence.
pub fn estimate_seconds(chapters: &[Vec<Line>], chars_per_second: f64) -> f64 {
    let missing = |line: &Line| -> f64 {
        let words = aula_timing::words(&line.text);
        let ends = line.sentences.iter().skip(1).copied().chain([words.len()]);
        let sentence = |(&start, end): (&usize, usize)| {
            let chars = words[start..end].join(" ").chars().count();
            (1.0 - chars as f64 / chars_per_second).max(0.0)
        };
        line.sentences.iter().zip(ends).map(sentence).sum()
    };
    let chapter = |lines: &Vec<Line>| {
        let estimate = estimate_with(lines, chars_per_second);
        estimate.end_frame as f64 / ESTIMATE_RATE + lines.iter().map(missing).sum::<f64>()
    };
    chapters.iter().map(chapter).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, kind: Kind) -> Line {
        Line::plain(text.into(), kind, None)
    }

    #[test]
    fn the_script_is_the_title_then_each_heading_and_paragraph() {
        use aula_diagnostic::Location;
        use aula_timing::{ParagraphText, Say};
        let at = Location::new("a.ts", 4, 3);
        let says =
            ["A line ends there.", "It then restarts."].map(|t| Say::plain(at.clone(), t)).to_vec();
        let text = ChapterText {
            place: Some(at.clone()),
            heading: "A line".into(),
            heading_parts: vec![],
            metaphor: String::new(),
            paragraphs: vec![ParagraphText {
                place: Some(at),
                notes: vec![],
                pause: None,
                says,
                moves: vec![],
                embeds: vec![],
            }],
        };
        let chapters =
            script(Text::written("Lines!"), vec![Texts::written(&text)], Pauses::default());
        let texts: Vec<Vec<&str>> =
            chapters.iter().map(|c| c.iter().map(|l| l.text.as_str()).collect()).collect();
        assert_eq!(
            texts,
            [vec!["Lines!"], vec!["A line.", "A line ends there. It then restarts."]]
        );
        assert_eq!(chapters[1][1].kind, Kind::Paragraph);
        assert_eq!(chapters[1][0].place.as_ref().map(|place| place.line), Some(4));
        assert_eq!(chapters[0][0].place, None);
        // The title card is a chapter of its own: its pause is the gap between chapters.
        assert_eq!(chapters[0][0].pause, CHAPTER_GAP);
        assert_eq!(chapters[1][1].pause, 0.0);
    }

    /// The pauses of each cue of a script of `chapters` (the paragraph count of each chapter),
    /// with the pauses `set`.
    fn pauses(chapters: &[usize], set: Pauses) -> Vec<Vec<f64>> {
        use aula_diagnostic::Location;
        use aula_timing::{ParagraphText, Say};
        let at = Location::new("a.ts", 4, 3);
        let paragraph = || ParagraphText {
            place: Some(at.clone()),
            notes: vec![],
            pause: None,
            says: vec![Say::plain(at.clone(), "Some words.")],
            moves: vec![],
            embeds: vec![],
        };
        let texts: Vec<ChapterText> = chapters
            .iter()
            .map(|&n| ChapterText {
                place: Some(at.clone()),
                heading: "A heading".into(),
                heading_parts: vec![],
                metaphor: String::new(),
                paragraphs: (0..n).map(|_| paragraph()).collect(),
            })
            .collect();
        script(Text::written("Title"), texts.iter().map(Texts::written).collect(), set)
            .iter()
            .map(|c| c.iter().map(|l| l.pause).collect())
            .collect()
    }

    #[test]
    fn the_pause_between_chapters_is_at_the_end_of_a_chapter() {
        // The title card, a chapter of two paragraphs, a chapter of only a heading, and a last
        // chapter of one paragraph: the last cue of each chapter has the gap between chapters,
        // and the last cue of the video has none.
        let set = Pauses::default();
        assert_eq!(
            pauses(&[2, 0, 1], set),
            [vec![2.0], vec![1.5, 2.0, 2.0], vec![2.0], vec![1.5, 0.0]]
        );
        // A video whose last chapter is only a heading.
        assert_eq!(pauses(&[1, 0], set), [vec![2.0], vec![1.5, 2.0], vec![0.0]]);
    }

    #[test]
    fn a_paragraph_has_the_set_pause_and_the_other_cues_keep_theirs() {
        let set = Pauses { paragraphs: 3.25, sentences: 0.0 };
        // The pause of the last cue of a chapter is at least the gap between chapters.
        assert_eq!(pauses(&[2, 1], set), [vec![2.0], vec![1.5, 3.25, 3.25], vec![1.5, 0.0]]);
        let short = Pauses { paragraphs: 0.25, sentences: 0.0 };
        assert_eq!(pauses(&[2, 1], short), [vec![2.0], vec![1.5, 0.25, 2.0], vec![1.5, 0.0]]);
    }

    #[test]
    fn a_paragraph_with_its_own_pause_does_not_have_the_pause_of_the_theme() {
        use aula_timing::ParagraphText;
        let paragraph = |&pause: &Option<f64>| ParagraphText { pause, ..Default::default() };
        let chapter = |own: &[Option<f64>]| ChapterText {
            paragraphs: own.iter().map(paragraph).collect(),
            ..Default::default()
        };
        let texts = [chapter(&[Some(5.0), None, Some(0.0), Some(0.5)]), chapter(&[Some(5.0)])];
        let set = Pauses { paragraphs: 3.0, sentences: 1.0 };
        let made: Vec<Vec<f64>> =
            script(Text::written("Title"), texts.iter().map(Texts::written).collect(), set)
                .iter()
                .map(|c| c.iter().map(|l| l.pause).collect())
                .collect();
        // The end of a chapter has the gap at least, and the end of the video has no pause.
        assert_eq!(made, [vec![2.0], vec![1.5, 5.0, 3.0, 0.0, 2.0], vec![1.5, 0.0]]);
    }

    #[test]
    fn the_estimate_starts_at_once_and_has_one_speed() {
        let n = estimate(&[line("Next.", Kind::Heading), line("A line.", Kind::Paragraph)]);
        // The heading at once: 5 characters at CHARS_PER_SECOND (a heading has the speed of a
        // paragraph), then the pause after a heading (1.5 s). An estimate has no margins.
        assert_eq!(n.cues[0].start_frame, 0);
        assert_eq!(n.cues[0].speech_start_frame, 0);
        assert_eq!(n.cues[0].end_frame, (5.0 / CHARS_PER_SECOND * 100.0f64).round() as i64);
        assert_eq!(
            n.cues[1].end_frame - n.cues[1].speech_start_frame,
            (7.0 / CHARS_PER_SECOND * 100.0f64).round() as i64
        );
        assert_eq!(n.cues[1].start_frame, n.cues[0].end_frame + 150);
        assert_eq!(n.end_frame, n.cues[1].end_frame + 200);
    }

    #[test]
    fn the_estimate_has_the_pause_between_sentences() {
        let mut one = line("It runs. Then it stops. Done.", Kind::Paragraph);
        assert_eq!(one.sentences, [0, 2, 5]);
        one.sentence_pause = 0.75;
        let n = estimate(&[one]);
        // 29 characters, and two pauses of 0.75 s.
        let seconds = 29.0 / CHARS_PER_SECOND + 1.5;
        assert_eq!(n.cues[0].end_frame, (seconds * 100.0f64).round() as i64);
    }

    #[test]
    fn a_narration_puts_each_speech_after_the_pause_of_the_cue_before() {
        let lines = [line("Next.", Kind::Heading), line("A line.", Kind::Paragraph)];
        let spoken = [
            Spoken { samples: 1000, spoken: None, words: Some(vec![0]), sentences: Some(vec![0]) },
            Spoken {
                samples: 2000,
                spoken: None,
                words: Some(vec![0, 500]),
                sentences: Some(vec![0]),
            },
        ];
        let n = narration(&lines, &spoken, 1000.0).unwrap();
        let starts: Vec<(i64, i64, i64)> =
            n.cues.iter().map(|c| (c.start_frame, c.speech_start_frame, c.end_frame)).collect();
        // Each speech has its two margins (150 and 200 samples at 1000 a second), so the silence
        // after a speech is its pause less 350 samples: 1.5 s after the heading.
        assert_eq!(starts, [(0, 0, 1000), (2150, 2150, 4150)]);
        assert_eq!(n.cues[1].words[1].start_frame, 2650);
        assert_eq!(n.end_frame, 4150 + 1650);
        // A prefix is the start of the whole narration.
        let prefix = narration(&lines, &spoken[..1], 1000.0).unwrap();
        assert_eq!(prefix.cues.len(), 1);
        assert_eq!(prefix.end_frame, 2150);
        // A speech with no sentence starts has no margins: the whole pause is after it.
        let plain: Vec<Spoken> =
            spoken.iter().map(|s| Spoken { sentences: None, ..s.clone() }).collect();
        let n = narration(&lines, &plain, 1000.0).unwrap();
        assert_eq!((n.cues[1].start_frame, n.end_frame), (2500, 6500));
    }

    #[test]
    fn a_narration_has_the_start_of_each_sentence_and_needs_all_the_starts() {
        let lines = [line("It runs. Then stops.", Kind::Paragraph)];
        let made = |words: usize, sentences: usize| {
            let spoken = Spoken {
                samples: 4000,
                words: Some([0, 1000, 2000, 3000][..words].to_vec()),
                sentences: Some([0, 1900][..sentences].to_vec()),
                spoken: Some(5),
            };
            narration(&lines, &[spoken], 1000.0)
        };
        let n = made(4, 2).unwrap();
        let starts: Vec<_> = n.cues[0].sentences.iter().map(|s| (s.word, s.start_frame)).collect();
        assert_eq!(starts, [(0, 0), (2, 1900)]);
        // The words that the narrator counted.
        assert_eq!(n.cues[0].spoken, Some(5));
        assert_eq!(
            made(3, 2).unwrap_err(),
            r#"the narrator gave 3 word starts for the 4 words of "It runs. Then stops.""#
        );
        assert_eq!(
            made(4, 1).unwrap_err(),
            r#"the narrator gave 1 sentence starts for the 2 sentences of "It runs. Then stops.""#
        );
    }

    #[test]
    fn the_last_sound_and_the_next_first_sound_are_the_pause_apart() {
        // Speeches of 150 + 500 + 200 samples at 1000 a second: the sound is samples 150 to 650.
        let spoken = || Spoken {
            samples: 850,
            spoken: None,
            words: Some(vec![150, 400]),
            sentences: Some(vec![0]),
        };
        for (pause, heard) in [(2.0, 2.0), (1.0, 1.0), (0.35, 0.35), (0.25, 0.35), (0.0, 0.35)] {
            let mut first = line("A line.", Kind::Paragraph);
            first.pause = pause;
            let lines = [first, line("A line.", Kind::Paragraph)];
            let n = narration(&lines, &[spoken(), spoken()], 1000.0).unwrap();
            let last_sound = n.cues[0].speech_start_frame + 650;
            let next_sound = n.cues[1].speech_start_frame + 150;
            assert_eq!(n.cues[1].words[0].start_frame, next_sound);
            // A pause shorter than the two margins is heard as the two margins.
            assert_eq!(next_sound - last_sound, (heard * 1000.0f64).round() as i64, "{pause}");
        }
    }

    /// The narration of the one paragraph cue `paragraph`, with word i of the narrator at
    /// second i.
    fn narrated(paragraph: Text) -> (Line, Narration) {
        let heading = Text { words: vec!["[Files](/fˈIlz/)".into()], ..Text::written("Files") };
        let chapter = Texts { heading, paragraphs: vec![paragraph] };
        // The heading has a reading (`pronounce` or the project lexicon).
        let chapters = script(Text::written("Sizes"), vec![chapter], Pauses::default());
        assert_eq!(chapters[0][0].words, ["Sizes."]);
        assert_eq!(chapters[1][0].text, "Files.");
        assert_eq!(chapters[1][0].words, ["[Files](/fˈIlz/)."]);
        // The word time of the heading is on its written word.
        let heading = narration(
            std::slice::from_ref(&chapters[1][0]),
            &[Spoken { samples: 900, words: Some(vec![250]), sentences: None, spoken: None }],
            1000.0,
        )
        .unwrap();
        assert_eq!(heading.cues[0].text, "Files.");
        assert_eq!(heading.cues[0].words[0].text, "Files.");
        let cue = chapters[1][1].clone();
        let starts = (0..cue.words.len() as i64).map(|i| i * 1000).collect();
        let n = narration(
            std::slice::from_ref(&cue),
            &[Spoken { samples: 20000, words: Some(starts), sentences: None, spoken: None }],
            1000.0,
        )
        .unwrap();
        (cue, n)
    }

    #[test]
    fn a_pronounce_word_after_an_emoji_has_the_time_of_its_spoken_word() {
        let mut paragraph = Text::written("🙂 Look: 𝑥 is 4 GB. Then 🙂 stop.");
        paragraph.words[5] = "[GB](/ɡˈɪɡə bˌIts/).".into();
        let (cue, n) = narrated(paragraph);
        assert_eq!(cue.words.len(), 9);
        let words: Vec<(&str, i64)> =
            n.cues[0].words.iter().map(|w| (w.text.as_str(), w.start_frame)).collect();
        assert_eq!(
            words,
            [
                ("🙂", 0),
                ("Look:", 1000),
                ("𝑥", 2000),
                ("is", 3000),
                ("4", 4000),
                ("GB.", 5000),
                ("Then", 6000),
                ("🙂", 7000),
                ("stop.", 8000)
            ]
        );
    }

    #[test]
    fn an_empty_title_or_heading_does_not_become_a_lone_stop() {
        let chapters = script(Text::default(), vec![Texts::default()], Pauses::default());
        assert_eq!(chapters[0][0].text, "");
        assert!(chapters[0][0].words.is_empty());
        assert_eq!(chapters[1][0].text, "");
        assert!(chapters[1][0].words.is_empty());
    }
}
