//! The narration script (the card and the paragraphs of each chapter, the intro first), the narration of a chapter from what the narrator spoke, and its estimate
//! from the script when it is not narrated.

use std::ops::Range;

use aula_contract::NarrationLanguage;
use aula_diagnostic::plural;
use aula_timing::narration::{Narration, NarrationCue, Sentence, Spoken, Word, sample_at};

use crate::pace::{LEAD_MARGIN, TRAIL_MARGIN};
use aula_timing::{ChapterText, Clock};
use serde::{Deserialize, Serialize};

/// What a cue of the narration script is: it sets the pauses.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CueKind {
    /// The title of the video: the card of the intro.
    Title,
    /// A chapter heading.
    Heading,
    /// A paragraph: its `say` texts joined with one space.
    Paragraph,
}

/// One cue of the narration script.
#[derive(Clone, Debug, PartialEq)]
pub struct ScriptLine {
    /// The text as written: the word times are on its words ([`aula_timing::words`]).
    pub text: String,
    /// The words that the narrator speaks, one for each word of `text`, and none for a cue that is not [spoken](Self::spoken): each `pronounce` word
    /// and each word of the project lexicon is in the inline form (`[word](/phonemes/)`). The narrator gives the start of each.
    pub words: Vec<String>,
    /// What it is.
    pub kind: CueKind,
    /// Whether the narrator speaks it. The theme decides it for the cards ([`ScriptOptions`]), and a paragraph is always spoken. A cue
    /// that nobody speaks has a text and a time, and no words and no sentences. On its clock, [`NarrationCue::has_speech`] has the answer.
    pub spoken: bool,
    /// The seconds that the voice needs to say a card that nobody speaks: a viewer reads it in this time. 0 for a cue that is spoken.
    pub read_seconds: f64,
    /// Seconds of silence after it, from its last sound to the first sound of the next cue: 1 after the title and the
    /// last paragraph of a chapter, 1.5 after a heading, 1.1 after a card that nobody speaks, and the pause between paragraphs of [`ScriptOptions`] after each other one. A paragraph can have
    /// its own pause in place of these. The last cue of the video has none. The
    /// margins of each speech ([`LEAD_MARGIN`], [`TRAIL_MARGIN`]) are part of the pause, so it
    /// is [`ScriptOptions::SMALLEST`] or more.
    pub pause: f64,
    /// The first word of each sentence ([`sentence_starts`]): the narrator puts `sentence_pause` seconds between two sentences, from the last
    /// sound of one to the first sound of the next.
    pub sentences: Vec<usize>,
    /// Seconds between two sentences of the cue (the pause between sentences of [`ScriptOptions`]).
    pub sentence_pause: f64,
}

/// Seconds in which a card comes in. The cue of a card that nobody speaks has these seconds, and then the time to read it
/// ([`ScriptLine::read_seconds`]).
const CARD_COMES_IN: f64 = 0.8;
/// Seconds after a card that nobody speaks. The `m.card` of `@beff/aula` is gone 1.0 second after its cue ends (it holds
/// 0.3 s, then fades out in 0.7 s), and 0.1 seconds are for the lead of the first move.
const SILENT_CARD_PAUSE: f64 = 1.1;
/// Seconds of silence after a heading: the card goes in 1.0 second, then 0.5 s before the first word. The first word must not
/// come before the card is gone: if it does, the narration waits for the card.
const HEADING_PAUSE: f64 = 1.5;
/// Seconds of silence at the end of a chapter, before the next chapter: the pause of its last cue (the title, or the last
/// paragraph), when that has none of its own. It is at the end of the chapter, so a chapter starts at once when the viewer picks it.
const CHAPTER_GAP: f64 = 1.0;

