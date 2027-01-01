//! # What it is
//!
//! A text normaliser for speech, as the one of NVIDIA NeMo is. It writes a text as the words that a person says, in British
//! English, Brazilian Portuguese and Spanish: `R$ 20` is "vinte reais". A voice then says letters only, never a digit or a
//! sign. It knows only words of a text: a written word, a sentence, a mark, a number.
//!
//! ```
//! use aula_text_to_words::{Language, text_to_words};
//!
//! let spoken = text_to_words("Custa R$ 20 por mês.", Language::Portuguese, &[]).unwrap();
//! let words: Vec<_> = spoken.iter().map(|one| one.words.as_str()).collect();
//! assert_eq!(words, ["Custa", "vinte reais", "por", "mês."]);
//!
//! let errors = text_to_words("Open 24/7.", Language::English, &[]).unwrap_err();
//! assert_eq!(errors[0].text, "24/7");
//! ```
//!
//! It is the front end of the voices of aula: the first step from a text to a sound. `123` becomes "one hundred and twenty
//! three" here, so the next step, the model of `aula-voice-g2p`, never gets a digit or a sign. The training of that model
//! prepares its texts with this step too. So the model learns only the words that this step writes, and it does not spend its
//! size on the ways to write a number, a date or a price.
//!
//! It does not know the text better than its author. It writes only what has one meaning, so that the author can write `$20`
//! and the caption shows `$20`. It leaves each other choice to the author. A word of small letters is always itself: the
//! words beside it do not change it.
//!
//! It is one crate because the forms of a text, its marks and its short words are one set of rules: the full stop of `e.g.` is
//! a part of the word, and not the end of a sentence. It needs no model.
//!
//! # What it refuses
//!
//! - **A form with more than one meaning.** `24/7` can be a fraction, a date or a choice. The step does not take the most
//!   probable one: it gives an error, with the words of each reading (`2/5/2020`) or the forms to write. A form gets a row of the table only when all its texts
//!   have one meaning.
//! - **Mathematics and chemistry.** `y = 3x + 2`, `x²` and `H₂O` are errors. The author writes the words. Numbers are read,
//!   also with a sign (`~40`, `-5`), a fraction (`½`) or a unit (`9.81 m/s²`), and so is the name of a Greek letter (`π`).
//! - **A form that no row has.** The table is all that the step reads. Code, an address and a telephone number are errors.
//! - **The sound of a word.** A table of the phonemes of each language looks right here, because the forms are of each
//!   language too. `aula-voice-g2p` has it.
//! - **The word list of a product or of an author.** The caller gives the places of the words that it knows.
//!
//! Its API has no phoneme, no voice, no time, no file and no setting.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `text_to_words`, with `Language` | The one function | `normalize` of NeMo |
//! | `SpokenForm` | A written word, or a group of them (`R$ 20`), and its words | |
//! | `Unclear`, `Why` | A part that is refused: its place, and its readings, or why it has none and what to write | An error of a parser |
//! | `OPENING`, `FINAL`, `CLAUSE`, `is_end_mark`, `without_closing` | The one list of the marks of a text | The punctuation of a tokenizer |
//! | `sentence_starts`, `ends_sentence` | Where a sentence of a text ends. The voice, its training and the captions use this one rule: a full stop after `e.g.`, or after the `No.` of `No. 5`, does not end a sentence | `sent_tokenize` of NLTK |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Find the phonemes of a word | `aula-voice-g2p` |
//! | Say the names that aula or a project knows (`C++`, `4K`) | `aula-narration` |
//! | Split the text of a chapter into words | `aula-timing` |
//!
//! # What it reads
//!
//! At each written word, the longest form wins. `all` is the three languages.
//!
//! | Form | Languages | Written | Words |
//! | --- | --- | --- | --- |
//! | whole number | all | `4500` | four thousand five hundred |
//! | digits | all | `007` | zero zero seven |
//! | decimal | all | `3.14` | three point one four |
//! | decimal with a point | pt | `3.5` | três ponto cinco |
//! | number and scale | pt es | `200 mil mulheres` | duzentas mil mulheres |
//! | number with a sign | all | `~40` | about forty |
//! | ordinal | en | `22nd` | twenty second |
//! | ordinal | pt es | `2ª` | segunda |
//! | ordinal | es | `3er` | tercer |
//! | fraction | all | `2½` | two and a half |
//! | fraction | all | `1 1/2` | one and a half |
//! | times | all | `12×` | twelve times |
//! | range | all | `10–20` | ten to twenty |
//! | money | all | `$3.50` | three dollars and fifty cents |
//! | money | pt es | `20,50 €` | veinte euros con cincuenta céntimos |
//! | money | all | `50¢` | fifty cents |
//! | quantity | all | `9.81 m/s²` | nine point eight one metres per second squared |
//! | quantity | all | `10%–20%` | ten to twenty percent |
//! | quantity | en | `2½ km` | two and a half kilometres |
//! | unit | all | `km/h` | kilometres per hour |
//! | date | en | `2 May 2020` | the second of May twenty twenty |
//! | date | en | `May 2, 2020` | May the second, twenty twenty |
//! | date | pt es | `2 de maio de 2020` | dois de maio de dois mil e vinte |
//! | date | pt es | `02/05/2020` | dois de maio de dois mil e vinte |
//! | date | all | `2020-05-02` | the second of May twenty twenty |
//! | range of years | all | `1914-1918` | nineteen fourteen to nineteen eighteen |
//! | year with a prefix | all | `mid-1990` | mid nineteen ninety |
//! | decade | en | `1990s` | nineteen nineties |
//! | decade | en | `’90s` | nineties |
//! | time | pt es | `9:30 h` | nueve y treinta |
//! | time | en | `9.30 am` | nine thirty AM |
//! | hours | pt es | `14h30` | catorze horas e trinta minutos |
//! | words | all | `well-known` | well-known |
//! | name with a number | all | `B12` | B twelve |
//! | name with a number | all | `COVID-19` | COVID nineteen |
//! | compound | en | `20-year-old` | twenty year old |
//! | compound | en | `mid-19th-century` | mid nineteenth century |
//! | version | all | `v1.4` | version one point four |
//! | name with a dot | all | `package.json` | package dot json |
//! | initials | all | `U.S. law` | U S law |
//! | and | all | `R&D` | R and D |
//! | abbreviation | all | `e.g. a cat` | for example a cat |
//! | number sign | pt es | `nº` | número |
//! | label | all | `pp. 5–7` | pages five to seven |
//! | Roman number | all | `século XIX` | século dezenove |
//! | Roman number | en | `World War II` | World War two |
//! | law | pt es | `Lei 8.078/1990` | Lei oito mil e setenta e oito de mil novecentos e noventa |
//! | Greek letter | all | `β-lactam` | beta lactam |
//!
//! A unit, a currency, an abbreviation, a label, a sign and a Greek letter are lists: `src/units.rs`, `src/facts.rs`, and
//! `src/en.rs`, `src/pt.rs` and `src/es.rs` for each language.
//!
//! These readings can be a surprise:
//!
//! - A number of up to four digits is a quantity: `Room 101` is "one hundred and one".
//! - An English unit has the plural before a noun too: `100 m race` is "one hundred metres race". Write `100-metre`.
//!
//! # What it refuses to read
//!
//! | Written | Languages | Why it is refused |
//! | --- | --- | --- |
//! | `10-20` | all | a hyphen between numbers has more than one meaning: a range, a score, a difference or a code |
//! | `2/5/2020` | en | it is the day or the month first |
//! | `1/3` | all | `/` between two numbers is a fraction or a date |
//! | `24/7` | all | `/` has more than one meaning: a fraction, a date or a choice |
//! | `5m` | all | letters that touch a number have more than one meaning: a unit, a name or a short word |
//! | `MC-1000` | all | the number of a name or a code is read as one number or digit by digit |
//! | `F-16` | all | the number of a name or a code is read as one number or digit by digit |
//! | `50000` | all | a number of five digits or more with no groups is a number or a code |
//! | `1024 bytes` | en | it is a year or a quantity |
//! | `10 000` | en pt | a space can be inside one number or between two |
//! | `St.` | all | `St` is Saint or Street |
//! | `Dr.` | en | `Dr` is Doctor or Drive |
//! | `No 5` | en | it is the word "no" or "number" |
//! | `3 x 4` | all | a cross between two numbers is "times" or "by" |
//! | `2020 $20` | all | the sign can belong to each of the two numbers |
//! | `3:16` | all | a colon between numbers is a ratio, a score, a verse or a time |
//! | `$ 20` | pt es | `$` is the sign of more than one currency |
//! | `11 98765` | all | numbers side by side are a telephone number, a list or one number |
//! | `Monday–Friday` | all | an en dash between words is "to", "and" or "against" |
//! | `10 – 20` | all | a hyphen or an en dash between spaces is a pause, a range or a minus |
//! | `x = 5` | all | it is a formula, or it has a sign of one, and aula does not read it |
//! | `x²` | all | it is a formula, or it has a sign of one, and aula does not read it |
//! | `f(x)` | all | it is a formula, or it has a sign of one, and aula does not read it |
//! | `Fri.` | en | the short form of a day is also a word |
//!
//! There are eight more cases:
//!
//! - A short word with more than one meaning: `Sr.` in English, `Cap.` in Portuguese, `Col.` in Spanish. `asked` of each
//!   language has them.
//! - A point that belongs to a word and can also end the sentence: `the U.S. Army`, `J. Smith`, `vitamin C. Scurvy`,
//!   `Apple Inc. Chairman`. See the next section.
//! - `I` after an English label with a point: `vol. I` is "volume one", or the sentence ends and "I" is the word. "No." and
//!   "art." are words too, so in `No. I left.` and `modern art. I think` the sentence ends, with no error.
//! - A number whose form has a gender, in Portuguese and Spanish, when the text does not give the gender. In `Entre as
//!   pessoas, 200 votaram`, the number is "duzentos" or "duzentas". The gender comes from an article before the number, or from
//!   the noun after it. A noun for persons is masculine: `200 atletas` is "duzentos". A noun
//!   with two genders and two meanings needs the article: `200 caixas` is an error, and `os 200 caixas` is read.
//!   In the same way, the Spanish `1.º` needs a known noun after it, or none: "primer" or "primero". A number that names itself is masculine: `página 21`, `1, 2, 3`, a year.
//! - An English number from `1000` to `2099` with no comma, when it counts a plural noun: `holds 1024 bytes`. It is a year
//!   in all other places, and also after "the", "in" at the start of a sentence, "since" or a month: `the 1945 elections`.
//!   `1500 people` has the same words as a year and as a quantity, so it is read.
//! - A Roman number after a name: `Napoleon III` is "three" or "the third".
//! - A value that is not possible: `32 May`, `25:00`, `21th`, and a range that goes down (`10–5`).
//! - A unit that is also a letter or a word: `5 A`, `16 K`, `Ω` with no number.
//!
//! # A point with two meanings
//!
//! The point of initials (`U.S.`), of one capital letter (`J.`) and of some abbreviations (`Inc.`, `a.m.`, `EE. UU.`) can
//! also end the sentence. The next word decides:
//!
//! | The next word | The point | Written |
//! | --- | --- | --- |
//! | It starts with a small letter | It does not end the sentence | `the U.S. dollar` |
//! | It is a word that starts a sentence | It ends the sentence | `in the U.S. The prices rose.` |
//! | Another word with a capital letter, or a number | It is refused | `the U.S. Army` |
//!
//! `starters` of each language has the words that start a sentence. A usual surname is not in it: `K. He` is a name. A
//! word that is missing there gives one more error, never a wrong cut with no error. The Spanish articles are in it, so a
//! name such as `M. La Rosa` is cut.
//!
//! These have one meaning, and are not refused:
//!
//! - A short word that needs a word after it never ends a sentence: `e.g.`, `Mr.`, `p. ej.`, `No. 5`.
//! - `etc.` and `et al.` before a capital letter always end it.
//! - The short form of a label or a unit never ends it before a small letter: `43 min. a pé`, `al núm. mayor`.
//! - A final mark inside a closing quotation mark or bracket does not end it before a small letter: `"Why?" she asked.`
//!
//! # The gender of a noun
//!
//! `src/nouns-pt.txt` and `src/nouns-es.txt` have the nouns whose gender their ending does not show. `tools/nouns.py` writes
//! them from public data (see `NOTICE`). On the 1,000 most frequent nouns of a corpus, the gender is right for 96 % to 98 % and wrong
//! for at most 2. The other nouns are not known, and a number before one of them is an error.

