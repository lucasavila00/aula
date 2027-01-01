//! The narration script (the title card, then each chapter: its heading, which nobody speaks, and its
//! paragraphs), the narration of a chapter from what the narrator spoke, and its estimate
//! from the script when it is not narrated.

use aula_contract::NarrationLanguage;
use aula_timing::narration::{Cue, Narration, Sentence, Spoken, Word};

use crate::pace::{LEAD_MARGIN, TRAIL_MARGIN};
use aula_timing::{ChapterText, Clock};
use serde::{Deserialize, Serialize};

/// What a cue of the narration script is: it sets the pauses.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// The project title (the title card).
    Title,
    /// A chapter heading: the card shows it, and nobody speaks it ([`Kind::silence`]).
    Heading,
    /// A paragraph: its `say` texts joined with one space.
    Paragraph,
}

impl Kind {
    /// The seconds of a cue that nobody speaks: it has a text and a time, and no words, no sentences and no caption. None for
    /// a cue that the narrator speaks. This is the one place that says which card is silent
    /// (docs/adr/85-item-0-is-the-card.md). A cue on its clock has the answer in [`Cue::has_speech`].
    #[must_use]
    pub const fn silence(self) -> Option<f64> {
        match self {
            Kind::Heading => Some(HEADING_SECONDS),
            Kind::Title | Kind::Paragraph => None,
        }
    }
}

/// One cue of the narration script.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    /// The text as written: the word times are on its words ([`aula_timing::words`]).
    pub text: String,
    /// The words that the narrator speaks, one for each word of `text`, and none for a heading ([`Kind::silence`]): each `pronounce` word
    /// and each word of the project lexicon is in the inline form (`[word](/phonemes/)`). The narrator gives the start of each.
    pub words: Vec<String>,
    /// What it is.
    pub kind: Kind,
    /// Seconds of silence after it, from its last sound to the first sound of the next cue: 1 after the title, a heading and the
    /// last paragraph of a chapter, and the pause between paragraphs of [`Pauses`] after each other one. A paragraph can have
    /// its own pause in place of these. The last cue of the video has none. The
    /// margins of each speech ([`LEAD_MARGIN`], [`TRAIL_MARGIN`]) are part of the pause, so it
    /// is [`Pauses::SMALLEST`] or more.
    pub pause: f64,
    /// The first word of each sentence ([`crate::sentences::sentence_starts`] of the written
    /// words): the narrator puts `sentence_pause` seconds between two sentences, from the last
    /// sound of one to the first sound of the next.
    pub sentences: Vec<usize>,
    /// Seconds between two sentences of the cue (the pause between sentences of [`Pauses`]).
    pub sentence_pause: f64,
}

/// Seconds of the cue of a heading, from the start of the chapter: the card comes in and the viewer reads it.
const HEADING_SECONDS: f64 = 1.5;
/// The `m.card` of `@beff/aula` is gone 0.9 seconds after the heading cue ends (it holds 0.2 s,
/// then fades out in 0.7 s), and 0.1 seconds are for the lead of the first move. The first word of the chapter must not come before
/// that: if it does, the narration waits for the card. So the pause after a heading, and after
/// the title, is this, and the first sound of a chapter is 2.5 s after its start.
const CARD_GONE: f64 = 1.0;
/// Seconds of silence at the end of a chapter, before the next chapter: the pause of its last paragraph, when that paragraph
/// has none of its own. It is at the end of the chapter, so a chapter starts at once when the viewer picks it.
const CHAPTER_GAP: f64 = 1.0;

/// The pauses of the theme of a project (`paragraphPauseSeconds` and `sentencePauseSeconds` of
/// `theme.narration`), in seconds from the last sound to the next first sound.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pauses {
    /// Between two paragraphs of a chapter.
    pub paragraphs: f64,
    /// Between two sentences of a cue: the narrator puts it ([`Line::words`] are spoken as one).
    pub sentences: f64,
}

