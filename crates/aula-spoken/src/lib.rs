//! # What it is
//!
//! A text normaliser for speech, as the one of NVIDIA NeMo is: it writes numbers, amounts, dates, times, units and signs as
//! the words that a person says, in British English, Brazilian Portuguese and Spanish. `R$ 20` is "vinte reais". It knows only
//! words of a text: a written word, a sentence, a mark. No digit gets past it, so no model reads a number, and all voices say
//! the same words for the same text.
//!
//! It is one crate because the captions and the script of a video need its marks and its short words, but not the model that
//! finds the sounds of a word.
//!
//! # What it refuses
//!
//! - **The sound of a word.** A table of the phonemes of each language looks right here, because the rules are for each
//!   language too. `aula-voice-g2p` has it: this crate gives text, and no sound.
//! - **The word list of a product or of an author.** The caller changes a word before and after the step.
//! - **A form with no known reading.** A rule reads a form only when it has one reading. A form with two readings, or that no
//!   rule reads, says so in its answer.
//!
//! Its API has no phoneme, no voice, no time and no file.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `Language` | Each rule is of one language | |
//! | `read`, with `Said` and `Sure` | The words of each written word, and how sure the step is of them | The output of `num2words`, for a whole text |
//! | `say_words` | The same, with the word lists of the caller before and after | |
//! | `readable` | Only the characters that a person reads | |
//! | `OPENING`, `FINAL`, `CLAUSE`, `marks`, `is_end_mark`, `without_closing`, `is_factorial` | The one list of the marks of a text, and how they are around a word | The punctuation of a tokenizer |
//! | `is_short_word` | When a full stop does not end a sentence: `Dr.`, `e.g.`, `No. 5` | The abbreviations of a sentence splitter |
//! | `inline_form`, `has_inline_form` | A word with its sounds in the text, `[word](/sounds/)`. The step does not change it | The form of the G2P `misaki` |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Find the phonemes of a word, and read the IPA of an author | `aula-voice-g2p` |
//! | Say the words that aula or a project reads in another way | `aula-narration` |
//! | Cut a text into the sentences of a voice | `aula-script` |
//! | Split the text of a chapter into words | `aula-timing`. It must find the inline form for this, and it cannot use this crate: each change of a number rule would compile the run of a chapter again. So it has code of its own for that form, and a test of `aula-script` compares the two |

mod en;
mod es;
mod numbers;
mod pt;

/// The language of a cue.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    /// British English (`en-GB`).
    English,
    /// Brazilian Portuguese (`pt-BR`).
    Portuguese,
    /// Spanish (`es`).
    Spanish,
}

/// The gender of the noun after a number: "um quilômetro", "uma hora".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Gender {
    /// "um", "un".
    Masculine,
    /// "uma", "una".
    Feminine,
}

/// How sure the step is of the words that it gives for a written word.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Sure {
    /// A rule reads all of the word, or the word has only letters.
    Read,
    /// The word has two readings, and the step takes one (`3:00`, `30s`).
    Guess,
    /// The word has a digit or a sign, and no rule reads all of it. The step gives the words of its numbers and its
    /// letters.
    Unread,
}

/// The words that are said for a written word.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Said {
    /// The words, or none when a word next to it has them.
    pub words: String,
    /// How sure the step is of them.
    pub sure: Sure,
}

/// The words of each written word of a cue, in `language`, and how sure the step is of them. They have only what
/// a voice reads (`readable`). A word with nothing to read has no words, and its end marks go to the word before it.
pub fn read(words: &[&str], language: Language) -> Vec<Said> {
    let mut said = match language {
        Language::English => {
            let mut said = say_all::<en::English>(words);
            for word in said.iter_mut().map(|s| &mut s.words).filter(|w| !has_inline_form(w)) {
                *word = en::symbols(word);
            }
            said
        }
        Language::Portuguese => say_all::<pt::Portuguese>(words),
        Language::Spanish => say_all::<es::Spanish>(words),
    };
    // The place of the last word that has letters.
    let mut last: Option<usize> = None;
    for i in 0..said.len() {
        let (lead, core, trail) = marks(&said[i].words);
        if !has_inline_form(&said[i].words) && !core.is_empty() {
            let words = readable(core);
            if !words.is_empty() {
                said[i].words = format!("{lead}{words}{trail}");
            } else {
                let (lead, trail) = (lead.to_string(), trail.to_string());
                said[i].words.clear();
                if let Some(last) = last {
                    end_with(&mut said[last].words, &lead, &trail);
                }
            }
        }
        if said[i].words.contains(char::is_alphabetic) {
            last = Some(i);
        }
    }
    said
}

/// True for a character that a voice reads: a letter, a mark of a sentence, a hyphen, a dash or an apostrophe. The
/// training texts of aula-voice have only these.
fn is_readable(c: char) -> bool {
    let mark = is_end_mark(c) || OPENING.contains(c) || "-–—".contains(c);
    c.is_alphabetic() || is_joiner(c) || (mark && c != ']')
}

/// What a voice reads of `text`: each character that it does not read is a gap, and a part between two gaps with no
/// letter goes out. `foo=bar` is "foo bar", and `__` is nothing. An accent alone (`d´água`) is an apostrophe.
pub fn readable(text: &str) -> String {
    let text = text.replace(['´', '`'], "'");
    if text.chars().all(|c| is_readable(c) || c.is_whitespace()) {
        return text;
    }
    text.split(|c| !is_readable(c))
        .flat_map(str::split_whitespace)
        .filter(|part| part.contains(char::is_alphabetic))
        .collect::<Vec<_>>()
        .join(" ")
}

/// `before` with the end marks `trail` of the word after it, which has no words. A closing mark of that word goes out
/// when the word also has its opening mark (`lead`), and `before` ends with one mark of a sentence or a clause.
fn end_with(before: &mut String, lead: &str, trail: &str) {
    let stop = |c: char| FINAL.contains(c) || CLAUSE.contains(c);
    let ended = without_closing(before).ends_with(|c| FINAL.contains(c));
    let kept = |c: &char| if stop(*c) { !ended } else { lead.is_empty() };
    let trail: String = trail.chars().filter(kept).collect();
    if trail.starts_with(stop) {
        before.truncate(before.trim_end_matches(|c| CLAUSE.contains(c)).len());
    }
    before.push_str(&trail);
}

/// The words of each written word of a cue, in `language`.
fn spoken(words: &[&str], language: Language) -> Vec<String> {
    read(words, language).into_iter().map(|said| said.words).collect()
}

/// What is said for each of `words`, the written words of a text, after the spoken step: nothing when a word next to it has
/// its words. `before` and `after` are the lexicon of the caller: they change each word before the step and what the step
/// gives for it. A word in the inline form does not go through them.
pub fn say_words(
    words: &[&str],
    language: Language,
    before: impl Fn(&str) -> String,
    after: impl Fn(&str) -> String,
) -> Vec<String> {
    let given: Vec<String> = words
        .iter()
        .map(|w| {
            if has_inline_form(w) {
                w.to_string()
            } else {
                // The inline form has square brackets: a square bracket of the text would take a part of the text into the
                // inline form. So the text has round brackets.
                before(&w.replace('[', "(").replace(']', ")"))
            }
        })
        .collect();
    spoken(&given.iter().map(String::as_str).collect::<Vec<_>>(), language)
        .into_iter()
        .map(|w| if w.is_empty() || has_inline_form(&w) { w } else { after(&w) })
        .collect()
}

/// A unit after a number: its symbol, its words for one and for more, the gender of its noun, and
/// true when it is said as words alone too. A unit that can be another word alone (`s`, `min`,
/// `%`, `h`) is said as words only after a number.
pub(crate) struct Unit {
    pub(crate) symbol: &'static str,
    pub(crate) one: &'static str,
    pub(crate) more: &'static str,
    pub(crate) gender: Gender,
    pub(crate) alone: bool,
}

/// A currency sign before its amount: its words for one and for more, its gender, and the words
/// of its cents for one and for more.
pub(crate) struct Money {
    pub(crate) sign: &'static str,
    pub(crate) one: &'static str,
    pub(crate) more: &'static str,
    pub(crate) gender: Gender,
    pub(crate) cent_one: &'static str,
    pub(crate) cent_more: &'static str,
}

