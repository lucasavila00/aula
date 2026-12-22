//! The captions of a video, laid out once here for the player, the export and the SRT file.
//!
//! The blocks: the written words of each cue of a chapter, in blocks that end at the end of a
//! sentence (the sentence rule of `aula_script::sentences`: "e.g." does not end one, "…" does),
//! or before a word that would not fit on two lines. A block is one or two lines
//! ([`break_lines`]). The times are on the video timeline: a block from the start of its first
//! word to the start of the word after its last (the end of the cue for the last). An estimate
//! has no word times: the speech of a cue is shared by its words.
//!
//! The picture: one caption block as the draw commands of a frame, in the pixels of the scene
//! (854×480): the engine's text and rounded rectangle, recorded and sampled as a scene is. The
//! player paints them with Canvas 2D after the frame, and the export with vello_cpu. The size
//! scales the box and its lines; it does not break them again.
//!
//! The look: the house font at the normal weight (400), whatever the weight of the body text;
//! the size small 15, medium 18 or large 24 pixels of a picture 860 pixels high, so the medium
//! text of an export is about 2 % of the height; the line height 1.35; the lines centred; the box
//! black at the opacity 0xc7 / 255, with the padding 4 by 12 and the radius 6 in the same pixels,
//! its bottom edge 8 % of the height above the bottom of the frame, inside the caption band
//! (`CAPTION_BAND`). White text or yellow text; with a mark, the other words are dimmer.
//!
//! The size on a screen: a player of any height shows the caption at the size of a player
//! [`EXPORT_HEIGHT`] (1080) CSS pixels high, which is the export's picture. So small is about
//! 18.8, medium 22.6 and large 30.1 CSS pixels, on a phone, on a desktop and in full screen. When
//! a line is wider than 90 % of a small player, the words of the block break into more lines.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use aula_mobject::color::{BLACK, Color};
use aula_mobject::fonts::NORMAL;
use aula_mobject::shapes::rounded_rectangle;
use aula_mobject::text::{
    EM_PER_SIZE, FaceStyle, FontError, HOUSE, TextStyle, shape_text, text_styled, text_width,
};
use aula_mobject::{PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_scene::{Recording, Sampler};
use aula_stage::Clock;
use aula_stage::narration::Narration;
use aula_stage::timeline::{Time, VideoChapter};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::lexicon::FrontEnd;

/// The widest line of a caption block, in ems of the house font: about 42 characters.
pub(crate) const LINE_EMS: f64 = 21.0;

/// One caption block: its start and end on the video timeline, the video frames of its chapter
/// that show it (`from..to`, indices of `VideoChapter::frames`), its one or two lines, and each
/// written word with the start of its speech (none in an estimate).
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Block {
    pub(crate) start: Time,
    pub(crate) end: Time,
    pub(crate) from: u32,
    pub(crate) to: u32,
    pub(crate) lines: Vec<String>,
    pub(crate) words: Vec<(String, Option<Time>)>,
}

/// The house font at the normal weight.
fn house() -> FaceStyle {
    FaceStyle { font: Some(HOUSE.to_string()), weight: Some(NORMAL), ..Default::default() }
}

/// The width in ems of `face` of the words `from..to` on one line, each line shaped once, and
/// the widest line in ems (`limit`).
pub(crate) struct Widths<'a> {
    words: &'a [&'a str],
    face: FaceStyle,
    pub(crate) limit: f64,
    known: HashMap<(usize, usize), f64>,
}

impl<'a> Widths<'a> {
    pub(crate) fn new(words: &'a [&'a str], face: FaceStyle, limit: f64) -> Self {
        Widths { words, face, limit, known: HashMap::new() }
    }
    fn width(&mut self, from: usize, to: usize) -> Result<f64, FontError> {
        if let Some(w) = self.known.get(&(from, to)) {
            return Ok(*w);
        }
        let w = text_width(&self.words[from..to].join(" "), &self.face)?;
        self.known.insert((from, to), w);
        Ok(w)
    }
    fn fits(&mut self, from: usize, to: usize) -> Result<bool, FontError> {
        Ok(self.width(from, to)? <= self.limit)
    }
    /// True when the words `from..to` fit on one line, or on two: on two when the longest first
    /// line that fits leaves a second line that fits.
    fn fit_two(&mut self, from: usize, to: usize) -> Result<bool, FontError> {
        if self.fits(from, to)? {
            return Ok(true);
        }
        let mut at = from + 1;
        while at + 1 < to && self.fits(from, at + 1)? {
            at += 1;
        }
        Ok(at < to && self.fits(from, at)? && self.fits(at, to)?)
    }
}

/// The marks that can close a clause after its mark.
const CLOSING: &[char] = &['"', '”', '’', '\'', ')', ']', '»'];

/// True when `word` is a soft break for a length split: `,`, `;` or `:`, with closing marks.
fn soft_break(word: &str) -> bool {
    word.trim_end_matches(CLOSING).ends_with([',', ';', ':'])
}

/// The class of a word for a line break (#1633).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Class {
    Verb,
    Link,
    Determiner,
    Pronoun,
    Negation,
    Other,
}

/// The kind of a part of a word for the rules of two neighbour words: from the UD tag
/// of the word, or from the word in English.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Part {
    /// A verb form (`VERB`, `AUX`).
    Verb,
    /// An adverb (`ADV`).
    Adverb,
    /// An adjective (`ADJ`).
    Adjective,
    /// A noun (`NOUN`, `PROPN`).
    Noun,
    Other,
}

/// The grammar of a word for a line break, from the front end of the language: the class and
/// the part of its first and of its last part ("don't" is a verb and a negation), and whether a
/// line may end after it. Punctuation is not a part.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Grammar {
    pub(crate) first: Class,
    pub(crate) last: Class,
    pub(crate) first_part: Part,
    pub(crate) last_part: Part,
    /// True when a split after the word is forbidden: after a determiner, a link, a pronoun or a
    /// negation, and after a Portuguese or Spanish auxiliary (a copula, an auxiliary or a modal).
    pub(crate) holds: bool,
    /// True when the adjectives of the language follow their noun (Portuguese, Spanish): a split between
    /// a noun and the adjective after it is forbidden, as between an adjective and its noun.
    pub(crate) adjective_after_noun: bool,
}

impl Grammar {
    /// The grammar of a word whose first part is `first` and last part is `last`.
    fn new(
        first: (Class, Part),
        last: (Class, Part),
        auxiliary: bool,
        adjective_after_noun: bool,
    ) -> Grammar {
        let holds = auxiliary
            || matches!(last.0, Class::Determiner | Class::Link | Class::Pronoun | Class::Negation);
        Grammar {
            first: first.0,
            last: last.0,
            first_part: first.1,
            last_part: last.1,
            holds,
            adjective_after_noun,
        }
    }
}