/// The options of `theme.narration` that decide the script. A pause is in seconds, from the last sound to the next first sound.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScriptOptions {
    /// Whether the narrator speaks the title of the video (`speakTitle`).
    pub speak_title: bool,
    /// Whether the narrator speaks the heading of each chapter (`speakHeadings`).
    pub speak_headings: bool,
    /// The pause between two paragraphs of a chapter (`paragraphPauseSeconds`).
    pub paragraph_pause: f64,
    /// The pause between two sentences of a cue (`sentencePauseSeconds`): the narrator puts it ([`ScriptLine::words`] are spoken as
    /// one).
    pub sentence_pause: f64,
}

impl ScriptOptions {
    /// Those of the default theme.
    pub const DEFAULT: Self =
        Self { speak_title: true, speak_headings: true, paragraph_pause: 2.0, sentence_pause: 1.0 };
    /// The shortest pause between two cues or two sentences: the margins of the speech on its two sides.
    pub const SMALLEST: f64 = LEAD_MARGIN + TRAIL_MARGIN;
}

/// The first word of each sentence of a paragraph with the texts `says`, one for each `say`. A sentence ends only at the end
/// of a `say` ([ADR 86](../../docs/adr/86-unclear-text-is-an-error-an-unsure-sound-is-a-warning.md)): of one whose text ends
/// with a final mark.
pub fn sentence_starts<'a>(says: impl IntoIterator<Item = &'a str>) -> Vec<usize> {
    let mut out = Vec::new();
    let (mut word, mut is_end) = (0, true);
    for say in says {
        let count = aula_timing::words(say).len();
        if count == 0 {
            continue;
        }
        if is_end {
            out.push(word);
        }
        word += count;
        is_end = aula_text_to_words::ends_sentence(say);
    }
    out
}

impl ScriptLine {
    /// The words of each sentence, in order.
    pub fn sentence_words(&self) -> impl Iterator<Item = Range<usize>> + '_ {
        let words = aula_timing::words(&self.text).len();
        let ends = self.sentences.iter().skip(1).copied().chain([words]);
        self.sentences.iter().zip(ends).map(|(&start, end)| start..end)
    }

    /// The sample, at `rate` samples a second, where the speech after this card starts in its chapter. None for a cue that is spoken: its
    /// speech has the answer.
    #[must_use]
    pub fn silent_card(&self, rate: f64) -> Option<i64> {
        let clock = Clock { rate, fps: aula_timing::FPS };
        let after = clock.samples(self.pause) - clock.samples(LEAD_MARGIN);
        (!self.spoken).then(|| self.silence(&clock) + after)
    }

    /// The samples of the cue of this card, which nobody speaks.
    fn silence(&self, clock: &Clock) -> i64 {
        clock.samples(CARD_COMES_IN + self.read_seconds)
    }

    /// The cue of the texts `says`, spoken as they are written.
    #[cfg(test)]
    fn plain(says: &[&str], kind: CueKind) -> ScriptLine {
        let mut line = [Text::of_says(says.iter().copied()).line(kind)];
        set_pauses(&mut line, ScriptOptions::DEFAULT);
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
    /// The first word of each sentence ([`sentence_starts`]).
    pub sentences: Vec<usize>,
    /// The pause of a paragraph that has one of its own ([`aula_timing::ParagraphText::pause`]).
    pub pause: Option<f64>,
    /// That of a card that nobody speaks ([`ScriptLine::read_seconds`]).
    pub read_seconds: f64,
}

impl Text {
    /// The text `text` of one sentence, spoken as it is written.
    pub fn written(text: &str) -> Text {
        Text::of_says([text])
    }