/// The rules of one language.
pub(crate) trait Rules {
    /// A symbol alone, between spaces, and its words.
    const SYMBOLS: &'static [(&'static str, &'static str)];
    /// The units after a number.
    const UNITS: &'static [Unit];
    /// The currency signs before an amount.
    const MONEY: &'static [Money];
    /// The scale words after an amount (`3,5 milhões`), and true when the scale is a noun that
    /// takes "de" before the currency ("milhões de reais"), not a number ("mil reais").
    const SCALES: &'static [(&'static str, bool)];
    /// The word between the amount and its cents: "and", "e", "con".
    const CENTS_JOIN: &'static str;
    /// The word between a noun of a scale and the currency or the unit ("de"), or nothing.
    const OF: &'static str;
    /// The word for the dot of a file name.
    const DOT: &'static str;
    /// The word for each dot of a number with more than one dot (`1.0.0`, `192.168.0.1`).
    const POINT: &'static str;
    /// The unit of a multiplier joined to its number (`12x`).
    const TIMES: Unit;
    /// The signs before a number or an amount (`~5ms`, `<10%`), and their words.
    const SIGNS: &'static [(&'static str, &'static str)];
    /// The letters of a size that are joined to an amount (`$5M`, `R$ 2 bi`), and their scale word for one and for more.
    const SIZES: &'static [(&'static str, &'static str, &'static str)];
    /// The fractions that have one reading, and their words.
    const FRACTIONS: &'static [(&'static str, &'static str)];
    /// Half of a thing, for each gender ("meio", "meia").
    const HALF: [&'static str; 2];
    /// The word between the two numbers of a size (`1920x1080`).
    const BY: &'static str;
    /// The word of `&` between letters, and before the last part of a number ("one and a half").
    const AND: &'static str;
    /// The word for the slash of a path.
    const SLASH: &'static str;
    /// The articles before an amount that is an adjective, in the singular ("a five dollar bill").
    const ARTICLES: &'static [&'static str] = &[];
    /// The short words with a full stop, and their full words.
    const SHORT: &'static [(&'static str, &'static str)];
    /// The nouns before a Roman numeral (`Part II`).
    const NUMBERED: &'static [&'static str];
    /// The word for each dash of a flag (`--watch`).
    const DASH: &'static str;
    /// The word for each sign of `++`.
    const PLUS: &'static str;
    /// The word between the two numbers of a range (`10-20%`).
    const TO: &'static str;
    /// The word between the two units of a rate (`m/s`), and before what an amount is for (`$5/month`).
    const PER: &'static str;
    /// The word for `#` before a number.
    const NUMBER: &'static str;
    /// The short words before a number (`No. 5`), and their words.
    const LABELS: &'static [(&'static str, &'static str)];
    /// The mark before the decimals.
    const DECIMAL: char;

    /// The byte length of the number at the start of `t` (its sign, its digits and its marks), or 0.
    fn number_len(t: &str) -> usize;
    /// The words of the number `n` (a whole [`Rules::number_len`]), before a noun of `gender`
    /// (None: the number alone).
    fn number(n: &str, gender: Option<Gender>) -> String;
    /// The whole part and the cents of an amount `n`, when it has two decimals.
    fn cents(n: &str) -> Option<(&str, &str)>;
    /// The words of the whole number of an amount, before a currency of `gender`.
    fn amount(n: &str, gender: Gender) -> String {
        Self::number(n, Some(gender))
    }
    /// True when the number `n` ends in the noun of a scale (`1.000.000` is "um milhão"), so "de"
    /// goes before the noun after it.
    fn ends_in_noun(_n: &str) -> bool {
        false
    }
    /// The words of the forms of one token of this language that no shared rule reads (a time, a
    /// date, an ordinal, a fraction), or None.
    fn rule(core: &str) -> Option<String>;
    /// The words of a run of superscript characters after a character, or None.
    fn power(run: &str) -> Option<String>;
    /// The words of "more than" a number (`30+`).
    fn more(words: &str) -> String;
    /// The words of the unit `words` as an area (`m²`) or a volume (`m³`).
    fn power_of_unit(words: &str, cube: bool) -> String;
    /// The words of a form with two readings (`3:00`, `30s`), or None.
    fn guess(_core: &str) -> Option<String> {
        None
    }
    /// The gender of the noun `word` that the number before it counts, or None: `before` is the word before the number.
    fn counted(_n: &str, _word: &str, _before: Option<&str>) -> Option<Gender> {
        None
    }
}

/// The digit words of a run of digits: each digit as its word.
pub(crate) fn digit_words(run: &str, names: &[&str; 10]) -> String {
    run.chars()
        .filter_map(|c| c.to_digit(10).map(|d| names[d as usize]))
        .collect::<Vec<_>>()
        .join(" ")
}

/// True when the number `n` is one (`1`, `-1`), so its unit is singular.
pub(crate) fn is_one(n: &str) -> bool {
    matches!(n.trim_start_matches(['-', '−']), "1")
}

/// The sign of a number at the start of `t`: its byte length (0 when none).
pub(crate) fn sign_len(t: &str) -> usize {
    t.strip_prefix(['-', '−']).map_or(0, |rest| t.len() - rest.len())
}

/// True when `word` has the inline form (`[word](/phonemes/)`) in it.
pub fn has_inline_form(word: &str) -> bool {
    word.char_indices().any(|(i, _)| inline_form(&word[i..]).is_some())
}

/// The word, the phonemes and the byte length of the inline form `[word](/phonemes/)` at the start
/// of `text`, if it starts with one. aula-timing cannot import this crate, so its `text` finds the same form for the words
/// of a chapter. A test of aula-script compares the two.
pub fn inline_form(text: &str) -> Option<(&str, &str, usize)> {
    let rest = text.strip_prefix('[')?;
    let close = rest.find(|c: char| c == ']' || c == '[' || c.is_whitespace())?;
    let after = rest[close..].strip_prefix("](/")?;
    let end = after.find('/')?;
    let form = (&rest[..close], &after[..end], 1 + close + 3 + end + 2);
    after[end + 1..].starts_with(')').then_some(form)
}

/// The marks that can come before a word.
pub const OPENING: &str = "(\"“‘'«¿¡";

/// The marks that end a sentence.
pub const FINAL: &str = ".!?…";

/// The marks that end a clause.
pub const CLAUSE: &str = ",;:";

/// The closing marks that can come after the mark of a sentence or a clause.
const CLOSING: &str = "\"”’')]»";

/// `word` with no closing marks at its end: its last character is then the mark of a sentence or a clause, or a letter.
pub fn without_closing(word: &str) -> &str {
    word.trim_end_matches(|c| CLOSING.contains(c))
}

/// The short word that can end a sentence.
const ETC: &str = "etc.";

/// The short words before a name that the G2P reads well.
const TITLES: &[&str] = &["Mr.", "Mrs.", "Ms.", "St."];

/// True when the full stop at the end of `before` does not end a sentence: it is the point of a short word (`e.g.`,
/// `Dr.`, `EE. UU.`), of a title before a name, or of a label before its number (`No. 5`).
pub fn is_short_word(before: &str, after: &str) -> bool {
    let word = before.rsplit(char::is_whitespace).next().unwrap_or(before);
    let word = word.trim_start_matches(|c| OPENING.contains(c));
    let next = after.split_whitespace().next().unwrap_or("");
    let first = marks(next).1.chars().next().unwrap_or(' ');
    let short = [en::English::SHORT, pt::Portuguese::SHORT, es::Spanish::SHORT].concat();
    let labels = [en::English::LABELS, pt::Portuguese::LABELS, es::Spanish::LABELS].concat();
    let point = short.iter().any(|(short, _)| match short.split_once(' ') {
        // The point of the second word (`EE. UU.`) and of "etc." can end a sentence.
        Some((one, two)) => {
            (one == word && next.starts_with(two)) || (two == word && first.is_lowercase())
        }
        None => *short == word && (*short != ETC || first.is_lowercase()),
    });
    point
        || (first.is_numeric() && labels.iter().any(|(label, _)| *label == word))
        || (first.is_uppercase() && TITLES.contains(&word))
}

/// True for a mark that can end a token after its word.
pub fn is_end_mark(c: char) -> bool {
    [FINAL, CLAUSE, CLOSING].iter().any(|marks| marks.contains(c))
}