mod en;
mod es;
mod facts;
mod forms;
mod gender;
mod marks;
mod numbers;
mod pt;
mod sentences;
#[cfg(test)]
mod tests;
mod unclear;
mod units;

use std::ops::Range;

pub use marks::{CLAUSE, FINAL, OPENING, is_end_mark, without_closing};
pub use sentences::{ends_sentence, sentence_starts};

use forms::{Found, Rule, Table, WORDS};
pub use unclear::Why;
use unclear::{INCHES, NO_FORM, No, one_of};

/// The language of a text.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    /// British English (`en-GB`).
    English,
    /// Brazilian Portuguese (`pt-BR`).
    Portuguese,
    /// Spanish of America (`es-419`).
    Spanish,
}

/// A written word, or a group of them such as `R$ 20`, and its words.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SpokenForm {
    /// Its place in the text, in bytes.
    pub written: Range<usize>,
    /// Its words, with the marks of the sentence around them.
    pub words: String,
}

/// A part of a text that the step does not read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Unclear {
    /// Its place in the text, in bytes.
    pub written: Range<usize>,
    /// The part as it is written, with no marks around it. It ends with a point only when the point is what is not clear.
    pub text: String,
    /// Why the step does not read it.
    pub why: Why,
}

/// The words that a person says for each written word of `text`. `given` has the places of the words whose sound the
/// caller has: they are not in the answer, and the words around them see them.
///
/// # Errors
///
/// Each part of the text that has no form in the table, or that has more than one meaning.
pub fn text_to_words(
    text: &str,
    language: Language,
    given: &[Range<usize>],
) -> Result<Vec<SpokenForm>, Vec<Unclear>> {
    let table = Table::of(language);
    let mut places = vec![];
    let mut written = vec![];
    for word in text.split_whitespace() {
        let start = word.as_ptr() as usize - text.as_ptr() as usize;
        let word = marks::composed(word);
        if !word.is_empty() {
            places.push(
                start
                    ..start + text[start..].find(char::is_whitespace).unwrap_or(text.len() - start),
            );
            written.push(word);
        }
    }
    let line = written.join(" ");
    let words: Vec<&str> = written.iter().map(String::as_str).collect();
    let is_given = |at: usize| {
        given.iter().any(|one| one.start < places[at].end && places[at].start < one.end)
    };
    let (mut spoken, mut unclear) = (vec![], vec![]);
    let (mut at, mut start) = (0, 0);
    while at < words.len() {
        let mut count = 1;
        if !is_given(at) {
            let answer = longest(table, &line[start..], &words, at, is_given);
            count = answer.count;
            let place = places[at].start..places[at + count - 1].end;
            match answer.words {
                Ok(words) => spoken.push(SpokenForm { written: place, words }),
                Err(why) => {
                    let from = place.start + text[place.clone()].len()
                        - text[place.clone()].trim_start_matches(|c| OPENING.contains(c)).len();
                    let mut part = text[from..place.end].trim_end_matches(is_end_mark);
                    // `f(8)` ends with its own bracket.
                    if part.contains('(')
                        && !part.contains(')')
                        && text[from + part.len()..].starts_with(')')
                    {
                        part = &text[from..=from + part.len()];
                    }
                    let part = if part.is_empty() { &text[place.clone()] } else { part };
                    unclear.push(Unclear { written: place, text: part.to_string(), why });
                }
            }
        }
        start += words[at..at + count].iter().map(|word| word.len() + 1).sum::<usize>();
        at += count;
    }
    // A given word too: the caller has its sound, and its point has two meanings.
    for (part, why) in marks::two_meanings(&words, table.facts) {
        let place = places[part.start].start..places[part.end - 1].end;
        if unclear
            .iter()
            .all(|one| one.written.end <= place.start || place.end <= one.written.start)
        {
            let text = text[place.clone()].trim_start_matches(|c| OPENING.contains(c));
            let text = without_closing(text).to_string();
            unclear.push(Unclear { written: place, text, why });
        }
    }
    unclear.sort_by_key(|one| one.written.start);
    if unclear.is_empty() { Ok(spoken) } else { Err(unclear) }
}