impl Pauses {
    /// Those of the default theme.
    pub const DEFAULT: Self = Self { paragraphs: 2.0, sentences: 1.0 };
    /// The shortest pause between two cues or two sentences: the margins of the speech on its two sides.
    pub const SMALLEST: f64 = LEAD_MARGIN + TRAIL_MARGIN;
}

impl Line {
    /// The cue with no pauses: [`pace`] sets them.
    fn new(text: String, words: Vec<String>, kind: Kind) -> Line {
        let (words, sentences) = match kind.silence() {
            Some(_) => (vec![], vec![]),
            None => (words, crate::sentences::sentence_starts(&aula_timing::words(&text))),
        };
        Line { text, words, kind, pause: 0.0, sentences, sentence_pause: 0.0 }
    }

    /// A cue that is spoken as it is written.
    #[cfg(test)]
    fn plain(text: String, kind: Kind) -> Line {
        let words = aula_timing::words(&text).into_iter().map(str::to_string).collect();
        let mut line = [Line::new(text, words, kind)];
        set_pauses(&mut line, Pauses::DEFAULT);
        let [line] = line;
        line
    }
}

/// One text of the script: the title, a heading or a paragraph.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Text {
    /// The text as written.
    pub text: String,
    /// The words that the narrator speaks: one for each of the [`aula_timing::words`] of `text`.
    pub words: Vec<String>,
    /// The pause of a paragraph that has one of its own ([`aula_timing::ParagraphText::pause`]).
    pub pause: Option<f64>,
}

impl Text {
    /// The text `text`, spoken as it is written.
    pub fn written(text: &str) -> Text {
        let words = aula_timing::words(text).into_iter().map(str::to_string).collect();
        Text { text: text.to_string(), words, pause: None }
    }

    /// The cue of the title: it ends with a period when the written text has no final mark.
    fn title(mut self) -> Line {
        self.text = self.text.trim().to_string();
        if !self.text.is_empty() && !crate::sentences::ends_sentence(&self.text) {
            self.text.push('.');
            if let Some(last) = self.words.last_mut() {
                last.push('.');
            }
        }
        self.line(Kind::Title)
    }

    fn line(self, kind: Kind) -> Line {
        Line::new(self.text, self.words, kind)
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
        let paragraph =
            |p: &aula_timing::ParagraphText| Text { pause: p.pause, ..Text::written(&p.text()) };
        Texts {
            heading: Text::written(&chapter.heading),
            paragraphs: chapter.paragraphs.iter().map(paragraph).collect(),
        }
    }
}

/// The narration script of a project, one list of cues for each chapter: the title card (the
/// title), then each chapter (its heading and the text of each paragraph). `pauses` sets the
/// pause after each paragraph with no pause of its own.
pub fn script(title: Text, chapters: Vec<Texts>, pauses: Pauses) -> Vec<Vec<Line>> {
    let mut out = vec![vec![title.title()]];
    let mut own: Vec<Vec<Option<f64>>> = vec![vec![None]];
    for Texts { heading, paragraphs } in chapters {
        own.push(std::iter::once(None).chain(paragraphs.iter().map(|p| p.pause)).collect());
        let mut lines = vec![heading.line(Kind::Heading)];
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
        if let Some(last) = lines.last_mut() {
            last.pause = CHAPTER_GAP;
        }
        for (line, own) in lines.iter_mut().zip(own) {
            line.pause = own.unwrap_or(line.pause);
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
            Kind::Title | Kind::Heading => CARD_GONE,
            Kind::Paragraph => pauses.paragraphs,
        };
        line.sentence_pause = pauses.sentences;
    }
}