    /// The text of a paragraph with the texts `says`, one for each `say`, spoken as they are written.
    pub fn of_says<'a>(says: impl IntoIterator<Item = &'a str>) -> Text {
        let says: Vec<&str> = says.into_iter().collect();
        let sentences = sentence_starts(says.iter().copied());
        let text = says.join(" ");
        let words = aula_timing::words(&text).into_iter().map(str::to_string).collect();
        Text { text, words, sentences, ..Text::default() }
    }

    /// The cue of a card (the title or a heading). When the narrator speaks it, it ends with a period when the written text
    /// has no final mark.
    fn card(mut self, kind: CueKind, spoken: bool) -> ScriptLine {
        self.text = self.text.trim().to_string();
        if !spoken {
            let read_seconds = self.read_seconds;
            let (words, sentences) = (vec![], vec![]);
            return ScriptLine { spoken, read_seconds, words, sentences, ..self.line(kind) };
        }
        if !self.text.is_empty() && !aula_text_to_words::ends_sentence(&self.text) {
            self.text.push('.');
            if let Some(last) = self.words.last_mut() {
                last.push('.');
            }
        }
        self.line(kind)
    }

    /// The cue with no pauses: [`pace`] sets them.
    fn line(self, kind: CueKind) -> ScriptLine {
        ScriptLine {
            text: self.text,
            words: self.words,
            kind,
            spoken: true,
            read_seconds: 0.0,
            pause: 0.0,
            sentences: self.sentences,
            sentence_pause: 0.0,
        }
    }
}

/// The texts of a chapter: its card, then its paragraphs.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Texts {
    /// The heading. That of the intro is the title of the video.
    pub heading: Text,
    /// The text of each paragraph.
    pub paragraphs: Vec<Text>,
}

impl Texts {
    /// The texts of `chapter`, spoken as they are written.
    pub fn written(chapter: &ChapterText) -> Texts {
        let paragraph = |p: &aula_timing::ParagraphText| Text {
            pause: p.pause,
            ..Text::of_says(p.says.iter().map(|say| say.text.as_str()))
        };
        Texts {
            heading: Text::written(&chapter.heading),
            paragraphs: chapter.paragraphs.iter().map(paragraph).collect(),
        }
    }
}

/// The narration script of a video, one list of cues for each of `chapters`, the intro first: its card (the title of the
/// video, or the heading) and the text of each paragraph. `options` says
/// which cards are spoken, and sets the pause after each paragraph with no pause of its own.
pub fn script(chapters: Vec<Texts>, options: ScriptOptions) -> Vec<Vec<ScriptLine>> {
    let mut out = Vec::new();
    let mut own: Vec<Vec<Option<f64>>> = Vec::new();
    for (number, Texts { heading, paragraphs }) in chapters.into_iter().enumerate() {
        own.push(std::iter::once(None).chain(paragraphs.iter().map(|p| p.pause)).collect());
        let (kind, spoken) = match number {
            0 => (CueKind::Title, options.speak_title),
            _ => (CueKind::Heading, options.speak_headings),
        };
        let mut lines = vec![heading.card(kind, spoken)];
        lines.extend(paragraphs.into_iter().map(|p| p.line(CueKind::Paragraph)));
        out.push(lines);
    }
    pace(&mut out, &own, options);
    out
}