/// The small words of English, by class: the words that a line does not end after, and the verbs
/// that a line can start at. English has no tagger here, so another verb, a noun and an adjective
/// are [`Class::Other`].
const ENGLISH: &[(Class, &[&str])] = &[
    (Class::Negation, &["not", "never", "cannot"]),
    (
        Class::Verb,
        &[
            "am", "is", "are", "was", "were", "has", "have", "had", "does", "do", "did", "can",
            "could", "will", "would", "shall", "should", "may", "might", "must",
        ],
    ),
    (
        Class::Link,
        &[
            "and", "or", "but", "nor", "of", "to", "in", "on", "at", "by", "for", "from", "with",
            "into", "onto", "over", "under", "about", "after", "before", "between", "through",
            "during", "without", "within", "against", "among", "across", "behind", "toward",
            "towards", "until", "since", "because", "although", "though", "while", "if", "unless",
            "than", "as", "like", "per", "via", "that", "which", "who", "whom", "whose", "what",
            "when", "where", "why", "how", "whether",
        ],
    ),
    (
        Class::Determiner,
        &[
            "a", "an", "the", "this", "these", "those", "each", "every", "some", "any", "no",
            "all", "both", "another", "my", "your", "his", "her", "its", "our", "their", "one",
            "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
        ],
    ),
    (Class::Pronoun, &["i", "you", "he", "she", "it", "we", "they", "there"]),
];

/// The grammar of the English word `word` from its text ([`ENGLISH`]). A contraction has two
/// parts: "don't" is a verb and a negation, and "it's" is a pronoun and a verb.
pub(crate) fn english(word: &str) -> Grammar {
    let word = word.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase().replace('’', "'");
    let of = |part: &str| {
        let listed =
            ENGLISH.iter().find(|(_, words)| words.contains(&part)).map(|(class, _)| *class);
        let number = part.starts_with(|c: char| c.is_ascii_digit());
        let class = listed.unwrap_or(if number { Class::Determiner } else { Class::Other });
        let verb = class == Class::Verb || matches!(part, "be" | "been" | "being");
        (class, if verb { Part::Verb } else { Part::Other })
    };
    let (first, last) = if word.ends_with("n't") {
        ((Class::Verb, Part::Verb), (Class::Negation, Part::Other))
    } else {
        match word.split_once('\'') {
            Some((stem, "s" | "re" | "ve" | "ll" | "d" | "m")) if of(stem).0 == Class::Pronoun => {
                (of(stem), (Class::Verb, Part::Verb))
            }
            _ => (of(&word), of(&word)),
        }
    };
    Grammar::new(first, last, false, false)
}

/// The words of the Brazilian Portuguese links that the tagger can tag as a pronoun or an adverb
/// (a relative, `quando`, `como`): they are links. `se` is not one of them: its tag decides.
const PT_LINKS: &[&str] = &[
    "que", "porque", "pois", "quando", "enquanto", "embora", "como", "onde", "cujo", "cuja",
    "cujos", "cujas", "portanto", "porém",
];

/// The words of the Spanish links that the tagger can tag as a pronoun or an adverb (a relative,
/// `cuando`, `como`): they are links.
const ES_LINKS: &[&str] = &[
    "que", "porque", "pues", "cuando", "mientras", "aunque", "como", "donde", "cuyo", "cuya",
    "cuyos", "cuyas", "sino",
];

/// The grammar of a Brazilian Portuguese word from its UD tag and its label of the tagger
/// (`text::word_tags`).
pub(crate) fn portuguese(word: &str, tag: &'static str, label: &'static str) -> Grammar {
    universal(word, tag, label, &["não", "nunca"], PT_LINKS)
}

/// The grammar of a Spanish word from its UD tag and its label of the tagger
/// (`text::word_tags`).
pub(crate) fn spanish(word: &str, tag: &'static str, label: &'static str) -> Grammar {
    universal(word, tag, label, &["no", "nunca"], ES_LINKS)
}

/// The grammar of a word of a language whose tagger gives UD tags and labels, whose adjectives
/// follow the noun, with the negation words `negations` and the links `links` that the tagger
/// can tag as a pronoun or an adverb. A verb form that is not finite (an infinitive, a
/// participle, a gerund) is a verb part, which holds to the verb or the auxiliary before it, but
/// not a verb that a line starts at. A line does not end after an auxiliary.
fn universal(
    word: &str,
    tag: &'static str,
    label: &'static str,
    negations: &[&str],
    links: &[&str],
) -> Grammar {
    let finite =
        !label.split('|').any(|f| matches!(f, "VerbForm=Inf" | "VerbForm=Part" | "VerbForm=Ger"));
    let lower = word.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase();
    let class = if negations.contains(&lower.as_str()) {
        Class::Negation
    } else if links.contains(&lower.as_str()) && matches!(tag, "PRON" | "ADV") {
        Class::Link
    } else if lower.starts_with(|c: char| c.is_ascii_digit()) {
        Class::Determiner
    } else {
        match tag {
            "VERB" | "AUX" if finite => Class::Verb,
            "CCONJ" | "SCONJ" | "ADP" => Class::Link,
            "DET" | "NUM" => Class::Determiner,
            "PRON" => Class::Pronoun,
            _ => Class::Other,
        }
    };
    let part = match tag {
        "VERB" | "AUX" => Part::Verb,
        "ADV" => Part::Adverb,
        "ADJ" => Part::Adjective,
        "NOUN" | "PROPN" => Part::Noun,
        _ => Part::Other,
    };
    Grammar::new((class, part), (class, part), tag == "AUX", true)
}

/// The words `from..to` as one or two lines, at the best split where both lines fit, else as
/// many words as fit on the first line. The only line-break rule of the captions.
///
/// With the grammar of the words (`grammar`, indexed as `w.words`), the best split is the best
/// grammatical boundary. A split is forbidden after a word that holds the next
/// ([`Grammar::holds`]); between two verb forms, with or without adverbs between them; between an
/// adjective and a noun, and between a noun and its adjective in a language whose adjectives
/// follow the noun ([`Grammar::adjective_after_noun`]); and between two
/// capitalized words of which none is the first of the block. The rank of a split: 1 after `,`
/// `;` `:` or a dash; 2 before a verb, or before a negation that a verb follows; 3 before a link;
/// 4 any other, and 2 or 3 whose shorter line has less than half of the characters of the longer. The best rank
/// wins, then the smallest difference of the widths of the lines, then the shorter first line;
/// a forbidden split only when each split that fits is forbidden.
///
/// With no grammar (a language whose front end gives none), the last soft break (`,`, `;`, `:`)
/// where both lines fit, else the first place where both fit.
fn break_lines(
    w: &mut Widths,
    grammar: Option<&[Grammar]>,
    from: usize,
    to: usize,
) -> Result<Vec<String>, FontError> {
    let words = w.words;
    if from == to {
        return Ok(Vec::new());
    }
    if w.fits(from, to)? {
        return Ok(vec![words[from..to].join(" ")]);
    }
    let at = split(w, grammar, from, to)?;
    Ok(vec![words[from..at].join(" "), words[at..to].join(" ")])
}