/// The narration of a chapter from its script `lines` and the speech of each line (`spoken[i]`
/// speaks the words of `lines[i]`; the caller gives as many, and that of a line that nobody speaks ([`Kind::silence`]) is
/// not read). Start i is the start of written
/// word i ([`aula_timing::words`] of the text). Each cue is its speech and its pause, one
/// after the other from sample 0; the audio ends after the pause of the last cue. The pause is
/// from the last sound of a speech to the first sound of the next. A speech with sentence starts
/// ([`Spoken::sentences`]: a voice) has its margins: [`LEAD_MARGIN`] before its
/// first sound and [`TRAIL_MARGIN`] after its last sound. So the silence after the samples of a
/// speech is the pause less the margins on each side of it, and never less than none. A speech
/// with no sentence starts (an estimate, a fake narrator) has no margins. After the last cue comes
/// the silent card of the next chapter, which has no margin: the whole pause is in this chapter.
/// The caller puts the samples of each speech at its `speech_start`. A speech with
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
    let mut cues = Vec::new();
    for (line, speech) in lines.iter().zip(spoken) {
        let silence = line.kind.silence().map(|seconds| Spoken::silence(clock.samples(seconds)));
        let speech = silence.as_ref().unwrap_or(speech);
        let (lead, trail) = margins(speech);
        let speech_start = before.map_or(0, |(end, sound)| end.max(sound - lead));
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
                    start: speech_start + start,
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
                .map(|(&word, start)| Sentence { word, start: speech_start + start })
                .collect(),
            None => line
                .sentences
                .first()
                .map(|&word| Sentence { word, start: speech_start })
                .into_iter()
                .collect(),
        };
        cues.push(Cue {
            text: line.text.clone(),
            spoken: speech.spoken,
            speech_start,
            end,
            words,
            sentences,
        });
        before = Some((end, end - trail + clock.samples(line.pause)));
    }
    let end = before.map_or(0, |(end, sound)| end.max(sound));
    Ok(Narration { sample_rate, end, cues })
}

/// Characters per second of the sound of the aula-voice narrator: its clock (`time`) on the
/// paragraphs of `projects/`, with no pause between sentences.
const CHARS_PER_SECOND: f64 = 17.6;

/// Characters a second of the pt-BR aula-voice on the paragraphs of `fixtures/language-pt-br/`
/// (#1429): 637 characters over 41.9 s of sound (48.0 s measured, less 4 s of pauses between
/// sentences and 2.1 s of margins), measured with the pinned narrator's clock on those
/// paragraphs, with no pause between sentences and no margins (the same measure as the English
/// rate).
const PT_CHARS_PER_SECOND: f64 = 15.2;

/// Characters a second of the Spanish aula-voice on the paragraphs of `fixtures/language-es/`
/// (#1418): 670 characters over 42.4 s of sound (48.5 s measured, less 4 s of pauses between
/// sentences and 2.1 s of margins), measured the same way as `PT_CHARS_PER_SECOND`.
const ES_CHARS_PER_SECOND: f64 = 15.8;

/// Audio samples per second of the estimate.
pub(crate) const ESTIMATE_RATE: f64 = 100.0;

/// The characters a second of the voice of aula that speaks `language`.
fn chars_per_second(language: NarrationLanguage) -> f64 {
    match language {
        NarrationLanguage::En => CHARS_PER_SECOND,
        NarrationLanguage::PtBr => PT_CHARS_PER_SECOND,
        NarrationLanguage::Es => ES_CHARS_PER_SECOND,
    }
}