/// What a row of the table gives for the text at a written word.
struct Answer {
    name: &'static str,
    /// The bytes to the end of its form, with no marks after it.
    length: usize,
    /// The number of its written words.
    count: usize,
    words: Result<String, Why>,
}

/// The answer of each row that has the text from the word `first`, which starts at the start of `line`.
fn answers(table: &Table, line: &str, words: &[&str], first: usize) -> Vec<Answer> {
    let language = table.facts.language;
    let answer = |row: &forms::Row| {
        let parts = row.pattern.captures(line)?;
        let part = |name| parts.name(name).map_or("", |part| part.as_str());
        let (lead, text, trail) = (part("lead"), part("form"), part("trail"));
        let count = line[..lead.len() + text.len() + trail.len()].split(' ').count();
        let found = Found {
            facts: table.facts,
            name: row.name,
            lead,
            text,
            trail,
            all: words,
            first,
            count,
            parts,
        };
        let said = match &row.words {
            _ if text.is_empty() => return None,
            Rule::Read(read) => read(&found),
            Rule::Refuse(form) => match one_of((form.readings)(&found)) {
                Err(No::Unclear(readings)) => Err(No::Unclear(readings)),
                _ => form.refusal.refuse(language),
            },
        };
        let words = match said {
            Ok(_) if is_open_quote(words, first, &found) => Err(INCHES.why(language)),
            Ok(said) => {
                let point = if found.ends_sentence() && !said.ends_with('.') { "." } else { "" };
                Ok(format!("{lead}{said}{point}{trail}"))
            }
            Err(No::Unclear(why)) => Err(why),
            Err(No::OtherForm) => return None,
        };
        Some(Answer { name: row.name, length: lead.len() + text.len(), count, words })
    };
    table.rows.iter().filter_map(answer).collect()
}

