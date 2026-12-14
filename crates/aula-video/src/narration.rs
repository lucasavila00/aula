//! The narration script (what the web app speaks: the title card, then each chapter's heading
//! and paragraphs), the narration of a chapter from what the narrator spoke, and its estimate
//! from the script when it is not narrated.

use aula_engine::ChapterText;
use aula_engine::narration::{Cue, Narration, Sentence, Word};

/// What a cue of the narration script is: it sets the pauses.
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
    /// The text as written: the word times are on its words ([`aula_engine::words`]).
    pub text: String,
    /// The words that the narrator speaks, one for each word of `text`: each `pronounce` word
    /// and each word of the project lexicon is in misaki's inline form (`[word](/phonemes/)`). The narrator gives the start of each.
    pub words: Vec<String>,
    /// What it is.
    pub kind: Kind,
    /// The chapter line of its `header` or `paragraph` item (`file:line`), none for the title.
    pub place: Option<String>,
    /// Seconds of silence after it ([`TITLE_PAUSE`], [`HEADING_PAUSE`], or the pause between
    /// paragraphs of [`Pauses`]), from its last sound to the first sound of the next cue. The last
    /// cue of a chapter has at least [`CHAPTER_GAP`], and the last cue of the video has none. The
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

/// The `m.card` of `@beff/aula-core` docks the heading 1.0 second after the heading cue ends
/// (it holds 0.3 s, then docks in 0.7 s). The first word of the chapter must not come before
/// that: if it does, the narration waits for the card. So the pause after a heading, and after
/// the title, is at least this.
const CARD_DOCKED: f64 = 1.0;
/// Seconds of silence after the title: the card docks, then the docked title holds 0.7 s.
pub const TITLE_PAUSE: f64 = CARD_DOCKED + 0.7;
/// Seconds of silence after a heading: the card docks, then 0.5 s before the first word.
pub const HEADING_PAUSE: f64 = CARD_DOCKED + 0.5;
/// Seconds of silence at the end of a chapter, before the next chapter: the pause of the last
/// cue of a chapter is at least this. It is at the end of the chapter, so a chapter starts at
/// once when the viewer picks it.
pub const CHAPTER_GAP: f64 = 2.0;

/// Seconds of the voice's audio that each sentence keeps before its first sound (the first 10 ms
/// frame above -40 dBFS), so that a soft onset (/h/, /f/, /s/, a breath) is not cut (#1075).
/// Where the audio is shorter, silence fills it. So each speech starts with exactly this before
/// its first sound.
pub const LEAD_MARGIN: f64 = 0.15;
/// Seconds of the voice's audio that each sentence keeps after its last sound, so that the decay
/// of the last sound is not cut (#1075). Each speech ends with exactly this after its last sound.
pub const TRAIL_MARGIN: f64 = 0.2;

/// The samples of `seconds` at `sample_rate`, as the narrator counts them (`Math.round`).
fn samples_of(seconds: f64, sample_rate: f64) -> i64 {
    (seconds * sample_rate).round() as i64
}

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
    /// The defaults of `AulaVideo`.
    fn default() -> Pauses {
        Pauses { paragraphs: 2.0, sentences: 1.0 }
    }
}

impl Line {
    fn new(
        text: String,
        words: Vec<String>,
        kind: Kind,
        place: Option<String>,
        pauses: Pauses,
    ) -> Line {
        let pause = match kind {
            Kind::Title => TITLE_PAUSE,
            Kind::Heading => HEADING_PAUSE,
            Kind::Paragraph => pauses.paragraphs,
        };
        let sentences = crate::sentences::sentence_starts(&aula_engine::words(&text));
        Line { text, words, kind, place, pause, sentences, sentence_pause: pauses.sentences }
    }

    /// A cue that is spoken as it is written.
    #[cfg(test)]
    fn plain(text: String, kind: Kind, place: Option<String>) -> Line {
        let words = aula_engine::words(&text).into_iter().map(str::to_string).collect();
        Line::new(text, words, kind, place, Pauses::default())
    }
}

/// A title or a heading as it is spoken: its written text and its spoken text, each ended with a
/// period when the written text has no final mark.
fn with_stop(text: &str, spoken: &str) -> (String, String) {
    let (text, spoken) = (text.trim(), spoken.trim());
    if text.is_empty() || text.ends_with(['.', '!', '?']) {
        (text.to_string(), spoken.to_string())
    } else {
        (format!("{text}."), format!("{spoken}."))
    }
}