/// The opening marks, the middle and the end marks of a token. A closing bracket stays in the
/// middle when the middle opens it (`f(x)`, `a[0]`).
pub fn marks(t: &str) -> (&str, &str, &str) {
    let core = t.trim_start_matches(|c| OPENING.contains(c));
    let lead = &t[..t.len() - core.len()];
    let mut end = core.len();
    while let Some(c) = core[..end].chars().last() {
        let opened =
            |open: char| core[..end].matches(open).count() >= core[..end].matches(c).count();
        if !is_end_mark(c) || (c == ')' && opened('(')) || (c == ']' && opened('[')) {
            break;
        }
        end -= c.len_utf8();
    }
    (lead, &core[..end], &core[end..])
}

/// True when the whole of `t` is one number of the language.
pub(crate) fn is_number<R: Rules>(t: &str) -> bool {
    !t.is_empty() && R::number_len(t) == t.len()
}

/// The unit of the symbol `u`.
fn unit<R: Rules>(u: &str) -> Option<&'static Unit> {
    R::UNITS.iter().find(|unit| unit.symbol == u)
}

/// The words of the unit or the rate `u` (`m/s`, `tokens/s`, `m²`), for one or for more, and its gender.
fn unit_words<R: Rules>(u: &str, one: bool) -> Option<(String, Gender)> {
    if let Some((a, b)) = u.split_once('/') {
        let word = |t: &str| t.len() > 2 && t.chars().all(char::is_lowercase);
        let left =
            unit_words::<R>(a, one).or_else(|| word(a).then(|| (a.to_string(), Gender::Masculine)));
        let ((a, gender), (b, _)) = (left?, unit_words::<R>(b, true)?);
        return Some((format!("{a} {} {b}", R::PER), gender));
    }
    if let Some(length) = u.strip_suffix(['²', '³']).filter(|l| l.ends_with('m')) {
        let (words, gender) = unit_words::<R>(length, one)?;
        return Some((R::power_of_unit(&words, u.ends_with('³')), gender));
    }
    unit::<R>(u).map(|unit| (if one { unit.one } else { unit.more }.to_string(), unit.gender))
}

/// The two numbers of a range from a small to a large one (`10-20` of `10-20%`).
fn range<R: Rules>(t: &str) -> Option<(&str, &str)> {
    let (a, b) = t.split_once(['-', '–'])?;
    let value = |n: &str| {
        let whole = n.len() == 1 || !n.starts_with('0') || n.contains(R::DECIMAL);
        let digits: String = n.chars().filter(|c| c.is_ascii_digit() || *c == R::DECIMAL).collect();
        let value = digits.replace(R::DECIMAL, ".").parse::<f64>().ok();
        value.filter(|_| whole && is_number::<R>(n) && !n.starts_with(['-', '−']))
    };
    (value(a)? < value(b)?).then_some((a, b))
}

/// A range of years (`1939-1945`, `1939-45`). "2010-12" can be a month.
fn years<R: Rules>(t: &str) -> Option<String> {
    let (a, b) = t.split_once(['-', '–'])?;
    let year = |n: &str| is_digits(n) && n.len() == 4 && ("1500".."2100").contains(&n);
    let short = is_digits(b) && b.len() == 2 && b > "12";
    let rises = year(a) && ((year(b) && a < b) || (short && a[2..] < *b));
    rises.then(|| format!("{} {} {}", R::number(a, None), R::TO, R::number(b, None)))
}

/// The words of the number or the range `t` before a noun of `gender`, with "de" after a noun of a scale ("um milhão
/// de reais"), or None.
fn quantity<R: Rules>(t: &str, gender: Gender) -> Option<String> {
    if let Some((a, b)) = range::<R>(t) {
        let a = R::number(a, Some(gender));
        return Some(format!("{a} {} {}", R::TO, quantity::<R>(b, gender)?));
    }
    is_number::<R>(t).then(|| {
        let words = R::number(t, Some(gender));
        if R::ends_in_noun(t) && !R::OF.is_empty() { format!("{words} {}", R::OF) } else { words }
    })
}

/// The number or the range at the start of `t`, and the unit after it. A range can have its unit two times
/// (`5ms-10ms`).
fn split_quantity<R: Rules>(t: &str) -> Option<(String, &str)> {
    let (a, rest) = t.split_at(R::number_len(t));
    if a.is_empty() {
        return None;
    }
    if let Some((first, second)) = rest.split_once(['-', '–']) {
        let (b, last) = second.split_at(R::number_len(second));
        let both = format!("{a}-{b}");
        if (first.is_empty() || first == last) && range::<R>(&both).is_some() {
            return Some((both, last));
        }
    }
    Some((a.to_string(), rest))
}

/// The symbol `t` of the table, as words.
pub(crate) fn symbol<R: Rules>(t: &str) -> Option<&'static str> {
    R::SYMBOLS.iter().find(|(s, _)| *s == t).map(|(_, w)| *w)
}

/// The words of a unit that is said as words alone (`in ms`, `in km/h`).
fn unit_alone<R: Rules>(u: &str) -> Option<String> {
    let alone = u.contains('/') || unit::<R>(u).is_some_and(|unit| unit.alone);
    alone.then(|| unit_words::<R>(u, false))?.map(|(words, _)| words)
}

/// A number or a range and a unit with no space (`50ms`, `25°C`, `10-20%`): its words and those of the unit. `m` joined
/// to a number can be metres, minutes or millions.
fn number_and_unit<R: Rules>(t: &str) -> Option<String> {
    let (num, u) = split_quantity::<R>(t).filter(|(_, u)| *u != "m")?;
    let (words, gender) = unit_words::<R>(u, is_one(&num))?;
    Some(format!("{} {words}", quantity::<R>(&num, gender)?))
}

/// A length of time (`1h30m`, `2m30s`): each number with its unit.
fn duration<R: Rules>(t: &str) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    let mut units = ["h", "min", "s"].iter();
    let mut rest = t;
    while !rest.is_empty() {
        let (n, after) = rest.split_at(rest.find(|c: char| !c.is_ascii_digit())?);
        let (u, next) =
            after.split_at(after.find(|c: char| c.is_ascii_digit()).unwrap_or(after.len()));
        let u = if u == "m" { "min" } else { u };
        units.find(|unit| **unit == u)?;
        let (words, gender) = unit_words::<R>(u, is_one(n))?;
        parts.push(format!("{} {words}", quantity::<R>(n, gender)?));
        rest = next;
    }
    let last = parts.pop().filter(|_| !parts.is_empty())?;
    Some(format!("{} {} {last}", parts.join(" "), R::AND))
}

/// A size (`1920x1080`, `1280×720`): "nineteen twenty by ten eighty".
fn size<R: Rules>(t: &str) -> Option<String> {
    let (a, b) = t.split_once(['x', '×'])?;
    let whole = |n: &str| is_digits(n) && !n.starts_with('0');
    (whole(a) && whole(b))
        .then(|| format!("{} {} {}", R::number(a, None), R::BY, R::number(b, None)))
}

/// The words of what an amount or a number is for (`month` of `$5/month`, `h` of `20/h`).
fn per<R: Rules>(what: &str) -> Option<String> {
    let word = what.len() > 1 && what.chars().all(char::is_alphabetic);
    let said = unit_words::<R>(what, true).map(|(words, _)| words);
    said.or_else(|| word.then(|| what.to_string())).map(|w| format!("{} {w}", R::PER))
}

/// A number, or a number with its unit, for each one of something (`50ms/frame`, `150,000/day`).
fn number_per<R: Rules>(t: &str) -> Option<String> {
    let (left, right) = t.split_once('/')?;
    let number = || is_number::<R>(left).then(|| R::number(left, None));
    Some(format!("{} {}", number_and_unit::<R>(left).or_else(number)?, per::<R>(right)?))
}

/// The number after `#` (`#1`), and the number before `+` (`30+`).
fn signed_number<R: Rules>(t: &str) -> Option<String> {
    let number = |n: &&str| is_number::<R>(n) && !n.starts_with(['-', '−']);
    if let Some(n) = t.strip_prefix('#').filter(number) {
        return Some(format!("{} {}", R::NUMBER, R::number(n, None)));
    }
    t.strip_suffix('+').filter(number).map(|n| R::more(&R::number(n, None)))
}

/// A fraction that has one reading (`2/3`).
fn fraction<R: Rules>(t: &str) -> Option<String> {
    R::FRACTIONS.iter().find(|(f, _)| *f == t).map(|(_, words)| words.to_string())
}