/// The longest form at a written word. At the same length, a form that is read comes before one that is refused, and
/// "words" is the last one that is read.
fn longest(
    table: &Table,
    line: &str,
    words: &[&str],
    first: usize,
    is_given: impl Fn(usize) -> bool,
) -> Answer {
    let answers = answers(table, line, words, first).into_iter();
    let free = answers.filter(|one| !(first..first + one.count).any(&is_given));
    let rank = |one: &Answer| (one.length, one.words.is_ok(), one.name != WORDS);
    let only_marks =
        |word: &str| word.chars().all(|c| is_end_mark(c) || OPENING.contains(c) || c == '—');
    // Two refusals can be at one place: the message is that of the first row.
    free.rev().max_by_key(rank).unwrap_or_else(|| {
        let word = words[first];
        let words = if only_marks(word) {
            Ok(word.to_string())
        } else {
            Err(NO_FORM.why(table.facts.language))
        };
        Answer { name: "", length: 0, count: 1, words }
    })
}

/// True for `12"`: a quotation mark after a digit that closes nothing.
fn is_open_quote(words: &[&str], first: usize, found: &Found<'_>) -> bool {
    let quote = found.trail.chars().next().filter(|c| "\"”'’".contains(*c));
    let Some(quote) = quote.filter(|_| found.text.ends_with(|c: char| c.is_ascii_digit())) else {
        return false;
    };
    let before = || words[..first].iter().flat_map(|word| word.chars()).chain(found.lead.chars());
    let count = |marks: &str| before().filter(|c| marks.contains(*c)).count();
    match quote {
        '"' => count("\"").is_multiple_of(2),
        '”' => count("“") <= count("”"),
        _ => count("‘") == 0 && !found.lead.contains('\''),
    }
}