/// The narration script of a project, one list of cues for each chapter: the title card (the
/// title), then each chapter (its heading and the text of each paragraph).
///
/// The title is its written text `title` and its spoken text `title_spoken`. A heading is the
/// `heading` and the `heading_spoken` of its chapter text. The spoken text has each `pronounce`
/// word and each word of the project lexicon in misaki's inline form, as each `say` has. So the
/// narrator reads a word in one way in all of the video. The words of the cue are the words of
/// the spoken text ([`aula_engine::words`]): spoken word i is written word i. `pauses` sets the
/// pause after each paragraph.
pub fn script(
    title: &str,
    title_spoken: &str,
    texts: &[ChapterText],
    pauses: Pauses,
) -> Vec<Vec<Line>> {
    let card = |text: &str, spoken: &str, kind, place| {
        let (text, spoken) = with_stop(text, spoken);
        let words = aula_engine::words(&spoken).into_iter().map(str::to_string).collect();
        Line::new(text, words, kind, place, pauses)
    };
    let mut chapters = vec![vec![card(title, title_spoken, Kind::Title, None)]];
    for t in texts {
        let place = |p: &Option<aula_engine::Place>| p.as_ref().map(ToString::to_string);
        let mut lines = vec![card(&t.heading, &t.heading_spoken, Kind::Heading, place(&t.place))];
        for p in &t.paragraphs {
            lines.push(Line::new(
                p.text(),
                p.spoken_words(),
                Kind::Paragraph,
                place(&p.place),
                pauses,
            ));
        }
        chapters.push(lines);
    }
    for last in chapters.iter_mut().filter_map(|c| c.last_mut()) {
        last.pause = last.pause.max(CHAPTER_GAP);
    }
    if let Some(last) = chapters.last_mut().and_then(|c| c.last_mut()) {
        last.pause = 0.0;
    }
    chapters
}

/// What the narrator spoke for one cue: the length of the speech and the start of each word.
#[derive(Clone, Debug)]
pub struct Spoken {
    /// Audio samples of the speech: [`LEAD_MARGIN`] before its first sound and [`TRAIL_MARGIN`]
    /// after its last sound.
    pub samples: i64,
    /// Seconds from the start of the speech to the start of each word of the cue
    /// ([`Line::words`]), in order. None in an estimate: it has no word times.
    pub starts: Option<Vec<f64>>,
    /// The number of words that the narrator spoke, after its text normalization (a number is
    /// its words: "1,024" is four). None when the narrator did not count them (an estimate).
    pub words: Option<usize>,
    /// Seconds from the start of the speech to the start of the samples of each sentence of the
    /// cue ([`Line::sentences`]), in order: before the first sound of the sentence, with its
    /// [`LEAD_MARGIN`]. None in an estimate: its first sentence starts with its speech.
    pub sentences: Option<Vec<f64>>,
}

/// The narration of a chapter from its script `lines` and the speech of each line (`spoken[i]`
/// speaks the words of `lines[i]`; the caller gives as many). Start i is the start of written
/// word i ([`aula_engine::words`] of the text). Each cue is its speech and its pause, one
/// after the other from sample 0; the audio ends after the pause of the last cue. The pause is
/// from the last sound of a speech to the first sound of the next. A speech with sentence starts
/// ([`Spoken::sentences`]: a voice of `pacedSpeech`) has its margins: [`LEAD_MARGIN`] before its
/// first sound and [`TRAIL_MARGIN`] after its last sound. So the silence after the samples of a
/// speech is the pause less the margins on each side of it, and never less than none. A speech
/// with no sentence starts (an estimate, a fake narrator) has no margins. After the last cue, the
/// next speech is of the same narrator: the first cue of the next chapter.
/// The caller puts the samples of each speech at its `speech_start_frame`. A speech with
/// another number of starts than its words is an error.
pub fn narration(lines: &[Line], spoken: &[Spoken], sample_rate: f64) -> Result<Narration, String> {
    // The margins of a speech, in samples: none when it has no sentence starts.
    let margins = |speech: &Spoken| match speech.sentences {
        Some(_) => (samples_of(LEAD_MARGIN, sample_rate), samples_of(TRAIL_MARGIN, sample_rate)),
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
        if let Some(starts) = &speech.starts {
            let written = aula_engine::words(&line.text);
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
                    start_frame: speech_start + (start * sample_rate).round() as i64,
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
                .map(|(&word, start)| Sentence {
                    word,
                    start_frame: speech_start + (start * sample_rate).round() as i64,
                })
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
            spoken: speech.words,
            start_frame: at,
            speech_start_frame: speech_start,
            end_frame: end,
            words,
            sentences,
        });
        before = Some((end, end - trail + (line.pause * sample_rate).floor() as i64));
        last_lead = lead;
    }
    let end_frame = before.map_or(0, |(end, sound)| end.max(sound - last_lead));
    Ok(Narration { sample_rate, end_frame, cues })
}