/// A whole number and the sign of a fraction (`1½`): "one and a half".
fn mixed<R: Rules>(t: &str) -> Option<String> {
    let (n, part) = t.split_at(R::number_len(t));
    let part = match part {
        "½" => R::HALF[0],
        "¼" | "¾" | "⅓" | "⅔" => symbol::<R>(part)?,
        _ => return None,
    };
    (!n.is_empty()).then(|| format!("{} {} {part}", R::number(n, None), R::AND))
}

/// The scale word of `t` after the number `num`, and true when it is a noun: the word itself (`milhões`), or that of the
/// letters of a size (`M`).
fn scale<R: Rules>(t: &str, num: &str) -> Option<(&'static str, bool)> {
    let word = match R::SIZES.iter().find(|(letters, _, _)| *letters == t) {
        Some((_, one, more)) => {
            if is_one(num) {
                one
            } else {
                more
            }
        }
        None => t,
    };
    R::SCALES.iter().find(|(scale, _)| *scale == word).copied()
}

/// The currency, the number or the range, and the letters of the size of an amount (`$5M`, `$10-$20`, `5€`).
fn money_in<R: Rules>(t: &str) -> Option<(&'static Money, String, String)> {
    R::MONEY.iter().find_map(|money| {
        let after = || t.strip_suffix(money.sign).filter(|n| is_number::<R>(n));
        let rest = t.strip_prefix(money.sign).or_else(after)?.replace(money.sign, "");
        if rest.starts_with(['-', '−']) {
            return None;
        }
        let (num, size) = split_quantity::<R>(&rest)?;
        let known = size.is_empty() || scale::<R>(size, &num).is_some();
        known.then(|| (money, num, size.to_string()))
    })
}

/// The amount or the scale of a token, and what it is for (`5` and `month` of `5/month`).
fn split_per(t: &str) -> (&str, Option<&str>) {
    t.split_once('/').map_or((t, None), |(amount, what)| (amount, Some(what)))
}

/// An amount at `words[i]`, joined to its sign or with its sign in the word before or after it, with an optional scale
/// (`R$ 3,5 milhões`, `$5M`) and what it is for (`/month`). `one` gives the singular ("a five dollar bill"). It writes
/// the words into `out`: all of them to the number, none to the sign and the scale word. The written words that it
/// takes, or None.
fn amount<R: Rules>(words: &[&str], i: usize, one: bool, out: &mut [Said]) -> Option<usize> {
    let token = |k: usize| words.get(k).filter(|w| !has_inline_form(w)).map(|w| marks(w));
    let is_sign = |t: &str| R::MONEY.iter().any(|money| money.sign == t);
    let (lead, core, mut trail) = token(i)?;
    let (mut text, mut taken, mut at) = (core.to_string(), 1, i);
    if trail.is_empty()
        && let Some(("", next, end)) = token(i + 1)
        && (is_sign(core) || (is_sign(next) && is_number::<R>(core)))
    {
        (text, trail, taken) = (format!("{core}{next}"), end, 2);
        at += usize::from(is_sign(core));
    }
    let (text, mut what) = split_per(&text);
    let (money, num, size) = money_in::<R>(text)?;
    let mut scales: Vec<(&str, bool)> = scale::<R>(&size, &num).into_iter().collect();
    // A scale word, or "mil" and then a noun ("mil millones").
    while trail.is_empty()
        && what.is_none()
        && let Some(("", next, end)) = token(i + taken)
        && let (word, per) = split_per(next)
        && let Some(found) = scale::<R>(word, &num)
        && scales.last().is_none_or(|(_, noun)| !noun && found.1)
    {
        scales.push(found);
        (what, trail) = (per, end);
        taken += 1;
    }
    let mut said = match scales.last() {
        Some(&(_, noun)) => {
            let num = quantity::<R>(&num, if noun { Gender::Masculine } else { money.gender })?;
            let scale: Vec<&str> = scales.iter().map(|(word, _)| *word).collect();
            let of = if noun && !R::OF.is_empty() { format!(" {}", R::OF) } else { String::new() };
            format!("{num} {}{of} {}", scale.join(" "), if one { money.one } else { money.more })
        }
        None => money_words::<R>(money, &num, one),
    };
    if let Some(what) = what {
        said = format!("{said} {}", per::<R>(what)?);
    }
    for word in &mut out[i..i + taken] {
        word.words.clear();
    }
    out[at].words = format!("{lead}{said}{trail}");
    Some(taken)
}

/// The words of an amount `num` of `money`, with its cents when it has two decimals. `one` gives the singular.
fn money_words<R: Rules>(money: &Money, num: &str, one: bool) -> String {
    if let Some((a, b)) = range::<R>(num) {
        let a = R::amount(a, money.gender);
        return format!("{a} {} {}", R::TO, money_words::<R>(money, b, one));
    }
    let whole = |n: &str| {
        let unit = if one || is_one(n) { money.one } else { money.more };
        let words = R::amount(n, money.gender);
        if R::ends_in_noun(n) && !R::OF.is_empty() {
            format!("{words} {} {unit}", R::OF)
        } else {
            format!("{words} {unit}")
        }
    };
    let Some((int, cents)) = R::cents(num) else {
        return whole(num);
    };
    let cents = cents.trim_start_matches('0');
    let cent_words = || {
        let unit = if one || cents == "1" { money.cent_one } else { money.cent_more };
        format!("{} {unit}", R::amount(cents, Gender::Masculine))
    };
    let zero = int.trim_start_matches(['-', '−']).chars().all(|c| c == '0' || !c.is_ascii_digit());
    match (zero, cents.is_empty()) {
        (true, false) => cent_words(),
        (_, true) => whole(int),
        (false, false) => format!("{} {} {}", whole(int), R::CENTS_JOIN, cent_words()),
    }
}

/// True for a run of digits.
fn is_digits(t: &str) -> bool {
    !t.is_empty() && t.chars().all(|c| c.is_ascii_digit())
}

/// True for letters, with the apostrophe of a possessive.
fn is_letters(t: &str) -> bool {
    t.contains(char::is_alphabetic)
        && t.chars().all(|c| c.is_alphabetic() || matches!(c, '\'' | '’'))
}

/// A name with numbers (`UTF-8`, `K8s`, `v1.4.2`, `19th-century`), or None when two of its parts are numbers with no
/// letter between them (`555-1234`) or when it is a code (`0x7aed84`).
fn name<R: Rules>(t: &str) -> Option<(String, Sure)> {
    let (mut said, mut sure, mut after_number) = (Vec::new(), Sure::Read, false);
    for part in t.split('-') {
        let starts = part.starts_with(|c: char| c.is_ascii_digit());
        // `n-1` can be a name or a difference.
        let variable = said.last().is_some_and(|w: &String| w.len() == 1 && *w == w.to_lowercase());
        if starts && (after_number || variable) {
            return None;
        }
        after_number = starts;
        said.push(if is_letters(part) {
            part.to_string()
        } else if let Some(words) = R::rule(part) {
            words
        } else {
            let (words, part_sure) = letters_and_number::<R>(part)?;
            sure = sure.max(part_sure);
            words
        });
    }
    Some((said.join("-"), sure))
}

/// One number with letters before and after it (`v1.4.2`, `4K`, `GPT4o`).
fn letters_and_number<R: Rules>(t: &str) -> Option<(String, Sure)> {
    let (before, rest) = t.split_at(t.find(|c: char| c.is_ascii_digit())?);
    let end = rest.find(|c: char| !(c.is_ascii_digit() || c == '.')).unwrap_or(rest.len());
    let version: Vec<&str> = rest[..end].split('.').collect();
    let (number, after) = if version.len() > 2 && version.iter().all(|p| is_digits(p)) {
        let parts: Vec<String> = version.iter().map(|p| R::number(p, None)).collect();
        (parts.join(&format!(" {} ", R::POINT)), &rest[end..])
    } else {
        let n = R::number_len(rest);
        (R::number(&rest[..n], None), &rest[n..])
    };
    if !(before.is_empty() || is_letters(before)) || !(after.is_empty() || is_letters(after)) {
        return None;
    }
    // `5k`, `5m`, `5B`, `30d` and `2tb` can be a size, a unit or a name. `4K` and `2n` have one reading.
    let small = after.len() > 1 && after.starts_with(char::is_lowercase);
    let size = before.is_empty() && (small || matches!(after, "k" | "m" | "M" | "B" | "T" | "d"));
    let joined = after.is_empty() || after.starts_with(['\'', '’']);
    let gap = if joined { "" } else { " " };
    let before = if before.is_empty() { String::new() } else { format!("{before} ") };
    Some((format!("{before}{number}{gap}{after}"), if size { Sure::Guess } else { Sure::Read }))
}