/// The words of `w` in lines of at most `w.limit` ems: the longest line that fits while the rest
/// does not fit on two, then the two lines of [`break_lines`] with no grammar. A word wider than
/// the line is a line alone.
pub(crate) fn fill_lines(w: &mut Widths) -> Result<Vec<String>, FontError> {
    let (words, to) = (w.words, w.words.len());
    let mut lines = Vec::new();
    let mut from = 0;
    while from < to {
        if w.fits(from, to)? {
            lines.push(words[from..to].join(" "));
            break;
        }
        let at = split(w, None, from, to)?;
        lines.push(words[from..at].join(" "));
        from = at;
    }
    Ok(lines)
}

/// The first word of the second line of [`break_lines`] for the words `from..to`, which do not
/// fit on one line; with no split where both lines fit, the end of the longest first line that
/// fits.
fn split(
    w: &mut Widths,
    grammar: Option<&[Grammar]>,
    from: usize,
    to: usize,
) -> Result<usize, FontError> {
    let words = w.words;
    let adverb = |g: &Grammar| g.first_part == Part::Adverb && g.last_part == Part::Adverb;
    let capital =
        |word: &str| word.chars().find(|c| c.is_alphanumeric()).is_some_and(char::is_uppercase);
    let dash = |word: &str| {
        let word = word.trim_end_matches(CLOSING);
        word == "-" || word.ends_with(['—', '–'])
    };
    // The best split: (forbidden, rank, difference, first line) and its index.
    let mut best: Option<((bool, u8, f64, f64), usize)> = None;
    let (mut soft, mut any) = (None, None);
    for i in from + 1..to {
        if !w.fits(from, i)? || !w.fits(i, to)? {
            continue;
        }
        let Some(g) = grammar else {
            if soft_break(words[i - 1]) {
                soft = Some(i);
            } else if any.is_none() {
                any = Some(i);
            }
            continue;
        };
        let (before, after) = (&g[i - 1], &g[i]);
        let verbs = {
            let mut k = i - 1;
            while adverb(&g[k]) && k > from {
                k -= 1;
            }
            let mut j = i;
            while adverb(&g[j]) && j + 1 < to {
                j += 1;
            }
            g[k].last_part == Part::Verb && g[j].first_part == Part::Verb
        };
        let forbidden = before.holds
            || verbs
            || (before.last_part == Part::Adjective && after.first_part == Part::Noun)
            || (before.adjective_after_noun
                && before.last_part == Part::Noun
                && after.first_part == Part::Adjective)
            || (i - 1 > from && capital(words[i - 1]) && capital(words[i]));
        let (one, two) = (w.width(from, i)?, w.width(i, to)?);
        let rank = if soft_break(words[i - 1]) || dash(words[i - 1]) {
            1
        } else if after.first == Class::Verb
            || (after.first == Class::Negation && i + 1 < to && g[i + 1].first == Class::Verb)
        {
            2
        } else if after.first == Class::Link {
            3
        } else {
            4
        };
        // The half rule counts characters, as the line limit of the guidelines does.
        let chars = |range: Range<usize>| words[range].join(" ").chars().count();
        let (a, b) = (chars(from..i), chars(i..to));
        let rank = if (rank == 2 || rank == 3) && 2 * a.min(b) < a.max(b) { 4 } else { rank };
        let key = (forbidden, rank, (one - two).abs(), one);
        let better = best.is_none_or(|(b, _)| {
            (key.0, key.1).cmp(&(b.0, b.1)).then(key.2.total_cmp(&b.2)).then(key.3.total_cmp(&b.3))
                == std::cmp::Ordering::Less
        });
        if better {
            best = Some((key, i));
        }
    }
    Ok(match best.map(|(_, i)| i).or(soft).or(any) {
        Some(at) => at,
        None => {
            let mut i = from + 1;
            while i < to && w.fits(from, i + 1)? {
                i += 1;
            }
            i
        }
    })
}

/// The words of one cue in caption blocks: a block ends at a sentence end, and before a word
/// that would not fit on two lines (at the last soft break when there is one).
fn group(w: &mut Widths) -> Result<Vec<std::ops::Range<usize>>, FontError> {
    let words = w.words;
    let starts = aula_script::sentences::sentence_starts(words);
    let mut blocks = Vec::new();
    let mut from = 0;
    for i in 0..words.len() {
        if i > from && starts.contains(&i) {
            blocks.push(from..i);
            from = i;
        } else if i > from && !w.fit_two(from, i + 1)? {
            let soft = (from..i).rev().find(|&k| soft_break(words[k]));
            match soft {
                Some(k) if k + 1 < i => {
                    blocks.push(from..k + 1);
                    from = k + 1;
                    if !w.fit_two(from, i + 1)? {
                        blocks.push(from..i);
                        from = i;
                    }
                }
                _ => {
                    blocks.push(from..i);
                    from = i;
                }
            }
        }
    }
    if from < words.len() {
        blocks.push(from..words.len());
    }
    Ok(blocks)
}

/// The blocks of the words of one cue and their lines: the words of each block, and its one or
/// two lines.
type Layout = Rc<Vec<(Range<usize>, Vec<String>)>>;

thread_local! {
    /// The layout of each cue text in each language, for the fonts of `fonts_id`: the video
    /// timeline is made again on each change of the build, and the text of most cues has not
    /// changed.
    static LAYOUTS: RefCell<(u64, HashMap<(FrontEnd, String), Layout>)> =
        RefCell::new((0, HashMap::new()));
}

/// The blocks of the words of the cue text `text` and their lines (`group`, `break_lines`), laid
/// out once for each text, language and fonts. The grammar of the words comes from `front_end`,
/// the front end of the language, only when a block has two lines.
fn layout(
    text: &str,
    words: &[&str],
    face: &FaceStyle,
    front_end: FrontEnd,
) -> Result<Layout, Diagnostic> {
    let fonts = aula_mobject::fonts::fonts_id();
    let key = (front_end, text.to_string());
    let known = LAYOUTS.with(|cell| {
        let mut cache = cell.borrow_mut();
        if cache.0 != fonts {
            *cache = (fonts, HashMap::new());
        }
        cache.1.get(&key).cloned()
    });
    if let Some(found) = known {
        return Ok(found);
    }
    let mut widths = Widths::new(words, face.clone(), LINE_EMS);
    let ranges = group(&mut widths).map_err(crate::caption_error)?;
    let mut grammar = None;
    for range in &ranges {
        if grammar.is_none()
            && !widths.fits(range.start, range.end).map_err(crate::caption_error)?
        {
            grammar = Some(front_end.caption_grammar(words)?);
        }
    }
    let mut laid = Vec::new();
    for range in ranges {
        let lines = break_lines(
            &mut widths,
            grammar.as_ref().and_then(|g| g.as_deref()),
            range.start,
            range.end,
        )
        .map_err(crate::caption_error)?;
        laid.push((range, lines));
    }
    let laid = Rc::new(laid);
    LAYOUTS.with(|cell| cell.borrow_mut().1.insert(key, laid.clone()));
    Ok(laid)
}