/// Characters per second of the sound of the aula-voice narrator: its clock (`time`) on the
/// paragraphs of `projects/`, with no pause between sentences. `packages/dev-scripts/test/estimate-rate.test.ts`
/// measures it again on each run, and fails when the estimate is more than 2 % from the narrator.
pub(crate) const CHARS_PER_SECOND: f64 = 19.5;
/// Audio samples per second of the estimate.
pub(crate) const ESTIMATE_RATE: f64 = 100.0;

/// The narration of a chapter estimated from its script `lines`, without running the narrator:
/// each cue speaks `CHARS_PER_SECOND`, with its pause between two sentences, and no word times
/// and no margins: so a chapter has the length of its narration. The web app uses it for
/// the length of a chapter until the chapter is narrated; the tests use it as a fixed clock.
pub fn estimate(lines: &[Line]) -> Narration {
    estimate_with(lines, CHARS_PER_SECOND)
}

/// [`estimate`] at `chars_per_second`: the estimate of a narrator of another language, whose
/// characters a second `aula-wasm` measures on its paragraphs (#1429).
pub fn estimate_with(lines: &[Line], chars_per_second: f64) -> Narration {
    let spoken: Vec<Spoken> = lines
        .iter()
        .map(|line| {
            let pauses = line.sentences.len().saturating_sub(1) as f64 * line.sentence_pause;
            let seconds = line.text.chars().count() as f64 / chars_per_second + pauses;
            Spoken {
                samples: (seconds * ESTIMATE_RATE).round() as i64,
                words: None,
                starts: None,
                sentences: None,
            }
        })
        .collect();
    narration(lines, &spoken, ESTIMATE_RATE).expect("an estimate has no word starts")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, kind: Kind) -> Line {
        Line::plain(text.into(), kind, None)
    }

    #[test]
    fn the_script_is_the_title_then_each_heading_and_paragraph() {
        use aula_engine::{ParagraphText, Place, Say};
        let at = Place::new("a.ts", 4, 3);
        let says =
            ["A line ends there.", "It then restarts."].map(|t| Say::plain(at.clone(), t)).to_vec();
        let text = ChapterText {
            place: Some(at.clone()),
            heading: "A line".into(),
            heading_spoken: "A line".into(),
            heading_plain: aula_engine::words("A line").into_iter().map(str::to_string).collect(),
            heading_readers: Vec::new(),
            metaphor: String::new(),
            paragraphs: vec![ParagraphText {
                place: Some(at),
                notes: vec![],
                says,
                moves: vec![],
                embeds: vec![],
            }],
        };
        let chapters = script("Lines!", "Lines!", &[text], Pauses::default());
        let texts: Vec<Vec<&str>> =
            chapters.iter().map(|c| c.iter().map(|l| l.text.as_str()).collect()).collect();
        assert_eq!(
            texts,
            [vec!["Lines!"], vec!["A line.", "A line ends there. It then restarts."]]
        );
        assert_eq!(chapters[1][1].kind, Kind::Paragraph);
        assert_eq!(chapters[1][0].place.as_deref(), Some("a.ts:4"));
        assert_eq!(chapters[0][0].place, None);
        // The title card is a chapter of its own: its pause is the gap between chapters.
        assert_eq!(chapters[0][0].pause, CHAPTER_GAP);
        assert_eq!(chapters[1][1].pause, 0.0);
    }

    /// The pauses of each cue of a script of `chapters` (the paragraph count of each chapter),
    /// with the pauses `set`.
    fn pauses(chapters: &[usize], set: Pauses) -> Vec<Vec<f64>> {
        use aula_engine::{ParagraphText, Place, Say};
        let at = Place::new("a.ts", 4, 3);
        let paragraph = || ParagraphText {
            place: Some(at.clone()),
            notes: vec![],
            says: vec![Say::plain(at.clone(), "Some words.")],
            moves: vec![],
            embeds: vec![],
        };
        let texts: Vec<ChapterText> = chapters
            .iter()
            .map(|&n| ChapterText {
                place: Some(at.clone()),
                heading: "A heading".into(),
                heading_spoken: "A heading".into(),
                heading_plain: aula_engine::words("A heading")
                    .into_iter()
                    .map(str::to_string)
                    .collect(),
                heading_readers: Vec::new(),
                metaphor: String::new(),
                paragraphs: (0..n).map(|_| paragraph()).collect(),
            })
            .collect();
        script("Title", "Title", &texts, set)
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
            Spoken {
                samples: 1000,
                words: None,
                starts: Some(vec![0.0]),
                sentences: Some(vec![0.0]),
            },
            Spoken {
                samples: 2000,
                words: None,
                starts: Some(vec![0.0, 0.5]),
                sentences: Some(vec![0.0]),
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
    fn the_last_sound_and_the_next_first_sound_are_the_pause_apart() {
        // Speeches of 150 + 500 + 200 samples at 1000 a second: the sound is samples 150 to 650.
        let spoken = || Spoken {
            samples: 850,
            words: None,
            starts: Some(vec![0.15, 0.4]),
            sentences: Some(vec![0.0]),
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

    #[test]
    fn each_sentence_start_reaches_its_cue() {
        let lines =
            [line("Next.", Kind::Heading), line("It runs. Then it stops.", Kind::Paragraph)];
        assert_eq!(lines[1].sentences, [0, 2]);
        let spoken = [
            Spoken {
                samples: 1000,
                words: None,
                starts: Some(vec![0.15]),
                sentences: Some(vec![0.0]),
            },
            Spoken {
                samples: 3000,
                words: None,
                starts: Some(vec![0.15, 0.4, 1.65, 1.8, 2.0]),
                sentences: Some(vec![0.0, 1.5]),
            },
        ];
        let n = narration(&lines, &spoken, 1000.0).unwrap();
        let at = n.cues[1].speech_start_frame;
        let sentences: Vec<(usize, i64)> =
            n.cues[1].sentences.iter().map(|s| (s.word, s.start_frame - at)).collect();
        assert_eq!(sentences, [(0, 0), (2, 1500)]);
        // An estimate has its first sentence only, at the start of its speech.
        let e = estimate(&lines);
        let first: Vec<(usize, i64)> =
            e.cues[1].sentences.iter().map(|s| (s.word, s.start_frame)).collect();
        assert_eq!(first, [(0, e.cues[1].speech_start_frame)]);
        // Another number of sentence starts is an error.
        let mut wrong = spoken.clone();
        wrong[1].sentences = Some(vec![0.0]);
        assert_eq!(
            narration(&lines, &wrong, 1000.0).unwrap_err(),
            "the narrator gave 1 sentence starts for the 2 sentences of \"It runs. Then it stops.\""
        );
    }

    #[test]
    fn a_speech_with_another_number_of_starts_is_an_error() {
        let lines = [line("A line.", Kind::Paragraph)];
        for starts in [vec![0.0], vec![0.0, 0.5, 0.7], vec![]] {
            let spoken = [Spoken {
                samples: 2000,
                words: None,
                starts: Some(starts.clone()),
                sentences: None,
            }];
            let error = narration(&lines, &spoken, 1000.0).unwrap_err();
            assert_eq!(
                error,
                format!(
                    "the narrator gave {} word starts for the 2 words of \"A line.\"",
                    starts.len()
                )
            );
        }
    }

    /// The narration of the one paragraph cue of `says`, with word i of the narrator at
    /// second i.
    fn narrated(says: Vec<aula_engine::Say>) -> (Line, Narration) {
        use aula_engine::{ParagraphText, Place};
        let at = Place::new("a.ts", 4, 3);
        let text = ChapterText {
            place: Some(at.clone()),
            heading: "Files".into(),
            heading_spoken: "[Files](/fˈIlz/)".into(),
            heading_plain: aula_engine::words("Files").into_iter().map(str::to_string).collect(),
            heading_readers: Vec::new(),
            metaphor: String::new(),
            paragraphs: vec![ParagraphText {
                place: Some(at),
                notes: vec![],
                says,
                moves: vec![],
                embeds: vec![],
            }],
        };
        // The heading has a reading (`pronounce` or the project lexicon).
        let chapters = script("Sizes", "Sizes", &[text], Pauses::default());
        assert_eq!(chapters[0][0].words, ["Sizes."]);
        assert_eq!(chapters[1][0].text, "Files.");
        assert_eq!(chapters[1][0].words, ["[Files](/fˈIlz/)."]);
        // The word time of the heading is on its written word.
        let heading = narration(
            std::slice::from_ref(&chapters[1][0]),
            &[Spoken { samples: 900, words: None, starts: Some(vec![0.25]), sentences: None }],
            1000.0,
        )
        .unwrap();
        assert_eq!(heading.cues[0].text, "Files.");
        assert_eq!(heading.cues[0].words[0].text, "Files.");
        let cue = chapters[1][1].clone();
        let starts = (0..cue.words.len()).map(|i| i as f64).collect();
        let n = narration(
            std::slice::from_ref(&cue),
            &[Spoken { samples: 20000, words: None, starts: Some(starts), sentences: None }],
            1000.0,
        )
        .unwrap();
        (cue, n)
    }

    #[test]
    fn a_pronounce_word_has_the_time_of_its_spoken_word() {
        use aula_engine::{Place, Say};
        let at = Place::new("a.ts", 4, 3);
        let (cue, n) = narrated(vec![
            Say::plain(at.clone(), "So:"),
            Say {
                place: at,
                text: "the file is 4 GB, not 3.".into(),
                spoken: "the file is 4 [GB](/ɡˈɪɡə bˌIts/), not 3.".into(),
                plain: Vec::new(),
                readers: Vec::new(),
            },
        ]);
        assert_eq!(cue.text, "So: the file is 4 GB, not 3.");
        assert_eq!(
            cue.words,
            ["So:", "the", "file", "is", "4", "[GB](/ɡˈɪɡə bˌIts/),", "not", "3."]
        );
        let words: Vec<(&str, i64)> =
            n.cues[0].words.iter().map(|w| (w.text.as_str(), w.start_frame)).collect();
        assert_eq!(
            words,
            [
                ("So:", 0),
                ("the", 1000),
                ("file", 2000),
                ("is", 3000),
                ("4", 4000),
                ("GB,", 5000),
                ("not", 6000),
                ("3.", 7000)
            ]
        );
    }

    #[test]
    fn a_pronounce_word_after_an_emoji_has_the_time_of_its_spoken_word() {
        use aula_engine::{Place, Say};
        let at = Place::new("a.ts", 4, 3);
        let (cue, n) = narrated(vec![
            Say::plain(at.clone(), "🙂 Look:"),
            Say {
                place: at.clone(),
                text: "𝑥 is 4 GB.".into(),
                spoken: "𝑥 is 4 [GB](/ɡˈɪɡə bˌIts/).".into(),
                plain: Vec::new(),
                readers: Vec::new(),
            },
            Say::plain(at, "Then 🙂 stop."),
        ]);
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
    fn a_title_with_a_pronounce_word_shows_the_written_word_and_ends_with_a_stop() {
        let chapters =
            script("The GB story", "The [GB](/ɡɹˈAt bɹˈɪtᵊn/) story", &[], Pauses::default());
        let title = &chapters[0][0];
        assert_eq!(title.text, "The GB story.");
        assert_eq!(title.words, ["The", "[GB](/ɡɹˈAt bɹˈɪtᵊn/)", "story."]);
        // The word time of the pronounce word is on its written word: word i at second i.
        let n = narration(
            std::slice::from_ref(title),
            &[Spoken {
                samples: 3000,
                words: None,
                starts: Some(vec![0.0, 1.0, 2.0]),
                sentences: None,
            }],
            1000.0,
        )
        .unwrap();
        let words: Vec<(&str, i64)> =
            n.cues[0].words.iter().map(|w| (w.text.as_str(), w.start_frame)).collect();
        assert_eq!(words, [("The", 0), ("GB", 1000), ("story.", 2000)]);
    }

    #[test]
    fn an_empty_title_or_heading_does_not_become_a_lone_stop() {
        let empty = ChapterText {
            place: None,
            heading: String::new(),
            heading_spoken: String::new(),
            heading_plain: vec![],
            heading_readers: Vec::new(),
            metaphor: String::new(),
            paragraphs: vec![],
        };
        let chapters = script("", "", &[empty], Pauses::default());
        assert_eq!(chapters[0][0].text, "");
        assert!(chapters[0][0].words.is_empty());
        assert_eq!(chapters[1][0].text, "");
        assert!(chapters[1][0].words.is_empty());
    }
}