/// True for a dotted name of a file or of code (`package.json`, `index.d.ts`, `07.xlsx`, `b.pdf`): its last part
/// starts with a letter and has two or more characters. `e.g`, `U.S`, `3.5`, `v1.2` and `D.E.Shaw` are not.
fn is_file_name(parts: &[&str]) -> bool {
    let Some((last, before)) = parts.split_last().filter(|(_, before)| !before.is_empty()) else {
        return false;
    };
    let one = |p: &&str| p.chars().count() == 1 && p.starts_with(char::is_alphabetic);
    last.chars().count() > 1
        && last.starts_with(char::is_alphabetic)
        && before.iter().all(|p| !p.is_empty())
        && (!before.iter().all(one) || (before.len() == 1 && last.starts_with(char::is_lowercase)))
}

/// The words of a file name: the dot word before each part. The point of a number stays (`v3.5.ogg`).
fn file_name<R: Rules>(t: &str) -> Option<String> {
    let parts: Vec<&str> = t.split('.').collect();
    let (&first, rest) = parts.split_first().filter(|_| is_file_name(&parts))?;
    let mut base = first.to_string();
    let decimals =
        rest.iter().take_while(|p| base.ends_with(|c: char| c.is_ascii_digit()) && is_digits(p));
    let decimals: Vec<&&str> = decimals.collect();
    for part in &decimals {
        base = format!("{base}.{part}");
    }
    let base = if is_letters(&base) { base } else { name::<R>(&base)?.0 };
    let endings: Option<Vec<String>> =
        rest[decimals.len()..].iter().map(|p| ending::<R>(p)).collect();
    Some(format!("{base} {}", endings?.join(" ")))
}

/// The dot word and an ending of a file name: letters when it has no vowel (`ts` is "T S").
fn ending<R: Rules>(t: &str) -> Option<String> {
    let vowel = |c: char| "aeiouy".contains(c.to_ascii_lowercase());
    let said = if t.contains(vowel) || t.contains('-') {
        name::<R>(t)?.0
    } else {
        let letters: Vec<String> = t
            .chars()
            .map(|c| {
                if c.is_ascii_digit() {
                    R::number(&c.to_string(), None)
                } else {
                    c.to_uppercase().to_string()
                }
            })
            .collect();
        letters.join(" ")
    };
    Some(format!("{} {said}", R::DOT))
}

/// An extension or a hidden file (`.ts`, `.tar.gz`, `.gitignore`): the dot word before each part.
fn extension<R: Rules>(t: &str) -> Option<String> {
    let rest = t.strip_prefix('.').filter(|r| r.starts_with(|c: char| c.is_alphabetic()))?;
    let known = rest.split('.').all(|p| !p.is_empty() && p.chars().all(char::is_alphanumeric));
    let parts: Option<Vec<String>> = rest.split('.').map(ending::<R>).collect();
    parts.filter(|_| known).map(|p| p.join(" "))
}

/// The superscript characters of a power.
pub(crate) const SUPERSCRIPTS: &str = "⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿ";

/// The digits and the signs of a run of superscript characters: `⁻³` is ("-", "3").
pub(crate) fn superscript_parts(run: &str) -> Option<(bool, String)> {
    let mut minus = false;
    let mut said = String::new();
    for c in run.chars() {
        match c {
            '⁻' if said.is_empty() && !minus => minus = true,
            'ⁿ' => said.push('n'),
            _ => {
                said.push(char::from_digit("⁰¹²³⁴⁵⁶⁷⁸⁹".chars().position(|d| d == c)? as u32, 10)?)
            }
        }
    }
    (!said.is_empty()).then_some((minus, said))
}

/// The token with each power after a character said as words: `x²` is "x squared".
fn superscripts<R: Rules>(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    let mut rest = t;
    while let Some(start) = rest.find(|c| SUPERSCRIPTS.contains(c)) {
        let end =
            rest[start..].find(|c| !SUPERSCRIPTS.contains(c)).map_or(rest.len(), |e| start + e);
        out.push_str(&rest[..start]);
        match R::power(&rest[start..end]) {
            Some(words) if start > 0 || !out.is_empty() => {
                out.push(' ');
                out.push_str(&words);
                if end < rest.len() {
                    out.push(' ');
                }
            }
            // A power with nothing before it (`²` alone) is its number.
            _ => match superscript_parts(&rest[start..end]) {
                Some((minus, said)) if said != "n" => {
                    let sign = if minus { "-" } else { "" };
                    out.push_str(&R::number(&format!("{sign}{said}"), None));
                }
                _ => out.push_str(&rest[start..end]),
            },
        }
        rest = &rest[end..];
    }
    out.push_str(rest);
    out
}

/// A part of a token after its powers: a symbol of the table, or the token with its dotted names
/// and its numbers said as words.
pub(crate) fn say_part<R: Rules>(t: &str) -> String {
    match symbol::<R>(t) {
        Some(words) => words.to_string(),
        None => in_token::<R>(t),
    }
}

/// The token `t` with the words of each name and number in it, for a token that no rule reads.
fn in_token<R: Rules>(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    let mut rest = t;
    while let Some(start) = rest.find(|c: char| c.is_alphanumeric()) {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        let end = rest.find(|c: char| !(c.is_alphanumeric() || c == '.')).unwrap_or(rest.len());
        // A dot at the end is a full stop, not a part of the name.
        let run = rest[..end].trim_end_matches('.');
        let said = file_name::<R>(run).or_else(|| name::<R>(run).map(|(words, _)| words));
        out.push_str(&said.unwrap_or_else(|| numbers_in::<R>(run)));
        rest = &rest[run.len()..];
    }
    out.push_str(rest);
    out
}

/// A run of letters, digits and dots with the words of each number in it, apart from the letters next to it.
fn numbers_in<R: Rules>(run: &str) -> String {
    let mut pieces: Vec<String> = Vec::new();
    let mut rest = run;
    while let Some(first) = rest.chars().next() {
        let digit = |c: char| c.is_ascii_digit();
        let n =
            if digit(first) { R::number_len(rest) } else { rest.find(digit).unwrap_or(rest.len()) };
        pieces.push(if digit(first) { R::number(&rest[..n], None) } else { rest[..n].to_string() });
        rest = &rest[n..];
    }
    pieces.join(" ")
}

/// A multiplier (`12x`): "twelve times".
fn multiplier<R: Rules>(t: &str) -> Option<String> {
    let (num, sign) = split_quantity::<R>(t)?;
    let words = if is_one(&num) { R::TIMES.one } else { R::TIMES.more };
    let times = matches!(sign, "x" | "×").then(|| quantity::<R>(&num, R::TIMES.gender))?;
    times.map(|n| format!("{n} {words}"))
}

/// True for a sign of maths alone (`=`, `+`): an `x` next to it is a variable (`3x = 6`).
fn is_maths_sign(t: &str) -> bool {
    !t.is_empty() && t.chars().all(|c| "=+-−*·×÷/<>≤≥≠±≈^".contains(c))
}

/// The rewrites of the forms of code, of files and of the web: each gives words with a space between them, and each
/// word goes through the step again, or None.
fn rewrites<R: Rules>() -> [fn(&str) -> Option<String>; 6] {
    [web_address, flag::<R>, plus_plus::<R>, path, slashes::<R>, low_lines]
}

/// A web address with no scheme, no "www." and no last slash (`https://www.example.com/`).
fn web_address(t: &str) -> Option<String> {
    let address = t.split_once("://").map_or(t, |(_, address)| address);
    let address = address.strip_prefix("www.").unwrap_or(address).trim_end_matches('/');
    (t.contains("://") || t.starts_with("www.")).then(|| address.to_string())
}

/// A flag of a command (`--watch`, `--port=8080`).
fn flag<R: Rules>(t: &str) -> Option<String> {
    let name = t.strip_prefix("--").filter(|n| n.starts_with(char::is_alphabetic))?;
    Some(format!("{0} {0} {1}", R::DASH, name.replacen('=', " ", 1)))
}