/// The caption blocks of one chapter of the video timeline: `narration` is its narration on the
/// clock of its picture (or its estimate), later by the start of the chapter on `clock`, the
/// clock of the video. `front_end` is the front end of the language of the narration.
pub(crate) fn blocks(
    narration: &Narration,
    chapter: &VideoChapter,
    clock: &Clock,
    front_end: FrontEnd,
) -> Result<Vec<Block>, Diagnostic> {
    let own = Clock { rate: narration.sample_rate, fps: clock.fps };
    let time = |sample: i64| {
        let sample = chapter.start.sample + clock.of(&own, sample);
        Time { sample, seconds: clock.seconds(sample) }
    };
    let (first, last) = (clock.frame(chapter.start.sample), chapter.frames.len() as i64);
    let frame = |t: Time| (clock.frame(t.sample) - first).clamp(0, last) as u32;
    let face = house();
    let mut out: Vec<Block> = Vec::new();
    for cue in &narration.cues {
        let words = aula_stage::words(&cue.text);
        let n = words.len() as i64;
        // The start of each word: its time, or in an estimate the speech shared by the words.
        let timed = cue.words.len() == words.len();
        let at = |k: usize| match cue.words.get(k) {
            Some(word) if timed => word.start_frame,
            _ if k as i64 >= n => cue.end_frame,
            _ => cue.speech_start_frame + (cue.end_frame - cue.speech_start_frame) * k as i64 / n,
        };
        for (range, lines) in layout(&cue.text, &words, &face, front_end)?.iter() {
            let (start, end) = (time(at(range.start)), time(at(range.end)));
            out.push(Block {
                start,
                end,
                from: frame(start),
                to: frame(end),
                lines: lines.clone(),
                words: range
                    .clone()
                    .map(|k| (words[k].to_string(), timed.then(|| time(at(k)))))
                    .collect(),
            });
        }
    }
    // An earlier block ends where the next starts when they would overlap.
    for i in 1..out.len() {
        let (next, to) = (out[i].start, out[i].from);
        let current = &mut out[i - 1];
        if current.end.sample > next.sample {
            current.end = if current.start.sample > next.sample { current.start } else { next };
            current.to = to.max(current.from);
        }
    }
    Ok(out)
}

/// `HH:MM:SS,mmm`, down to the millisecond.
fn srt_time(seconds: f64) -> String {
    let ms = (seconds * 1000.0).floor().max(0.0) as u64;
    let (h, m, s) = (ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60);
    format!("{h:02}:{m:02}:{s:02},{:03}", ms % 1000)
}

/// The SRT file of `blocks` (UTF-8, with no BOM): empty for no blocks.
pub(crate) fn srt(blocks: &[Block]) -> String {
    let mut out = String::new();
    for (i, block) in blocks.iter().enumerate() {
        if i > 0 {
            out.push('\n');
        }
        let (from, to) = (srt_time(block.start.seconds), srt_time(block.end.seconds));
        out.push_str(&format!("{}\n{from} --> {to}\n{}\n", i + 1, block.lines.join("\n")));
    }
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

/// The size of a caption.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Size {
    Small,
    Medium,
    Large,
}

/// The colours of a caption.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Colors {
    WhiteOnDark,
    YellowOnDark,
}

/// The draw commands of a caption, and the outlines that they name (path id 0), as the
/// sampler's: `u32` words, a number as the bits of an `f32`.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Commands {
    pub(crate) commands: Vec<u32>,
    pub(crate) geometry: Vec<u32>,
}

const LINE_HEIGHT: f64 = 1.35;
/// The height of the picture of a desktop player, in its pixels: the sizes, the padding and the
/// radius are in these pixels.
const PLAYER_HEIGHT: f64 = 860.0;
/// The padding of the box, across and up, in pixels of the player.
const PADDING: (f64, f64) = (12.0, 4.0);
/// The radius of the corners of the box, in pixels of the player.
const RADIUS: f64 = 6.0;
const BOX_OPACITY: f64 = 0xc7 as f64 / 255.0;
/// The pixels of the player in one unit of the frame.
const PIXELS: f64 = SCALE * PLAYER_HEIGHT / PIXEL_HEIGHT as f64;
/// The height in CSS pixels of the player that shows the caption as the export draws it (the
/// sizes of [`PLAYER_HEIGHT`] in the frame). A player of another height shows it at the same CSS
/// size.
pub(crate) const EXPORT_HEIGHT: f64 = 1080.0;
/// The widest box on a small player, as a share of the width of the frame.
const WIDEST: f64 = 0.9;

/// The text and the dim words of `colors`.
fn inks(colors: Colors) -> (Color, Color) {
    match colors {
        Colors::WhiteOnDark => (Color::hex("#ffffff"), Color::hex("#b8bcc4")),
        Colors::YellowOnDark => (Color::hex("#ffe14d"), Color::hex("#b8a64a")),
    }
}