/// Sets the pauses of each cue of `chapters` from the `options` of the theme and the own pause of each cue.
fn pace(chapters: &mut [Vec<ScriptLine>], own: &[Vec<Option<f64>>], options: ScriptOptions) {
    for (lines, own) in chapters.iter_mut().zip(own) {
        set_pauses(lines, options);
        if let Some(last) = lines.last_mut().filter(|last| last.spoken) {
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
fn set_pauses(lines: &mut [ScriptLine], options: ScriptOptions) {
    for line in lines {
        line.pause = match line.kind {
            _ if !line.spoken => SILENT_CARD_PAUSE,
            CueKind::Title => CHAPTER_GAP,
            CueKind::Heading => HEADING_PAUSE,
            CueKind::Paragraph => options.paragraph_pause,
        };
        line.sentence_pause = options.sentence_pause;
    }
}

/// The narration of a chapter from its script `lines` and the speech of each line (`spoken[i]`
/// speaks the words of `lines[i]`; the caller gives as many, and that of a line that is not
/// [spoken](ScriptLine::spoken) is not read). Start i is the start of written
/// word i ([`aula_timing::words`] of the text). Each cue is its speech and its pause, one
/// after the other from sample 0; the audio ends after the pause of the last cue. The pause is
/// from the last sound of a speech to the first sound of the next. A speech with sentence starts
/// ([`Spoken::sentences`]: a voice) has its margins: [`LEAD_MARGIN`] before its
/// first sound and [`TRAIL_MARGIN`] after its last sound. So the silence after the samples of a
/// speech is the pause less the margins on each side of it, and never less than none. A speech
/// with no sentence starts (an estimate, a fake narrator) has no margins. The whole pause
/// after the last cue is in this chapter.
/// The caller puts the samples of each speech at its `speech_start`. A speech with
/// another number of starts than its words is an error.
pub fn narration(
    lines: &[ScriptLine],
    spoken: &[Spoken],
    sample_rate: f64,
) -> Result<Narration, String> {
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
        let silence = (!line.spoken).then(|| Spoken::silence(line.silence(&clock)));
        let speech = silence.as_ref().unwrap_or(speech);
        let (lead, trail) = margins(speech);
        let speech_start = before.map_or(0, |(end, sound)| end.max(sound - lead));
        let end = speech_start + speech.samples;
        let mut words = Vec::new();
        if let Some(starts) = &speech.words {
            let written = aula_timing::words(&line.text);
            if starts.len() != line.words.len() || written.len() != line.words.len() {
                return Err(format!(
                    "the narrator gave {} for the {} of {:?}",
                    plural(starts.len(), "word start", "word starts"),
                    plural(written.len(), "word", "words"),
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
        let mut cue = NarrationCue {
            text: line.text.clone(),
            spoken: speech.spoken,
            speech_start,
            end,
            words,
            sentences: vec![],
        };
        cue.sentences = match &speech.sentences {
            Some(starts) if starts.len() != line.sentences.len() => {
                return Err(format!(
                    "the narrator gave {} for the {} of {:?}",
                    plural(starts.len(), "sentence start", "sentence starts"),
                    plural(line.sentences.len(), "sentence", "sentences"),
                    line.text
                ));
            }
            Some(starts) => line
                .sentences
                .iter()
                .zip(starts)
                .map(|(&word, start)| Sentence { word, start: speech_start + start })
                .collect(),
            None => {
                let start = |word| if word == 0 { speech_start } else { sample_at(&cue, word) };
                line.sentences.iter().map(|&word| Sentence { word, start: start(word) }).collect()
            }
        };
        cues.push(cue);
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
const ESTIMATE_RATE: f64 = 100.0;

/// The characters a second of the voice of aula that speaks `language`.
fn chars_per_second(language: NarrationLanguage) -> f64 {
    match language {
        NarrationLanguage::En => CHARS_PER_SECOND,
        NarrationLanguage::PtBr => PT_CHARS_PER_SECOND,
        NarrationLanguage::Es => ES_CHARS_PER_SECOND,
    }
}

/// The narration of a chapter in `language` estimated from its script `lines`, without running the narrator:
/// each cue has the speed of the voice of the language, a card that nobody speaks too, with its pause between two sentences, and no word times
/// and no margins: so a chapter has the length of its narration. It is for [`estimate_seconds`] and for tests: a video has the
/// times of a voice.
pub fn estimate(lines: &[ScriptLine], language: NarrationLanguage) -> Narration {
    let chars_per_second = chars_per_second(language);
    let said = |line: &ScriptLine| line.text.chars().count() as f64 / chars_per_second;
    let lines: Vec<ScriptLine> = lines
        .iter()
        .map(|line| ScriptLine {
            read_seconds: if line.spoken { 0.0 } else { said(line) },
            ..line.clone()
        })
        .collect();
    let spoken: Vec<Spoken> = lines
        .iter()
        .map(|line| {
            let pauses = line.sentences.len().saturating_sub(1) as f64 * line.sentence_pause;
            let seconds = said(line) + pauses;
            Spoken {
                samples: Clock { rate: ESTIMATE_RATE, fps: aula_timing::FPS }.samples(seconds),
                words: None,
                sentences: None,
                spoken: None,
            }
        })
        .collect();
    narration(&lines, &spoken, ESTIMATE_RATE).expect("an estimate has no word starts")
}

/// The seconds of the narration of a video, from the script `chapters`: the [`estimate`] of each chapter, with 1 second or
/// more for each sentence.
pub fn estimate_seconds(chapters: &[Vec<ScriptLine>], language: NarrationLanguage) -> f64 {
    let chars_per_second = chars_per_second(language);
    let missing = |line: &ScriptLine| -> f64 {
        let words = aula_timing::words(&line.text);
        let sentence = |sentence: Range<usize>| {
            let chars = words[sentence].join(" ").chars().count();
            (1.0 - chars as f64 / chars_per_second).max(0.0)
        };
        line.sentence_words().map(sentence).sum()
    };
    let chapter = |lines: &Vec<ScriptLine>| {
        let estimate = estimate(lines, language);
        estimate.end as f64 / ESTIMATE_RATE + lines.iter().map(missing).sum::<f64>()
    };
    chapters.iter().map(chapter).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, kind: CueKind) -> ScriptLine {
        ScriptLine::plain(&[text], kind)
    }

    #[test]
    fn a_sentence_ends_only_at_the_end_of_a_say() {
        for (says, starts) in [
            (&["A bank owns loans.", "On the other side,", "it has debts."][..], &[0, 4][..]),
            // A point inside a `say` ends nothing: the text step has the error.
            (&["It ends. It starts.", "“Why?”", "", "Then it goes on"], &[0, 4, 5]),
            (&["It goes on", "and on"], &[0]),
            (&["", " "], &[]),
        ] {
            assert_eq!(sentence_starts(says.iter().copied()), starts, "{says:?}");
        }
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
            script(vec![titled("Lines!"), Texts::written(&text)], ScriptOptions::DEFAULT);
        let texts: Vec<Vec<&str>> =
            chapters.iter().map(|c| c.iter().map(|l| l.text.as_str()).collect()).collect();
        assert_eq!(
            texts,
            [vec!["Lines!"], vec!["A line.", "A line ends there. It then restarts."]]
        );
        assert_eq!(chapters[1][1].kind, CueKind::Paragraph);
        // The intro is a chapter of its own: its pause is the gap between chapters.
        assert_eq!(chapters[0][0].pause, CHAPTER_GAP);
        assert_eq!(chapters[1][1].pause, 0.0);
    }

    /// An intro that is only the title `title`.
    fn titled(title: &str) -> Texts {
        Texts { heading: Text::written(title), paragraphs: vec![] }
    }

    /// The pauses of each cue of a script of `chapters` (the paragraph count of each chapter),
    /// with the pauses `set`.
    fn pauses(chapters: &[usize], set: ScriptOptions) -> Vec<Vec<f64>> {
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
        let intro = [titled("Title")];
        script(intro.into_iter().chain(texts.iter().map(Texts::written)).collect(), set)
            .iter()
            .map(|c| c.iter().map(|l| l.pause).collect())
            .collect()
    }

    #[test]
    fn the_pause_between_chapters_is_at_the_end_of_a_chapter() {
        // An intro with only the title, a chapter of two paragraphs, a chapter of only a heading, and a last
        // chapter of one paragraph: the last cue of each chapter has the gap between chapters,
        // and the last cue of the video has none.
        let set = ScriptOptions::DEFAULT;
        assert_eq!(
            pauses(&[2, 0, 1], set),
            [vec![1.0], vec![1.5, 2.0, 1.0], vec![1.0], vec![1.5, 0.0]]
        );
        // A video whose last chapter is only a heading.
        assert_eq!(pauses(&[1, 0], set), [vec![1.0], vec![1.5, 1.0], vec![0.0]]);
    }

    #[test]
    fn a_paragraph_has_the_set_pause_and_the_other_cues_keep_theirs() {
        let set = ScriptOptions { paragraph_pause: 3.25, ..ScriptOptions::DEFAULT };
        // The last cue of a chapter has the gap between chapters, with a longer and with a shorter pause of the theme.
        assert_eq!(pauses(&[2, 1], set), [vec![1.0], vec![1.5, 3.25, 1.0], vec![1.5, 0.0]]);
        let short = ScriptOptions { paragraph_pause: 0.25, ..ScriptOptions::DEFAULT };
        assert_eq!(pauses(&[2, 1], short), [vec![1.0], vec![1.5, 0.25, 1.0], vec![1.5, 0.0]]);
    }

    #[test]
    fn the_hook_comes_1_second_after_the_title_and_the_gap_between_chapters_is_after_the_hook() {
        let chapter =
            |text: &str| Texts { paragraphs: vec![Text::written("A line.")], ..titled(text) };
        let chapters = script(vec![chapter("Title"), chapter("Heading")], ScriptOptions::DEFAULT);
        let pauses: Vec<Vec<f64>> =
            chapters.iter().map(|c| c.iter().map(|l| l.pause).collect()).collect();
        assert_eq!(pauses, [vec![1.0, 1.0], vec![1.5, 0.0]]);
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
        let set = ScriptOptions { paragraph_pause: 3.0, ..ScriptOptions::DEFAULT };
        let made: Vec<Vec<f64>> = script(
            [titled("Title")].into_iter().chain(texts.iter().map(Texts::written)).collect(),
            set,
        )
        .iter()
        .map(|c| c.iter().map(|l| l.pause).collect())
        .collect();
        // The own pause of the last paragraph of a chapter wins over the gap, and the end of the video has no pause.
        assert_eq!(made, [vec![1.0], vec![1.5, 5.0, 3.0, 0.0, 0.5], vec![1.5, 0.0]]);
    }

    #[test]
    fn the_estimate_starts_at_once_and_has_one_speed() {
        let n = estimate(
            &[line("Next.", CueKind::Heading), line("A line.", CueKind::Paragraph)],
            NarrationLanguage::En,
        );
        // The speech of the heading at once, then the pause after it (1.5 s). An estimate has no margins.
        let heading = (5.0 / CHARS_PER_SECOND * 100.0f64).round() as i64;
        assert_eq!((n.cues[0].speech_start, n.cues[0].end), (0, heading));
        assert_eq!(
            n.cues[1].end - n.cues[1].speech_start,
            (7.0 / CHARS_PER_SECOND * 100.0f64).round() as i64
        );
        assert_eq!(n.cues[1].speech_start, heading + 150);
        assert_eq!(n.end, n.cues[1].end + 200);
    }

    #[test]
    fn the_estimate_has_the_pause_between_sentences() {
        let says = ["It runs.", "Then it stops.", "Done."];
        let mut one = ScriptLine::plain(&says, CueKind::Paragraph);
        assert_eq!(one.sentences, [0, 2, 5]);
        one.sentence_pause = 0.75;
        let n = estimate(&[one], NarrationLanguage::En);
        // 29 characters, and two pauses of 0.75 s.
        let seconds = 29.0 / CHARS_PER_SECOND + 1.5;
        assert_eq!(n.cues[0].end, (seconds * 100.0f64).round() as i64);
    }

    #[test]
    fn a_narration_puts_each_speech_after_the_pause_of_the_cue_before() {
        let lines = [line("Next.", CueKind::Title), line("A line.", CueKind::Paragraph)];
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
        // pause.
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

    /// An intro with only the title, then a chapter with a heading and a paragraph, with these two options, at 1000 samples a second.
    fn cards(speak_title: bool, speak_headings: bool) -> [Narration; 2] {
        // A card that nobody speaks needs 1 second.
        let silent = |text| Text { read_seconds: 1.0, ..Text::written(text) };
        let heading = silent("It runs, then stops");
        let chapter = Texts { heading, paragraphs: vec![Text::written("A line.")] };
        let options = ScriptOptions { speak_title, speak_headings, ..ScriptOptions::DEFAULT };
        let chapters = script(
            vec![Texts { heading: silent("A title"), paragraphs: vec![] }, chapter],
            options,
        );
        // A speech of 850 samples, with the margin of 150 samples before its first sound.
        let speech = |line: &ScriptLine| {
            let starts = |count: usize| Some((0..count as i64).map(|n| 150 + n).collect());
            let (words, sentences) = (starts(line.words.len()), starts(line.sentences.len()));
            Spoken { samples: 850, spoken: Some(line.words.len()), words, sentences }
        };
        let made = |lines: &Vec<ScriptLine>| {
            narration(lines, &lines.iter().map(speech).collect::<Vec<_>>(), 1000.0).unwrap()
        };
        [made(&chapters[0]), made(&chapters[1])]
    }

    #[test]
    fn a_card_that_is_spoken_has_its_words() {
        let [title, chapter] = cards(true, true);
        let [card] = &title.cues[..] else { panic!("{:?}", title.cues) };
        assert_eq!(
            (card.text.as_str(), card.words.len(), card.has_speech()),
            ("A title.", 2, true)
        );
        // The last sound is at 650, and the silence after it is 1 second.
        assert_eq!((card.end, title.end), (850, 1650));
        let [card, first] = &chapter.cues[..] else { panic!("{:?}", chapter.cues) };
        assert_eq!((card.text.as_str(), card.end), ("It runs, then stops.", 850));
        assert_eq!((card.words.len(), card.sentences.len(), card.has_speech()), (4, 1, true));
        assert_eq!(first.words[0].start, 650 + 1500);
    }

    #[test]
    fn a_card_that_is_not_spoken_has_a_time_and_no_words_and_the_first_sound_is_1_1_seconds_after_it()
     {
        let [title, chapter] = cards(false, false);
        for card in [&title.cues[0], &chapter.cues[0]] {
            assert_eq!((card.speech_start, card.end, card.has_speech()), (0, 1800, false));
            assert!(card.words.is_empty() && card.sentences.is_empty());
        }
        assert_eq!((title.cues[0].text.as_str(), title.end), ("A title", 2900));
        assert_eq!(chapter.cues[0].text, "It runs, then stops");
        let first = &chapter.cues[1];
        assert_eq!((first.words[0].start, first.has_speech()), (2900, true));
        // Each option is for its own card.
        let speech = |made: [Narration; 2]| made.map(|one| one.cues[0].has_speech());
        assert_eq!(speech(cards(true, false)), [true, false]);
        assert_eq!(speech(cards(false, true)), [false, true]);
    }

    #[test]
    fn a_narration_has_the_start_of_each_sentence_and_needs_all_the_starts() {
        let lines = [ScriptLine::plain(&["It runs.", "Then stops."], CueKind::Paragraph)];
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
            r#"the narrator gave 1 sentence start for the 2 sentences of "It runs. Then stops.""#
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
            let mut first = line("A line.", CueKind::Paragraph);
            first.pause = pause;
            let lines = [first, line("A line.", CueKind::Paragraph)];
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
    fn narrated(paragraph: Text) -> (ScriptLine, Narration) {
        let heading = Text { words: vec!["[Files](/fˈIlz/)".into()], ..Text::written("Files") };
        let title = Texts { heading, paragraphs: vec![] };
        let chapter = Texts { heading: Text::written("Sizes"), paragraphs: vec![paragraph] };
        // The title has a reading (the project lexicon).
        let chapters = script(vec![title, chapter], ScriptOptions::DEFAULT);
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
        let chapters = script(vec![Texts::default(), Texts::default()], ScriptOptions::DEFAULT);
        assert_eq!(chapters[0][0].text, "");
        assert!(chapters[0][0].words.is_empty());
        assert_eq!(chapters[1][0].text, "");
        assert!(chapters[1][0].words.is_empty());
    }
}