/// `++` after or before a name (`C++20`, `i++`).
fn plus_plus<R: Rules>(t: &str) -> Option<String> {
    t.contains("++").then(|| t.replace("++", &format!(" {0} {0} ", R::PLUS)))
}

/// A path of code (`Vec::new`).
fn path(t: &str) -> Option<String> {
    t.contains("::").then(|| t.replace("::", " "))
}

/// Names with a slash or `&` between them: the path of a file or of the web has the word of the slash
/// (`src/main.rs`), and words have a space (`TCP/IP`, `HTTP/2`, `and/or`). A pair of one letter (`w/o`) can be an
/// abbreviation.
fn slashes<R: Rules>(t: &str) -> Option<String> {
    let capitals = |p: &str| p.chars().all(|c| c.is_uppercase() || c == '&');
    if t.contains('&') {
        let letters = t.split('&').all(is_letters);
        return letters.then(|| t.replace('&', &format!(" {} ", R::AND)));
    }
    let parts: Vec<&str> = t.split('/').collect();
    if parts.len() < 2 || parts.contains(&"") {
        return None;
    }
    let named = parts.iter().all(|p| p.starts_with(char::is_alphanumeric));
    if named && parts.iter().any(|p| is_file_name(&p.split('.').collect::<Vec<_>>())) {
        return Some(parts.join(&format!(" {} ", R::SLASH)));
    }
    let word = |p: &&str| {
        p.split('-').all(is_letters)
            && (p.chars().count() > 1 || capitals(t.replace('/', "").as_str()))
    };
    let version =
        parts.len() == 2 && parts[0].len() > 1 && capitals(parts[0]) && is_number::<R>(parts[1]);
    (version || parts.iter().all(word)).then(|| parts.join(" "))
}

/// A name with `_` between its words (`max_value`).
fn low_lines(t: &str) -> Option<String> {
    let words: Vec<&str> = t.split('_').collect();
    let known = words.iter().any(|w| is_letters(w)) && !words.contains(&"");
    (words.len() > 1 && known).then(|| words.join(" "))
}

/// A word or a number with a power after it (`x²`, `10⁻³`).
fn powers<R: Rules>(t: &str) -> Option<String> {
    let (base, run) = t.split_at(t.find(|c| SUPERSCRIPTS.contains(c))?);
    let known = is_letters(base) || is_number::<R>(base);
    known
        .then(|| superscripts::<R>(t))
        .filter(|_| R::power(run).is_some())
        .map(|said| said.split_whitespace().map(say_part::<R>).collect::<Vec<_>>().join(" "))
}

/// The words of the middle of a token when a rule reads all of it, or None.
fn whole<R: Rules>(core: &str) -> Option<(String, Sure)> {
    if let Some(words) = R::guess(core) {
        return Some((words, Sure::Guess));
    }
    if let Some(words) = unit_alone::<R>(core) {
        return Some((words, Sure::Read));
    }
    let rules: [&dyn Fn(&str) -> Option<String>; 15] = [
        &|c| symbol::<R>(c).map(str::to_string),
        &R::rule,
        &number_and_unit::<R>,
        &number_per::<R>,
        &duration::<R>,
        &signed_number::<R>,
        &fraction::<R>,
        &mixed::<R>,
        &size::<R>,
        &years::<R>,
        &file_name::<R>,
        &extension::<R>,
        &powers::<R>,
        &|c| is_number::<R>(c).then(|| R::number(c, None)),
        &|c| is_plain(c).then(|| c.to_string()),
    ];
    if let Some(text) = rewrites::<R>().iter().find_map(|rewrite| rewrite(core)) {
        let said: Vec<Said> = text.split_whitespace().map(say::<R>).collect();
        let words: Vec<&str> = said.iter().map(|s| s.words.as_str()).collect();
        return Some((words.join(" "), said.iter().map(|s| s.sure).max()?));
    }
    rules
        .iter()
        .find_map(|rule| rule(core))
        .map(|words| (words, Sure::Read))
        .or_else(|| name::<R>(core))
}

/// True for letters with only marks, hyphens and apostrophes between them ("well-known", "U.S", "—").
fn is_plain(t: &str) -> bool {
    let joined = !t.starts_with('-') && !t.ends_with('-');
    t.chars().all(is_readable) && !t.contains("::") && (joined || !t.contains(char::is_alphabetic))
}

/// True for a character that has no sound and no sign: a combining mark or a soft hyphen.
fn is_joiner(c: char) -> bool {
    matches!(c, '\u{300}'..='\u{36f}' | '\u{ad}' | '\u{200b}'..='\u{200d}' | '\u{fe0f}')
}

/// One token of the text, as words.
fn say<R: Rules>(t: &str) -> Said {
    if let Some(words) = symbol::<R>(t) {
        // A star alone is "times", a pointer or a wildcard.
        return Said {
            words: words.to_string(),
            sure: if t == "*" { Sure::Guess } else { Sure::Read },
        };
    }
    let (lead, core, trail) = marks(t);
    if core.is_empty() {
        return Said { words: t.to_string(), sure: Sure::Read };
    }
    let (words, sure) = whole::<R>(core).unwrap_or_else(|| {
        let powers = superscripts::<R>(core);
        let said: Vec<String> = powers.split_whitespace().map(say_part::<R>).collect();
        (said.join(" "), Sure::Unread)
    });
    let sure = if is_factorial(core, trail) { Sure::Unread } else { sure };
    Said { words: format!("{lead}{words}{trail}"), sure }
}

/// True when the middle `core` and the end marks `trail` of a token can be the factorial of a variable (`n!`), or a
/// letter that ends an exclamation. No rule reads it.
pub fn is_factorial(core: &str, trail: &str) -> bool {
    trail.starts_with('!') && core.len() == 1 && core.starts_with(|c: char| c.is_ascii_lowercase())
}

/// `t` with no sign before its number or its amount (`~5ms`, `(<$5`), and the words of the sign, or None.
fn unsigned<R: Rules>(t: &str) -> Option<(String, &'static str)> {
    let (lead, _, _) = marks(t);
    let text = &t[lead.len()..];
    let (sign, words) = R::SIGNS.iter().find(|(sign, _)| text.starts_with(sign))?;
    let rest = &text[sign.len()..];
    let number = rest.starts_with(|c: char| c.is_ascii_digit())
        || R::MONEY.iter().any(|money| rest.starts_with(money.sign));
    number.then(|| (format!("{lead}{rest}"), *words))
}

/// The words of each written word of a cue, with the rules of `R`.
fn say_all<R: Rules>(words: &[&str]) -> Vec<Said> {
    let unsigned: Vec<Option<(String, &str)>> = words.iter().map(|w| unsigned::<R>(w)).collect();
    let numbers: Vec<&str> =
        words.iter().zip(&unsigned).map(|(w, u)| u.as_ref().map_or(*w, |(n, _)| n)).collect();
    let mut out = say_numbers::<R>(&numbers);
    for (i, sign) in unsigned.iter().enumerate() {
        // The sign of an amount has no words (`~R$ 20`): they are at its number.
        if let Some((_, words)) = sign
            && let Some(said) = out[i..].iter_mut().map(|s| &mut s.words).find(|w| !w.is_empty())
        {
            let (lead, _, _) = marks(said);
            said.insert_str(lead.len(), &format!("{words} "));
        }
    }
    out
}

/// The full words of a short word at `words[i]` (`e.g.`, `Dr.`, `EE. UU.`), and the written words that it takes. The full
/// stop stays at the end of a sentence.
fn short_word<R: Rules>(words: &[&str], i: usize) -> Option<(String, usize)> {
    let lead = marks(words[i]).0;
    R::SHORT.iter().find_map(|(short, said)| {
        let taken = short.split(' ').count();
        let text = words.get(i..i + taken)?.join(" ");
        let end =
            text[lead.len()..].strip_prefix(short).filter(|end| end.chars().all(is_end_mark))?;
        let next = words.get(i + taken);
        let capital = next.is_some_and(|n| marks(n).1.starts_with(char::is_uppercase));
        let stop = end.is_empty() && (next.is_none() || (*short == ETC && capital));
        Some((format!("{lead}{said}{}{end}", if stop { "." } else { "" }), taken))
    })
}