/// The caption block of `lines` (as [`blocks`] breaks them) over the frame, in `size` and
/// `colors`, for a picture `height` CSS pixels high on the screen ([`EXPORT_HEIGHT`] for the
/// export). With `mark`, the word of that index (in the order of the words of the lines) is in
/// the colour of the text and the other words are dimmer.
pub(crate) fn picture(
    lines: &[String],
    size: Size,
    colors: Colors,
    mark: Option<u32>,
    height: f64,
) -> Result<Commands, FontError> {
    let lines: Vec<&str> = lines.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    if lines.is_empty() {
        return Ok(Commands::default());
    }
    let px = match size {
        Size::Small => 15.0,
        Size::Medium => 18.0,
        Size::Large => 24.0,
    };
    // The pixels of the 860 picture per CSS pixel of the screen, as a factor of the sizes: 1 at
    // the export's height.
    let zoom = EXPORT_HEIGHT / height.max(1.0);
    // In units of the frame, y up.
    let em = px / PIXELS * zoom;
    let padding = (PADDING.0 / PIXELS * zoom, PADDING.1 / PIXELS * zoom);
    let face = house();
    let mut shaped = lines.iter().map(|l| shape_text(l, &face)).collect::<Result<Vec<_>, _>>()?;
    // On a small player, the words break into lines that fit the frame.
    let limit = (WIDEST * PIXEL_WIDTH as f64 / SCALE - 2.0 * padding.0) / em;
    let broken;
    let mut lines = lines;
    if shaped.iter().any(|s| s.width > limit) {
        let words: Vec<&str> = lines.iter().flat_map(|l| l.split_whitespace()).collect();
        broken = fill_lines(&mut Widths::new(&words, face.clone(), limit))?;
        lines = broken.iter().map(String::as_str).collect();
        shaped = lines.iter().map(|l| shape_text(l, &face)).collect::<Result<Vec<_>, _>>()?;
    }
    let widest = shaped.iter().map(|s| s.width).fold(0.0, f64::max) * em;
    let (above, below) =
        shaped.iter().fold((0.0, 0.0), |(a, b): (f64, f64), s| (a.max(s.height), b.max(s.depth)));
    let line_height = LINE_HEIGHT * em;
    let (w, h) = (widest + 2.0 * padding.0, lines.len() as f64 * line_height + 2.0 * padding.1);
    let frame = f64::from(PIXEL_HEIGHT);
    let bottom = (0.08 - 0.5) * frame / SCALE;
    let backdrop = rounded_rectangle(w, h, RADIUS / PIXELS * zoom)
        .set_fill(BLACK, BOX_OPACITY)
        .set_stroke_parts(None, Some(0.0), Some(0.0))
        .move_to([0.0, bottom + h / 2.0]);
    let (ink, dim) = inks(colors);
    let mut mobs = vec![backdrop];
    let mut index = 0;
    for (row, (line, s)) in lines.iter().zip(&shaped).enumerate() {
        let words: Vec<(usize, &str)> = line
            .char_indices()
            .filter(|&(i, c)| !c.is_whitespace() && (i == 0 || line[..i].ends_with(' ')))
            .map(|(i, _)| (i, &line[i..]))
            .collect();
        let count = words.len() as u32;
        let marked = mark.and_then(|m| m.checked_sub(index)).filter(|&m| m < count);
        let t2c = marked
            .map(|m| {
                let (at, rest) = words[m as usize];
                let chars = |end: usize| line[..end].chars().count();
                let end = at + rest.find(' ').unwrap_or(rest.len());
                vec![(format!("[{}:{}]", chars(at), chars(end)), ink)]
            })
            .unwrap_or_default();
        let base = if mark.is_some() { dim } else { ink };
        let style = TextStyle { t2c, ..TextStyle::of(face.clone()) };
        let text = text_styled(line, em / EM_PER_SIZE, base, &style)?;
        // The ink of the lines is centred in each line, on one baseline for the lines.
        let centre = bottom + h - padding.1 - (row as f64 + 0.5) * line_height;
        let baseline = centre - (above - below) / 2.0 * em;
        mobs.push(text.move_to([0.0, baseline + (s.height - s.depth) / 2.0 * em]));
        index += count;
    }
    let mut recording = Recording::oracle();
    recording.frame(&mobs);
    let scene = recording.scene_bytes([0.0, 0.0, 0.0]);
    let frame = Sampler::new(scene).expect("a recorded scene").owned_text_frame(0);
    let (commands, geometry) = aula_scene::overlay(&frame);
    Ok(Commands { commands, geometry })
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_scene::sample::op;

    fn lines(texts: &[&str]) -> Vec<String> {
        texts.iter().map(|t| t.to_string()).collect()
    }

    fn float(w: u32) -> f64 {
        f64::from(f32::from_bits(w))
    }

    /// The FILLs of `c`: the outline word, the transform and the colour with its opacity.
    fn fills(c: &Commands) -> Vec<(usize, [f64; 6], [f64; 4])> {
        let mut out = Vec::new();
        let mut i = 0;
        while i < c.commands.len() {
            let f = &c.commands[i..];
            assert_eq!(f[1], 0, "every outline is in the geometry of the overlay");
            if f[0] == op::FILL {
                let n = |k: usize| float(f[k]);
                out.push((
                    f[2] as usize,
                    [n(3), n(4), n(5), n(6), n(7), n(8)],
                    [n(9), n(10), n(11), n(12)],
                ));
            }
            i += if f[0] == op::FILL { 13 } else { 15 };
        }
        out
    }

    /// The x and y of the points of the outline at `at`, under the transform `m`.
    fn points(c: &Commands, at: usize, m: [f64; 6]) -> Vec<(f64, f64)> {
        let g = &c.geometry;
        let mut out = Vec::new();
        let mut i = at + 1;
        for _ in 0..g[at] {
            let n = g[i] as usize;
            out.extend((0..n).map(|k| {
                let (x, y) = (float(g[i + 2 + 2 * k]), float(g[i + 3 + 2 * k]));
                (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
            }));
            i += 2 + 2 * n;
        }
        out
    }

    /// The left, top, right and bottom of the points of the FILL `f`.
    fn bounds(c: &Commands, f: &(usize, [f64; 6], [f64; 4])) -> [f64; 4] {
        points(c, f.0, f.1)
            .iter()
            .fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |[l, t, r, b], &(x, y)| {
                [l.min(x), t.min(y), r.max(x), b.max(y)]
            })
    }

    fn near(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.05
    }

    /// `px` pixels of the desktop player in pixels of the scene.
    fn player(px: f64) -> f64 {
        px * 480.0 / 860.0
    }

    #[test]
    fn one_rounded_box_centred_above_the_bottom_with_the_lines_in_it() {
        let c = picture(
            &lines(&["A square", "with sides of one."]),
            Size::Medium,
            Colors::WhiteOnDark,
            None,
            EXPORT_HEIGHT,
        )
        .unwrap();
        let f = fills(&c);
        // The box, then a fill for each glyph.
        assert_eq!(f.len(), 1 + "Asquarewithsidesofone.".len());
        assert!(near(f[0].2[3], 0xc7 as f64 / 255.0) && f[0].2[..3] == [0.0; 3]);
        let [left, top, right, bottom] = bounds(&c, &f[0]);
        // Centred, its bottom 8 % of 480 above the bottom, two line boxes and the padding high.
        assert!(near(left + right, 854.0), "{left} {right}");
        assert!(near(bottom, 480.0 - 38.4), "{bottom}");
        assert!(near(bottom - top, player(2.0 * 1.35 * 18.0 + 8.0)), "{top} {bottom}");
        for glyph in &f[1..] {
            let [l, t, r, b] = bounds(&c, glyph);
            assert!(l > left && r < right && t > top && b < bottom);
            assert_eq!(glyph.2, [1.0, 1.0, 1.0, 1.0]);
        }
        // The two lines on two baselines, a line height apart: "A" and "w" sit on them.
        let (a, w) = (bounds(&c, &f[1]), bounds(&c, &f[8]));
        assert!(near(w[3] - a[3], player(1.35 * 18.0)), "{a:?} {w:?}");
    }

    #[test]
    fn the_size_the_colours_and_the_mark_of_the_spoken_word() {
        let height = |size| {
            let c = picture(&lines(&["One line."]), size, Colors::WhiteOnDark, None, EXPORT_HEIGHT)
                .unwrap();
            let [_, top, _, bottom] = bounds(&c, &fills(&c)[0]);
            bottom - top
        };
        assert!(near(height(Size::Small), player(1.35 * 15.0 + 8.0)));
        assert!(near(height(Size::Large), player(1.35 * 24.0 + 8.0)));
        let c = picture(
            &lines(&["One two three."]),
            Size::Medium,
            Colors::YellowOnDark,
            Some(1),
            EXPORT_HEIGHT,
        )
        .unwrap();
        let colors: Vec<[f64; 3]> =
            fills(&c)[1..].iter().map(|(_, _, c)| [c[0], c[1], c[2]]).collect();
        let is = |a: [f64; 3], b: Color| {
            a.iter().zip([b.r, b.g, b.b]).all(|(x, y)| (x - y).abs() < 1e-3)
        };
        let (ink, dim) = inks(Colors::YellowOnDark);
        // "One" dim, "two" in the ink, "three." dim.
        assert!(colors[..3].iter().all(|&c| is(c, dim)));
        assert!(colors[3..6].iter().all(|&c| is(c, ink)));
        assert!(colors[6..].iter().all(|&c| is(c, dim)));
        // No text, no commands.
        assert_eq!(
            picture(&[], Size::Medium, Colors::WhiteOnDark, None, EXPORT_HEIGHT).unwrap(),
            Commands::default()
        );
    }

    #[test]
    fn the_normal_weight_whatever_the_weight_of_the_body() {
        use aula_mobject::fonts::{Defaults, RoleFont, set_fonts};
        let draw = || {
            picture(&lines(&["One line."]), Size::Medium, Colors::WhiteOnDark, None, EXPORT_HEIGHT)
        };
        let normal = draw().unwrap();
        let body = RoleFont { family: HOUSE.to_string(), weight: 700 };
        set_fonts(vec![], Defaults { body, ..Defaults::default() });
        let heavy = draw();
        set_fonts(vec![], Defaults::default());
        assert_eq!(heavy.unwrap(), normal);
    }

    /// The narration of the cues (text, word starts, end) at 10 samples a second.
    fn narration(cues: &[(&str, &[i64], i64)]) -> Narration {
        use aula_stage::narration::{Cue, Word};
        Narration {
            sample_rate: 10.0,
            end_frame: cues.last().map_or(0, |c| c.2),
            cues: cues
                .iter()
                .map(|(text, starts, end)| Cue {
                    text: text.to_string(),
                    start_frame: starts.first().copied().unwrap_or(0),
                    speech_start_frame: starts.first().copied().unwrap_or(0),
                    end_frame: *end,
                    words: aula_stage::words(text)
                        .iter()
                        .zip(*starts)
                        .map(|(w, s)| Word { text: w.to_string(), start_frame: *s })
                        .collect(),
                    spoken: None,
                    sentences: Vec::new(),
                })
                .collect(),
        }
    }

    /// A chapter of a video at 10 samples and 10 frames a second that starts at `start`.
    fn chapter(start: i64, frames: usize) -> (VideoChapter, Clock) {
        let clock = Clock { rate: 10.0, fps: 10.0 };
        let time = |sample| Time { sample, seconds: clock.seconds(sample) };
        let chapter = VideoChapter {
            start: time(start),
            end: time(start + frames as i64),
            frames: (0..frames as i64).collect(),
            cues: vec![],
            clips: vec![],
        };
        (chapter, clock)
    }

    #[test]
    fn a_block_ends_at_the_end_of_a_sentence_of_the_engine_rule() {
        // "e.g." before a small letter does not end a sentence; "…" does.
        let n = narration(&[("Some, e.g. the ones. Wait… Now.", &[0, 10, 20, 30, 40, 50], 70)]);
        let (c, clock) = chapter(100, 70);
        let blocks = blocks(&n, &c, &clock, FrontEnd::British).unwrap();
        let texts: Vec<Vec<String>> = blocks.iter().map(|b| b.lines.clone()).collect();
        assert_eq!(texts, [vec!["Some, e.g. the ones."], vec!["Wait…"], vec!["Now."]]);
        // On the video timeline, later by the start of the chapter; the frames of the chapter.
        assert_eq!((blocks[0].start.sample, blocks[0].end.sample), (100, 140));
        assert_eq!((blocks[0].from, blocks[0].to), (0, 40));
        assert_eq!((blocks[2].start.seconds, blocks[2].end.seconds), (15.0, 17.0));
        assert_eq!(blocks[1].words[0].0, "Wait…");
        assert_eq!(blocks[1].words[0].1.map(|t| t.sample), Some(140));
        // An estimate has no word times: the same lines, the speech shared by the words.
        let estimate = narration(&[("Some, e.g. the ones. Wait… Now.", &[], 60)]);
        let alone = super::blocks(&estimate, &c, &clock, FrontEnd::British).unwrap();
        assert_eq!(alone.iter().map(|b| b.lines.clone()).collect::<Vec<_>>(), texts);
        assert_eq!((alone[1].start.sample, alone[1].end.sample), (140, 150));
        assert_eq!(alone[1].words[0].1, None);
    }

    /// The lines of the English text `text` as one block.
    fn english_lines(text: &str) -> Vec<String> {
        let words = aula_stage::words(text);
        let grammar = crate::lexicon::FrontEnd::British.caption_grammar(&words).unwrap();
        let mut widths = Widths::new(&words, house(), LINE_EMS);
        break_lines(&mut widths, grammar.as_deref(), 0, words.len()).unwrap()
    }

    #[test]
    fn english_lines_break_at_the_best_grammatical_boundary() {
        for (one, two) in [
            // Rank 2: before a verb.
            ("A square with sides of one unit", "has an area of one."),
            // Rank 3: before a link; before "has" the second line does not fit.
            ("The area of the square equals the sum", "of the two smaller squares."),
            ("The square has sides of one unit", "and an area of exactly one."),
            // Rank 1: after a comma.
            ("When the angle grows,", "the opposite side grows with it."),
        ] {
            assert_eq!(english_lines(&format!("{one} {two}")), [one, two]);
        }
    }

    #[test]
    fn english_splits_that_are_forbidden() {
        let words = ["It", "can", "never", "be", "a", "big", "square", "for", "Ada", "Lovelace"];
        let tags = crate::lexicon::FrontEnd::British.caption_grammar(&words).unwrap().unwrap();
        // After a pronoun, a determiner, a negation; between verbs with an adverb between them.
        assert_eq!(tags[0].last, Class::Pronoun);
        assert_eq!(tags[4].last, Class::Determiner);
        assert_eq!(tags[2].first, Class::Negation);
        assert_eq!((tags[1].first, tags[3].first_part), (Class::Verb, Part::Verb));
        // "don't" is a verb and a negation; the punctuation is not a part. "it's" ends in a verb.
        let its = english("it's");
        assert_eq!((its.first, its.last), (Class::Pronoun, Class::Verb));
        let g = crate::lexicon::FrontEnd::British.caption_grammar(&["don't,"]).unwrap().unwrap();
        assert_eq!((g[0].first, g[0].last), (Class::Verb, Class::Negation));
        // A first name and a last name stay on one line.
        assert_eq!(
            english_lines("The first program was written in the year 1843 by Ada Lovelace"),
            ["The first program was written", "in the year 1843 by Ada Lovelace"]
        );
    }

    /// The lines of the Brazilian Portuguese text `text` as one block.
    fn portuguese_lines(text: &str) -> Vec<String> {
        crate::text::load_test_tagger(aula_voice_g2p::PosLanguage::Portuguese);
        let words = aula_stage::words(text);
        let grammar = crate::lexicon::FrontEnd::Portuguese.caption_grammar(&words).unwrap();
        let mut widths = Widths::new(&words, house(), LINE_EMS);
        break_lines(&mut widths, grammar.as_deref(), 0, words.len()).unwrap()
    }

    #[test]
    fn portuguese_lines_break_at_the_best_grammatical_boundary() {
        for (one, two) in [
            // Rank 2: before a verb.
            ("Um quadrado com lados de uma unidade", "tem área igual a um."),
            // Rank 3: before a link; before "cresce" the first line is twice the second.
            ("O gráfico sobe devagar no começo", "e depois cresce muito rápido."),
            // Rank 3: before a relative that the tagger tags as a pronoun.
            ("A narração lê cada palavra", "que aparece na tela do vídeo."),
            // Rank 1: after a comma.
            ("Quando o ângulo cresce,", "o lado oposto cresce com ele."),
        ] {
            assert_eq!(portuguese_lines(&format!("{one} {two}")), [one, two]);
        }
    }

    #[test]
    fn portuguese_splits_that_are_forbidden() {
        crate::text::load_test_tagger(aula_voice_g2p::PosLanguage::Portuguese);
        let words = ["Ele", "não", "pode", "ser", "o", "maior", "do", "triângulo", "que", "é"];
        let g = crate::lexicon::FrontEnd::Portuguese.caption_grammar(&words).unwrap().unwrap();
        // After a pronoun, a negation, a determiner, a contraction and an auxiliary.
        assert_eq!(g[0].first, Class::Pronoun);
        assert_eq!(g[1].first, Class::Negation);
        assert_eq!(g[4].first, Class::Determiner);
        assert_eq!(g[6].first, Class::Link);
        assert_eq!(g[8].first, Class::Link);
        assert!([0, 1, 4, 6, 8].iter().all(|&i| g[i].holds));
        assert!(g[9].holds && g[9].first == Class::Verb);
        assert!(!g[7].holds);
        // Two verbs stay on one line; the break before the negation that a verb follows wins.
        assert_eq!(
            portuguese_lines("O valor da área do quadrado não pode ser negativo em nenhum caso"),
            ["O valor da área do quadrado", "não pode ser negativo em nenhum caso"]
        );
        // A first name and a last name stay on one line.
        assert_eq!(
            portuguese_lines("O primeiro programa foi escrito no ano de 1843 por Ada Lovelace"),
            ["O primeiro programa foi escrito", "no ano de 1843 por Ada Lovelace"]
        );
    }

    #[test]
    fn portuguese_holds_a_noun_to_its_adjective() {
        crate::text::load_test_tagger(aula_voice_g2p::PosLanguage::Portuguese);
        let g = crate::lexicon::FrontEnd::Portuguese
            .caption_grammar(&["o", "triângulo", "retângulo"])
            .unwrap()
            .unwrap();
        assert_eq!((g[1].last_part, g[2].first_part), (Part::Noun, Part::Adjective));
        assert!(g[1].adjective_after_noun);
        // "triângulo / retângulo" would be the most even split of the length.
        assert_eq!(
            portuguese_lines(
                "Na aula de ontem estudamos o triângulo retângulo e suas propriedades"
            ),
            ["Na aula de ontem estudamos", "o triângulo retângulo e suas propriedades"]
        );
        // English keeps its order: a noun before an adjective is not held.
        let en = crate::lexicon::FrontEnd::British.caption_grammar(&["square"]).unwrap().unwrap();
        assert!(!en[0].adjective_after_noun);
    }

    #[test]
    fn portuguese_verbs_that_are_not_finite_hold_to_their_verb() {
        crate::text::load_test_tagger(aula_voice_g2p::PosLanguage::Portuguese);
        let words = ["Ele", "foi", "desenhado", "e", "pode", "crescer"];
        let g = crate::lexicon::FrontEnd::Portuguese.caption_grammar(&words).unwrap().unwrap();
        // A finite verb starts a line; a participle or an infinitive does not.
        assert_eq!((g[1].first, g[4].first), (Class::Verb, Class::Verb));
        assert_eq!((g[2].first, g[2].first_part), (Class::Other, Part::Verb));
        assert_eq!((g[5].first, g[5].first_part), (Class::Other, Part::Verb));
        // A participle after a noun is not a verb to break before.
        assert_eq!(
            portuguese_lines("A área total do terreno dividido em partes iguais é de cem metros"),
            ["A área total do terreno dividido", "em partes iguais é de cem metros"]
        );
        // The auxiliary and its infinitive stay on one line.
        assert_eq!(
            portuguese_lines("Neste exemplo o valor de cada ângulo pode crescer até noventa graus"),
            ["Neste exemplo o valor de cada ângulo", "pode crescer até noventa graus"]
        );
        assert_eq!(
            portuguese_lines(
                "Cada lado do quadrado foi desenhado com uma régua de madeira na lousa"
            ),
            ["Cada lado do quadrado foi desenhado", "com uma régua de madeira na lousa"]
        );
    }

    /// The lines of the Spanish text `text` as one block.
    fn spanish_lines(text: &str) -> Vec<String> {
        crate::text::load_test_tagger(aula_voice_g2p::PosLanguage::Spanish);
        let words = aula_stage::words(text);
        let grammar = crate::lexicon::FrontEnd::Spanish.caption_grammar(&words).unwrap();
        let mut widths = Widths::new(&words, house(), LINE_EMS);
        break_lines(&mut widths, grammar.as_deref(), 0, words.len()).unwrap()
    }

    #[test]
    fn spanish_lines_break_at_the_best_grammatical_boundary() {
        for (one, two) in [
            // Rank 2: before a verb.
            ("La suma de los ángulos de un triángulo", "es siempre ciento ochenta grados."),
            ("En 2024, el corazón de la mañana", "guarda cada archivo con cariño."),
            // Rank 3: before a link.
            ("La derivada mide la rapidez", "con la que cambia una función."),
            // An auxiliary and its participle or its infinitive stay on one line.
            ("Cada lado del cuadrado fue dibujado", "con una regla de madera en la pizarra"),
            ("En este ejemplo el valor de cada ángulo", "puede crecer hasta noventa grados"),
            // A noun and the adjective after it stay on one line.
            ("El área total del terreno dividido", "en partes iguales es de cien metros"),
        ] {
            assert_eq!(spanish_lines(&format!("{one} {two}")), [one, two]);
        }
    }

    #[test]
    fn spanish_word_classes() {
        crate::text::load_test_tagger(aula_voice_g2p::PosLanguage::Spanish);
        let words = ["Él", "no", "puede", "ser", "el", "lado", "opuesto", "que", "fue", "dibujado"];
        let g = crate::lexicon::FrontEnd::Spanish.caption_grammar(&words).unwrap().unwrap();
        assert_eq!(g[0].first, Class::Pronoun);
        assert_eq!(g[1].first, Class::Negation);
        assert_eq!(g[2].first, Class::Verb);
        assert_eq!((g[3].first, g[3].first_part), (Class::Other, Part::Verb));
        assert_eq!(g[4].first, Class::Determiner);
        assert_eq!((g[5].last_part, g[6].first_part), (Part::Noun, Part::Adjective));
        assert!(g[5].adjective_after_noun);
        assert_eq!(g[7].first, Class::Link);
        assert!(g[8].holds && g[8].first == Class::Verb);
        assert_eq!((g[9].first, g[9].first_part), (Class::Other, Part::Verb));
    }

    #[test]
    fn with_no_grammar_the_lines_break_at_the_first_fit() {
        // A front end that gives no grammar: the break of the length alone.
        let words = aula_stage::words("A square with sides of one unit has an area of one.");
        let mut widths = Widths::new(&words, house(), LINE_EMS);
        assert_eq!(
            break_lines(&mut widths, None, 0, words.len()).unwrap(),
            ["A square", "with sides of one unit has an area of one."]
        );
    }

    #[test]
    fn a_long_sentence_is_in_blocks_of_two_lines_that_fit_and_break_at_a_comma() {
        let text = "The first part of this sentence is long, and the second part of it is long too, and then it goes on with more words for a third line";
        let starts: Vec<i64> = (0..aula_stage::words(text).len() as i64).collect();
        let (c, clock) = chapter(0, 40);
        let blocks =
            blocks(&narration(&[(text, &starts, 40)]), &c, &clock, FrontEnd::British).unwrap();
        for b in &blocks {
            assert!(b.lines.len() <= 2, "{:?}", b.lines);
            for line in &b.lines {
                assert!(shape_text(line, &house()).unwrap().width <= LINE_EMS, "{line}");
            }
        }
        assert!(blocks[0].lines[0].ends_with(','), "{:?}", blocks[0].lines);
    }

    #[test]
    fn the_box_of_two_long_lines_at_the_large_size_is_in_the_caption_band_and_the_frame() {
        // Two lines as wide as a line can be: the large size scales them, and breaks nothing.
        let mut line: Vec<&str> = Vec::new();
        loop {
            line.push("mmmmmmmmmm");
            if shape_text(&line.join(" "), &house()).unwrap().width > LINE_EMS {
                line.pop();
                break;
            }
        }
        let two = vec![line.join(" "), line.join(" ")];
        let c = picture(&two, Size::Large, Colors::WhiteOnDark, None, EXPORT_HEIGHT).unwrap();
        let f = fills(&c);
        let [left, top, right, bottom] = bounds(&c, &f[0]);
        let band = 480.0 - aula_mobject::CAPTION_BAND * SCALE;
        assert!(top >= band && bottom <= 480.0, "{top} {bottom}");
        assert!(left >= 0.0 && right <= 854.0);
        let baselines: std::collections::BTreeSet<i64> =
            f[1..].iter().map(|g| bounds(&c, g)[3].round() as i64).collect();
        assert_eq!(baselines.len(), 2, "two lines, not more");
    }

    #[test]
    fn the_text_has_the_same_css_size_on_a_phone_and_in_full_screen() {
        // The height of a line in CSS pixels: the scene pixels of the box times the CSS pixels
        // of one scene pixel at that player height. At 1080 it is today's size of a 1080 player.
        let one = lines(&["One line."]);
        let css = |height: f64| {
            let c = picture(&one, Size::Medium, Colors::WhiteOnDark, None, height).unwrap();
            let [_, top, _, bottom] = bounds(&c, &fills(&c)[0]);
            (bottom - top) * height / 480.0
        };
        let reference = 1.35 * 18.0 * 1080.0 / 860.0 + 8.0 * 1080.0 / 860.0;
        for height in [300.0, 860.0, 1080.0, 2160.0] {
            assert!((css(height) - reference).abs() < 0.05, "{height}: {}", css(height));
        }
    }

    #[test]
    fn on_a_small_player_the_words_break_into_lines_that_fit_the_frame() {
        let long = lines(&["The sun spreads through the quiet shade of the row", "and waits."]);
        let c = picture(&long, Size::Large, Colors::WhiteOnDark, None, 300.0).unwrap();
        let f = fills(&c);
        let [left, _, right, _] = bounds(&c, &f[0]);
        assert!(left >= 0.05 * 854.0 - 0.5 && right <= 0.95 * 854.0 + 0.5, "{left} {right}");
        let baselines: std::collections::BTreeSet<i64> =
            f[1..].iter().map(|g| bounds(&c, g)[3].round() as i64).collect();
        assert!(baselines.len() > 2, "{baselines:?}");
    }

    #[test]
    fn the_srt_file() {
        let (c, clock) = chapter(10, 20);
        let blocks =
            blocks(&narration(&[("One, two.", &[0, 5], 20)]), &c, &clock, FrontEnd::British)
                .unwrap();
        assert_eq!(srt(&blocks), "1\n00:00:01,000 --> 00:00:03,000\nOne, two.\n\n");
        assert_eq!(srt(&[]), "");
        assert_eq!(srt_time(3725.5), "01:02:05,500");
    }
}