/// The narration of a chapter in `language` estimated from its script `lines`, without running the narrator:
/// each cue that is spoken has the speed of the voice of the language, with its pause between two sentences, and no word times
/// and no margins: so a chapter has the length of its narration. It is for [`estimate_seconds`] and for tests: a video has the
/// times of a voice.
pub fn estimate(lines: &[Line], language: NarrationLanguage) -> Narration {
    let chars_per_second = chars_per_second(language);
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

/// The seconds of the narration of a video, from the script `chapters`: the [`estimate`] of each chapter, with 1 second or
/// more for each sentence.
pub fn estimate_seconds(chapters: &[Vec<Line>], language: NarrationLanguage) -> f64 {
    let chars_per_second = chars_per_second(language);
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
        let estimate = estimate(lines, language);
        estimate.end as f64 / ESTIMATE_RATE + lines.iter().map(missing).sum::<f64>()
    };
    chapters.iter().map(chapter).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, kind: Kind) -> Line {
        Line::plain(text.into(), kind)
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
            script(Text::written("Lines!"), vec![Texts::written(&text)], Pauses::DEFAULT);
        let texts: Vec<Vec<&str>> =
            chapters.iter().map(|c| c.iter().map(|l| l.text.as_str()).collect()).collect();
        assert_eq!(texts, [vec!["Lines!"], vec!["A line", "A line ends there. It then restarts."]]);
        assert_eq!(chapters[1][1].kind, Kind::Paragraph);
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
        let set = Pauses::DEFAULT;
        assert_eq!(
            pauses(&[2, 0, 1], set),
            [vec![1.0], vec![1.0, 2.0, 1.0], vec![1.0], vec![1.0, 0.0]]
        );
        // A video whose last chapter is only a heading.
        assert_eq!(pauses(&[1, 0], set), [vec![1.0], vec![1.0, 1.0], vec![0.0]]);
    }

    #[test]
    fn a_paragraph_has_the_set_pause_and_the_other_cues_keep_theirs() {
        let set = Pauses { paragraphs: 3.25, sentences: 0.0 };
        // The last cue of a chapter has the gap between chapters, with a longer and with a shorter pause of the theme.
        assert_eq!(pauses(&[2, 1], set), [vec![1.0], vec![1.0, 3.25, 1.0], vec![1.0, 0.0]]);
        let short = Pauses { paragraphs: 0.25, sentences: 0.0 };
        assert_eq!(pauses(&[2, 1], short), [vec![1.0], vec![1.0, 0.25, 1.0], vec![1.0, 0.0]]);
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
        // The own pause of the last paragraph of a chapter wins over the gap, and the end of the video has no pause.
        assert_eq!(made, [vec![1.0], vec![1.0, 5.0, 3.0, 0.0, 0.5], vec![1.0, 0.0]]);
    }

    #[test]
    fn the_estimate_starts_at_once_and_has_one_speed() {
        let n = estimate(
            &[line("Next.", Kind::Heading), line("A line.", Kind::Paragraph)],
            NarrationLanguage::En,
        );
        // The heading at once, for 1.5 s, then the pause after it (1 s). An estimate has no margins.
        assert_eq!((n.cues[0].speech_start, n.cues[0].end), (0, 150));
        assert_eq!(
            n.cues[1].end - n.cues[1].speech_start,
            (7.0 / CHARS_PER_SECOND * 100.0f64).round() as i64
        );
        assert_eq!(n.cues[1].speech_start, 250);
        assert_eq!(n.end, n.cues[1].end + 200);
    }

    #[test]
    fn the_estimate_has_the_pause_between_sentences() {
        let mut one = line("It runs. Then it stops. Done.", Kind::Paragraph);
        assert_eq!(one.sentences, [0, 2, 5]);
        one.sentence_pause = 0.75;
        let n = estimate(&[one], NarrationLanguage::En);
        // 29 characters, and two pauses of 0.75 s.
        let seconds = 29.0 / CHARS_PER_SECOND + 1.5;
        assert_eq!(n.cues[0].end, (seconds * 100.0f64).round() as i64);
    }

    #[test]
    fn a_narration_puts_each_speech_after_the_pause_of_the_cue_before() {
        let lines = [line("Next.", Kind::Title), line("A line.", Kind::Paragraph)];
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
        let starts: Vec<(i64, i64)> = n.cues.iter().map(|c| (c.speech_start, c.end)).collect();
        // Each speech has its two margins (150 and 200 samples at 1000 a second), so the silence
        // after a speech is its pause less 350 samples: 1 s after the title. Only the margin of the last speech is in its
        // pause: a silent card comes after it.
        assert_eq!(starts, [(0, 1000), (1650, 3650)]);
        assert_eq!(n.cues[1].words[1].start, 2150);
        assert_eq!(n.end, 3650 + 1800);
        // A prefix is the start of the whole narration.
        let prefix = narration(&lines, &spoken[..1], 1000.0).unwrap();
        assert_eq!(prefix.cues.len(), 1);
        assert_eq!(prefix.end, 1800);
        // A speech with no sentence starts has no margins: the whole pause is after it.
        let plain: Vec<Spoken> =
            spoken.iter().map(|s| Spoken { sentences: None, ..s.clone() }).collect();
        let n = narration(&lines, &plain, 1000.0).unwrap();
        assert_eq!((n.cues[1].speech_start, n.end), (2000, 6000));
    }

    #[test]
    fn a_heading_has_a_time_and_no_speech_and_the_first_sound_of_its_chapter_is_2_5_seconds_after_the_start()
     {
        let heading = Text::written("It runs. Then stops");
        let chapter = Texts { heading, paragraphs: vec![Text::written("A line.")] };
        let chapters = script(Text::written("Title"), vec![chapter], Pauses::DEFAULT);
        let lines = &chapters[1];
        assert_eq!(lines[0].text, "It runs. Then stops");
        // A speech with the margin of 150 samples before its first sound. That of the heading is not read.
        let words = Some(vec![150, 400]);
        let paragraph = Spoken { samples: 850, spoken: Some(2), words, sentences: Some(vec![0]) };
        let n = narration(lines, &[paragraph.clone(), paragraph], 1000.0).unwrap();
        let [card, first] = &n.cues[..] else { panic!("{:?}", n.cues) };
        assert_eq!((card.speech_start, card.end, card.has_speech()), (0, 1500, false));
        assert!(card.words.is_empty() && card.sentences.is_empty());
        assert_eq!((first.words[0].start, first.has_speech()), (2500, true));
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
        let starts: Vec<_> = n.cues[0].sentences.iter().map(|s| (s.word, s.start)).collect();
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
            let last_sound = n.cues[0].speech_start + 650;
            let next_sound = n.cues[1].speech_start + 150;
            assert_eq!(n.cues[1].words[0].start, next_sound);
            // A pause shorter than the two margins is heard as the two margins.
            assert_eq!(next_sound - last_sound, (heard * 1000.0f64).round() as i64, "{pause}");
        }
    }

    /// The narration of the one paragraph cue `paragraph`, with word i of the narrator at
    /// second i.
    fn narrated(paragraph: Text) -> (Line, Narration) {
        let title = Text { words: vec!["[Files](/fˈIlz/)".into()], ..Text::written("Files") };
        let chapter = Texts { heading: Text::written("Sizes"), paragraphs: vec![paragraph] };
        // The title has a reading (the project lexicon).
        let chapters = script(title, vec![chapter], Pauses::DEFAULT);
        assert_eq!(chapters[0][0].text, "Files.");
        assert_eq!(chapters[0][0].words, ["[Files](/fˈIlz/)."]);
        // The word time of the title is on its written word.
        let title = narration(
            std::slice::from_ref(&chapters[0][0]),
            &[Spoken { samples: 900, words: Some(vec![250]), sentences: None, spoken: None }],
            1000.0,
        )
        .unwrap();
        assert_eq!(title.cues[0].text, "Files.");
        assert_eq!(title.cues[0].words[0].text, "Files.");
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
            n.cues[0].words.iter().map(|w| (w.text.as_str(), w.start)).collect();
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
        let chapters = script(Text::default(), vec![Texts::default()], Pauses::DEFAULT);
        assert_eq!(chapters[0][0].text, "");
        assert!(chapters[0][0].words.is_empty());
        assert_eq!(chapters[1][0].text, "");
        assert!(chapters[1][0].words.is_empty());
    }
}