/// The number of a Roman numeral of `I`, `V` and `X`.
fn roman(t: &str) -> Option<u32> {
    let value = |c: char| match c {
        'I' => Some(1),
        'V' => Some(5),
        'X' => Some(10),
        _ => None,
    };
    let digits: Vec<u32> = t.chars().map(value).collect::<Option<_>>()?;
    let next = |i: usize| digits.get(i + 1).copied().unwrap_or(0);
    let sign = |i: usize, d: u32| if d < next(i) { -(d as i32) } else { d as i32 };
    u32::try_from(digits.iter().enumerate().map(|(i, &d)| sign(i, d)).sum::<i32>())
        .ok()
        .filter(|n| *n > 0)
}

/// The words of the token `core` that the next token (`ncore`, `ntrail`) decides, with those of the next token when they
/// change too, or None.
fn with_next<R: Rules>(
    core: &str,
    before: Option<&str>,
    ncore: &str,
    ntrail: &str,
    ends: bool,
) -> Option<(String, Option<String>)> {
    // A number and its unit (`50 ms`, `1 h`): the number in the gender of the unit.
    if let Some((words, gender)) = unit_words::<R>(ncore, is_one(core))
        && let Some(number) = quantity::<R>(core, gender)
    {
        // The last point of `9 a.m.` is a full stop only at the end of a sentence.
        let point = ncore.contains('.') && !ends;
        let ntrail = if point { ntrail.trim_start_matches('.') } else { ntrail };
        return Some((number, Some(format!("{words}{ntrail}"))));
    }
    // A whole number and its fraction (`1 1/2`).
    if core.len() < 3 && is_digits(core) && fraction::<R>(ncore).is_some() {
        let part = if ncore == "1/2" { R::HALF[0].to_string() } else { fraction::<R>(ncore)? };
        return Some((
            format!("{} {}", R::number(core, None), R::AND),
            Some(format!("{part}{ntrail}")),
        ));
    }
    // Half of a noun (`1/2 taza`), and a number and the noun that it counts (`21 mesas`).
    if core == "1/2" {
        let gender = R::counted("1", ncore, None)?;
        return Some((R::HALF[usize::from(gender == Gender::Feminine)].to_string(), None));
    }
    Some((quantity::<R>(core, R::counted(core, ncore, before)?)?, None))
}

/// The words of each written word of a cue with no sign before its numbers.
fn say_numbers<R: Rules>(words: &[&str]) -> Vec<Said> {
    let mut out: Vec<Said> =
        words.iter().map(|w| Said { words: w.to_string(), sure: Sure::Read }).collect();
    let mut i = 0;
    while i < words.len() {
        let t = words[i];
        if has_inline_form(t) {
            i += 1;
            continue;
        }
        let before = i.checked_sub(1).map(|b| words[b]);
        let one = before.is_some_and(|b| R::ARTICLES.contains(&b.to_lowercase().as_str()));
        if let Some(taken) = amount::<R>(words, i, one, &mut out) {
            i += taken;
            continue;
        }
        let (lead, core, trail) = marks(t);
        let next = words.get(i + 1).copied().filter(|n| !has_inline_form(n));
        let digit = |t: &str| marks(t).1.starts_with(|c: char| c.is_ascii_digit());
        let label = R::LABELS.iter().find(|(label, _)| t[lead.len()..] == **label);
        if let Some((_, said)) = label.filter(|_| next.is_some_and(digit)) {
            out[i].words = format!("{lead}{said}");
            i += 1;
            continue;
        }
        if let Some((said, taken)) = short_word::<R>(words, i) {
            out[i].words = said;
            out[i + 1..i + taken].iter_mut().for_each(|word| word.words.clear());
            i += taken;
            continue;
        }
        if let Some(n) = roman(core).filter(|_| before.is_some_and(|b| R::NUMBERED.contains(&b))) {
            out[i].words = format!("{lead}{}{trail}", R::number(&n.to_string(), None));
            i += 1;
            continue;
        }
        if let Some(("", ncore, ntrail)) = next.map(marks).filter(|_| trail.is_empty()) {
            let ends = words.get(i + 2).is_none_or(|n| marks(n).1.starts_with(char::is_uppercase));
            if let Some((said, second)) = with_next::<R>(core, before, ncore, ntrail, ends) {
                out[i].words = format!("{lead}{said}");
                i += 1;
                if let Some(second) = second {
                    out[i].words = second;
                    i += 1;
                }
                continue;
            }
        }
        let maths = before.is_some_and(is_maths_sign) || next.is_some_and(is_maths_sign);
        // A hyphen before a number can be a minus or a range, three digits after a number can be its thousands
        // (`1 000`), and a slash after one can be "per" (`3 days/week`).
        let after_number = before.is_some_and(|b| b.ends_with(|c: char| c.is_ascii_digit()));
        let unread = (t == "-" && next.is_some_and(digit))
            || (after_number && ((is_digits(core) && core.len() == 3) || core.contains('/')));
        out[i] = match multiplier::<R>(core).filter(|_| !maths) {
            Some(said) => Said { words: format!("{lead}{said}{trail}"), sure: Sure::Read },
            None if unread => Said { sure: Sure::Unread, ..say::<R>(t) },
            None => say::<R>(t),
        };
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{Language, Sure, has_inline_form, is_short_word, marks, read, spoken};

    #[test]
    fn a_word_in_the_inline_form_stays_as_it_is() {
        for language in [Language::English, Language::Portuguese, Language::Spanish] {
            assert_eq!(spoken(&["[GB](/ɡˈɪɡə/)", "4"], language)[0], "[GB](/ɡˈɪɡə/)");
        }
        assert!(has_inline_form("([GB](/a b/)),"));
        assert!(!has_inline_form("[a] b"));
    }

    #[test]
    fn marks_are_around_the_middle() {
        assert_eq!(marks("(f(x))."), ("(", "f(x)", ")."));
        assert_eq!(marks("a[0],"), ("", "a[0]", ","));
        assert_eq!(marks("GB]…"), ("", "GB", "]…"));
        assert_eq!(marks("(9.5%!\""), ("(", "9.5%", "!\""));
        assert_eq!(marks("n!"), ("", "n", "!"));
    }

    /// Each rule with its shortest form, in the languages that have it.
    #[test]
    fn a_rule_reads_all_of_its_form() {
        let (en, pt, es) = (Language::English, Language::Portuguese, Language::Spanish);
        for (language, text, said) in [
            // Multipliers, and `x` as a variable.
            (
                en,
                "12x faster, from 1x to 1.5x",
                "twelve times faster, from one time to one point five times",
            ),
            (en, "3x = 6, y = 2x and f(2x)", "three x equals six, y equals two x and f of two x"),
            (pt, "2x mais", "duas vezes mais"),
            (es, "21x más", "veintiuna veces más"),
            (pt, "1920x1080", "mil novecentos e vinte por mil e oitenta"),
            // Signs before and after a number.
            (
                en,
                "~5ms, <10%, >$5 and +20%",
                "about five milliseconds, less than ten percent, greater than five dollars and plus twenty percent",
            ),
            (en, "#1 and 30+ files", "number one and thirty plus files"),
            (
                pt,
                "~R$ 20, #1 e 30+ arquivos",
                "cerca de vinte reais, número um e mais de trinta arquivos",
            ),
            (
                es,
                "~5 ms, #1 y 30+ archivos",
                "cerca de cinco milisegundos, número uno y más de treinta archivos",
            ),
            // Ranges.
            (en, "10-20 % or 5ms-10ms", "ten to twenty percent or five to ten milliseconds"),
            (
                en,
                "$10-$20 and 1939–45",
                "ten to twenty dollars and nineteen thirty nine to forty five",
            ),
            (
                pt,
                "10-20% e 1939-1945",
                "dez a vinte por cento e mil novecentos e trinta e nove a mil novecentos e quarenta e cinco",
            ),
            (es, "2-3 h", "dos a tres horas"),
            // Money.
            (
                en,
                "$5M, $2 bn, €5k and US$1.5 billion",
                "five million dollars, two billion dollars, five thousand euros and one point five billion US dollars",
            ),
            (en, "$4M/year and a $5 bill", "four million dollars per year and a five dollar bill"),
            (
                pt,
                "R$ 2 bi, R$ 10k, US$ 20/mês, $5",
                "dois bilhões de reais, dez mil reais, vinte dólares por mês, cinco dólares",
            ),
            (
                es,
                "US$ 40 mil millones, US$ 2 M, 5 €",
                "cuarenta mil millones de dólares, dos millones de dólares, cinco euros",
            ),
            // Units and rates.
            (
                en,
                "3.6 m/s, 95 g/km, 50 tokens/s, 60 fps",
                "three point six metres per second, ninety five grams per kilometre, fifty tokens per second, sixty frames per second",
            ),
            (
                en,
                "25 m², 450 W, 20 mph and 90°",
                "twenty five square metres, four hundred fifty watts, twenty miles per hour and ninety degrees",
            ),
            (
                pt,
                "50 m², 1 g/cm³, 60 fps",
                "cinquenta metros quadrados, um grama por centímetro cúbico, sessenta quadros por segundo",
            ),
            (
                es,
                "15 kWh, 37,5 ºC, 60 fps",
                "quince kilovatios hora, treinta y siete coma cinco grados Celsius, sesenta cuadros por segundo",
            ),
            // Fractions.
            (
                en,
                "1/2, 2/3, 3/4, 1½ and 1 1/2",
                "one half, two thirds, three quarters, one and a half and one and a half",
            ),
            (pt, "1/3, 1/2 litro e 1½", "um terço, meio litro e um e meio"),
            (es, "1/3, 1/2 taza y 1½", "un tercio, media taza y uno y medio"),
            // Times, lengths of time and years.
            (en, "9am, 9 a.m. today, 3:15pm", "nine AM, nine AM today, three fifteen PM"),
            (en, "1h30m, the 1980s", "one hour and thirty minutes, the nineteen eighties"),
            (
                pt,
                "10h30, 10:30, 2m30s",
                "dez e trinta, dez e trinta, dois minutos e trinta segundos",
            ),
            // Ordinals, Roman numerals and labels.
            (en, "a 19th-century 1,000th", "a nineteenth-century one thousandth"),
            (es, "1er 1.er 3ra 1.º", "primer primer tercera primero"),
            (en, "Part II, the Part I and I", "Part two, the Part one and I"),
            (pt, "século XIX", "século dezenove"),
            (es, "siglo XXI", "siglo veintiuno"),
            (en, "No. 5", "number five"),
            (pt, "nº 5", "número cinco"),
            // Short words.
            (
                en,
                "e.g. this, i.e., cats, etc. Dr. Lee vs. me",
                "for example this, that is, cats, et cetera. Doctor Lee versus me",
            ),
            (pt, "o Sr. Silva, p. ex., etc.", "o senhor Silva, por exemplo, et cetera."),
            (es, "EE. UU. gana, p. ej. hoy", "Estados Unidos gana, por ejemplo hoy"),
            // Names, files, code and the web.
            (
                en,
                "UTF-8, K8s, ES2022, H264, MP4",
                "UTF-eight, K eight s, ES twenty twenty two, H two hundred sixty four, MP four",
            ),
            (en, "v1.4.2, 3.10", "v one point four point two, three point one zero"),
            (
                en,
                "index.d.ts, annex_b.pdf, report-07.xlsx",
                "index dot D dot T S, annex b dot P D F, report-zero seven dot X L S X",
            ),
            (
                en,
                "groove_v3.5.ogg, src/main.rs",
                "groove v three point five dot ogg, src slash main dot R S",
            ),
            (en, "https://www.example.com/ and www.aula.dev", "example dot com and aula dot dev"),
            (
                en,
                "C++20, C#, R&D, TCP/IP, and/or, std::vec",
                "C plus plus twenty, C sharp, R and D, TCP IP, and or, std vec",
            ),
            (en, "--watch, --port=8080", "dash dash watch, dash dash port eighty eighty"),
            (pt, "C++, --watch, TCP/IP", "C mais mais, traço traço watch, TCP IP"),
            (es, "C++, --watch, R&D", "C más más, guion guion watch, R y D"),
            // The gender of the noun.
            (es, "21 mesas, 21 problemas, 1 hora", "veintiuna mesas, veintiún problemas, una hora"),
            (pt, "2 páginas, 2 dias, 200 funções", "duas páginas, dois dias, duzentas funções"),
        ] {
            let words: Vec<&str> = text.split(' ').collect();
            let read = read(&words, language);
            let words: Vec<&str> =
                read.iter().map(|s| s.words.as_str()).filter(|w| !w.is_empty()).collect();
            assert_eq!(words.join(" "), said, "{text}");
            assert!(read.iter().all(|s| s.sure == Sure::Read), "{text}: {read:?}");
        }
    }

    #[test]
    fn a_form_that_no_rule_reads_is_unread() {
        let sure = |text: &str, language| read(&[text], language)[0].sure;
        for language in [Language::English, Language::Portuguese, Language::Spanish] {
            for text in [
                "Ca2+", "555-1234", "24/7", "11/12", "10-20", "-v", "0x7aed84", "a@b.com", "w/o",
                "x*y", "(n!)", "k!.",
            ] {
                assert_eq!(sure(text, language), Sure::Unread, "{text}");
            }
            for text in ["well-known", "U.S.", "it’s", "Oh!", "—", "...", "PostgreSQL", "“Oh”"]
            {
                assert_eq!(sure(text, language), Sure::Read, "{text}");
            }
        }
        for text in
            [["10", "-", "3"], ["x", "-", "1"], ["1", "000", "files"], ["3", "days/week", "or"]]
        {
            let read = read(&text, Language::English);
            assert!(read.iter().any(|s| s.sure == Sure::Unread), "{text:?}");
        }
        for text in ["3:00", "30s", "GB", "*", "5k", "30d"] {
            assert_eq!(sure(text, Language::English), Sure::Guess, "{text}");
        }
    }

    #[test]
    fn the_end_marks_of_a_word_with_nothing_to_read_go_to_the_word_before_it() {
        for (text, said) in [
            ("we use __, and", "we use, and"),
            ("we use, __. And", "we use. And"),
            ("is it? __.", "is it?"),
            ("(we use __), and", "(we use), and"),
            ("we use (__), and", "we use, and"),
            ("we use \"__\" and", "we use and"),
            ("[we](/w/) __, and", "[we](/w/), and"),
            ("we — __, and", "we, — and"),
            ("__, we use", "we use"),
            ("__ ~_ __.", ""),
        ] {
            let words: Vec<&str> = text.split(' ').collect();
            let words = spoken(&words, Language::English);
            let words: Vec<String> = words.into_iter().filter(|w| !w.is_empty()).collect();
            assert_eq!(words.join(" "), said, "{text}");
        }
    }

    #[test]
    fn a_short_word_does_not_end_a_sentence() {
        for (before, after) in [
            ("(No.", "5"),
            ("St.", "Peter"),
            ("O Sr.", "Silva"),
            ("av.", "Paulista"),
            ("e.g.", "Redis"),
            ("EE.", "UU."),
            ("UU.", "gana"),
            ("etc.", "and"),
        ] {
            assert!(is_short_word(before, after), "{before} {after}");
        }
        for (before, after) in [
            ("no.", "5"),
            ("No.", "She"),
            ("U.S.", "The"),
            ("etc.", "The"),
            ("UU.", "El"),
            ("it.", "Peter"),
        ] {
            assert!(!is_short_word(before, after), "{before} {after}");
        }
    }

    #[test]
    fn each_end_mark_gives_the_same_words() {
        let say = |text: &str, language| {
            let words: Vec<&str> = text.split(' ').collect();
            spoken(&words, language)
                .into_iter()
                .filter(|w| !w.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        };
        for (language, text, said) in [
            (Language::English, "$20", "twenty dollars"),
            (Language::English, "3.5 GB", "three point five gigabytes"),
            (Language::English, "5 s", "five seconds"),
            (Language::English, "9.5%", "nine point five percent"),
            (Language::English, "3:00", "three o'clock"),
            (Language::Portuguese, "R$ 20", "vinte reais"),
            (Language::Portuguese, "3,5 GB", "três vírgula cinco gigabytes"),
            (Language::Portuguese, "9,5%", "nove vírgula cinco por cento"),
            (Language::Portuguese, "3:00", "três horas"),
            (Language::Spanish, "US$ 20", "veinte dólares"),
            (Language::Spanish, "3,5 GB", "tres coma cinco gigabytes"),
            (Language::Spanish, "9,5%", "nueve coma cinco por ciento"),
            (Language::Spanish, "3:00", "tres horas"),
        ] {
            for end in [".", "?", "!", "…", "...", "?!", "!\"", ".)"] {
                assert_eq!(say(&format!("{text}{end}"), language), format!("{said}{end}"));
            }
        }
    }
}
