//! # What it is
//!
//! A text normaliser for speech, as the one of NVIDIA NeMo is. It writes one sentence as the words that a person says, in British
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
//! It is the front end of the voices of aula: the first step from a text to a sound. `42` becomes "forty
//! two" here, so the next step, the model of `aula-voice-g2p`, never gets a digit or a sign. The training of that model
//! prepares its texts with this step too. So the model learns only the words that this step writes, and it does not spend its
//! size on the ways to write a number, a date or a price.
//!
//! It does not know the text better than its author. It writes only what has one meaning, so that the author can write `5%`
//! and the caption shows `5%`. It leaves each other choice to the author. The words beside a form do not
//! change it, with one exception: the English `I` asks only directly after a word with a capital letter.
//!
//! It is one crate because the forms of a text and its marks are one set of rules: a point is a part of `3.14`, and it ends the
//! sentence after `3.`. It needs no model.
//!
//! # What it refuses
//!
//! - **A form with more than one meaning.** `24/7` can be a fraction, a date or a choice. The step does not take the most
//!   probable one: it gives an error, with the words of each reading (`2/5/2020`) or the forms to write. One
//!   function, `decide`, takes the readings of all the rules that match: one reading is the words, and two are an error.
//! - **The end of a sentence inside a text.** To cut a text into sentences looks right here, but a point also belongs to a short
//!   word (`Sta.`, `min.`), and no list has them all. The author gives one sentence
//!   ([ADR 86](../../docs/adr/86-unclear-text-is-an-error-an-unsure-sound-is-a-warning.md)). A final mark with more text after it is an error.
//! - **A short form.** `Mr`, `etc`, `ie` and `Gen` are errors in each place, with and without the point. The error has each full
//!   word, and the letters themselves when people also say them: "General", or "Gen" as in "Gen Z". A short form that is also a word
//!   of a dictionary is an error only with the point: `art.` is "article", or "art" at the end of a sentence. `src/short.rs` has the two
//!   lists. Each other word is said as it is written.
//! - **Initials with their points.** `U.S.` is an error in each place, with the word to write: `US`.
//! - **Mathematics and chemistry.** `y = 3x + 2`, `x²` and `H₂O` are errors. The author writes the words. Numbers are read,
//!   also with a sign (`~40`, `-5`), a fraction (`½`) or a percent sign (`5%`), and so is the name of a Greek letter (`π`).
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
//! | `Unclear`, `Why` | A part that is refused: its place, and its readings, or why it has none and what to write, or that the sentence ends inside the text | An error of a parser |
//! | `OPENING`, `FINAL`, `CLAUSE`, `is_end_mark`, `without_closing` | The one list of the marks of a text | The punctuation of a tokenizer |
//! | `composed` | A text in the composed form of Unicode (NFC), without three characters that a person does not see. `text_to_words` and the text model of `aula-voice-g2p` read a text in this form | |
//! | `ends_sentence` | True for a text with a final mark at its end. The caller has the texts of the author, and this says which of them end a sentence | |
//! | `lower_first` | A word with a small first letter. The start of a sentence has a capital letter: without it, the word is the same one as inside a sentence | |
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
//! At each written word, the longest form wins. `all` is the three languages. A form with two readings is an error with the words of
//! each one.
//!
//! | Form | Languages | Written | Words |
//! | --- | --- | --- | --- |
//! | whole number | all | `4,500` | four thousand five hundred |
//! | digits | all | `007` | zero zero seven; or oh oh seven |
//! | decimal | all | `3.14` | three point one four; or three point fourteen; or three fourteen |
//! | number and scale | pt es | `200 mil` | duzentos mil; or duzentas mil |
//! | number with a sign | all | `~40` | about forty |
//! | ordinal | en | `22nd` | twenty second |
//! | ordinal | pt es | `2ª` | segunda |
//! | ordinal | es | `3er` | tercer |
//! | fraction | all | `2½` | two and a half |
//! | fraction | all | `1 1/2` | one and a half |
//! | times | all | `12×` | twelve times |
//! | product or size | all | `3 x 4` | three times four; or three by four |
//! | range | all | `10–20` | ten to twenty; or ten twenty |
//! | money | all | `$3.50` | three dollar fifty; or three dollars and fifty cents |
//! | money | pt es | `20,50 €` | veinte euros con cincuenta céntimos |
//! | money | all | `50¢` | fifty cent; or fifty cents |
//! | quantity | all | `9.81 m/s²` | nine point eight one metre per second squared; or nine point eight one metres per second squared |
//! | quantity | all | `10%–20%` | ten to twenty percent |
//! | quantity | all | `1 1/2 km` | one and a half kilometre; or one and a half kilometres |
//! | quantity | all | `2½ km` | two and a half kilometre; or two and a half kilometres |
//! | unit | all | `km/h` | kilometre per hour; or kilometres per hour |
//! | date | en | `May 2, 2020` | May the second, twenty twenty |
//! | date | en | `May 2nd` | May the second |
//! | month and number | en | `May 2` | May the second; or May two |
//! | date | pt es | `2 de maio de 2020` | dois de maio de dois mil e vinte |
//! | date | pt es | `02/05/2020` | dois de maio de dois mil e vinte |
//! | date | all | `2020-05-02` | May the second, twenty twenty |
//! | date | en | `2/5/2020` | May the second, twenty twenty; or February the fifth, twenty twenty |
//! | month and year | en | `May 1968` | May nineteen sixty eight |
//! | month and year | pt es | `maio de 1968` | maio de mil novecentos e sessenta e oito |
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
//! | and | all | `Q&A` | Q and A |
//! | Latin words | all | `et al` | et al |
//! | and, or | all | `and/or` | and or |
//! | number sign | pt es | `nº` | número |
//! | label | all | `§ 5–7` | section five to seven |
//! | law | pt es | `Lei 8.078/1990` | Lei oito mil e setenta e oito de mil novecentos e noventa |
//! | Greek letter | all | `β-lactam` | beta lactam |
//!
//! A unit, a currency, an abbreviation, a label, a sign and a Greek letter are lists: `src/units.rs`, `src/facts.rs`, and
//! `src/en.rs`, `src/pt.rs` and `src/es.rs` for each language.
//!
//! A rule sees only the characters of its form, and the marks that touch it. A mark can add a meaning: `5!`, `12"`, `(2,2)`.
//!
//! # What it refuses to read
//!
//! | Written | Languages | Why it is refused |
//! | --- | --- | --- |
//! | `2 May 2020` | en | the day before the month has "the" or not, or it counts what is after the month |
//! | `10-20` | all | a hyphen between numbers has more than one meaning: a range, a score, a difference or a code |
//! | `1/3` | all | `/` between two numbers is a fraction or a date |
//! | `24/7` | all | `/` has more than one meaning: a fraction, a date or a choice |
//! | `5m` | all | letters that touch a number have more than one meaning: a unit, a name or a short word |
//! | `MC-1000` | all | the number of a name or a code is read as one number or digit by digit |
//! | `F-16` | all | the number of a name or a code is read as one number or digit by digit |
//! | `50000` | all | a number of five digits or more with no groups is a number or a code |
//! | `10 000` | en pt | a space can be inside one number or between two |
//! | `No 5` | en | it is the word "no" or "number" |
//! | `2020 $20` | all | the sign can belong to each of the two numbers |
//! | `3:16` | all | a colon between numbers is a ratio, a score, a verse or a time |
//! | `€20 euro` | all | the money is written twice, as a sign and as a word |
//! | `$ 20` | pt es | `$` is the sign of more than one currency |
//! | `11 98765` | all | numbers side by side are a telephone number, a list or one number |
//! | `5'10` | all | the mark after the number is inches or feet, minutes or seconds, or a quotation mark |
//! | `Monday–Friday` | all | an en dash between words is "to", "and" or "against" |
//! | `10 – 20` | all | a hyphen or an en dash between spaces is a pause, a range or a minus |
//! | `x = 5` | all | it is a formula, or it has a sign of one, and aula does not read it |
//! | `x²` | all | it is a formula, or it has a sign of one, and aula does not read it |
//! | `f(x)` | all | it is a formula, or it has a sign of one, and aula does not read it |
//! | `$P_t$` | all | `$` is not in a price that aula reads |
//! | `U.S.` | all | its point belongs to the short word, or it also ends the sentence |
//!
//! There are twelve more cases:
//!
//! - A final mark (`.`, `!`, `?`, `…`) with more text after it: `It ends. Then it starts.`, `a 43 min. a pé`, `J. Smith`. A short
//!   word that is also a word or a letter is that word at the end of the text: `He said no.`, `vitamin B.`
//! - A number whose form has a gender, in Portuguese and Spanish: `200`, `21`, `1938`, `½`.
//! - An English number of three or four digits with no comma: `110` is "one ten" or "one hundred and ten", and `1945` is a year or a
//!   quantity. `200` and `1,945` have one reading.
//! - A number with a point, in English and Spanish: `3.125` is a decimal, or a version whose parts are whole numbers ("three point
//!   one hundred and twenty five"), and `9.30` is a time too. `3.1` and `0.001` have one reading.
//! - Three numbers with points that are also a date, with the day or the month first: `19.12.86`. `1.2.3` is only a version.
//! - `404` in Portuguese and Spanish: a quantity, or digit by digit.
//! - An English unit or currency: `16 GB` is "sixteen gigabytes", or "sixteen gigabyte" as in "a 16 GB stick". A unit with no number
//!   is singular or plural too: `the kg`.
//! - A Portuguese number with a point that does not separate groups of three digits: `3.5`, `R$ 3.50`. The comma is the mark of a
//!   decimal.
//! - A round number of millions in Portuguese and Spanish: "quatro milhões" or "quatro milhões de".
//! - The Spanish `1.º` and `3.º`: "primer" or "primero".
//! - A whole number and a fraction in Portuguese and Spanish: `2½`.
//! - A word in capital letters that is a correct Roman number: `George V`, `século XIX`, `CD`. A word is a run of letters and
//!   digits, and each other mark separates two words: `X-ray`, `DC-10` and `V&VI` ask, and `V8` does not. The word as it is, in small
//!   letters, is one of the readings: "mix" for `MIX`. The English `I` asks only directly after a word with a capital letter, with no
//!   pause between them: `World War I`, `Then I left`.
//! - A law with a year of two digits: `Lei 200/67`. Its century is not in the text.
//! - `!` directly after one letter or a number: `n!`, `1,000!`. It is a factorial or a loud end.
//! - A quotation mark or an apostrophe directly after a digit: `12"`, `5'`, `“12”`. It is a measure, or the end of a quotation.
//! - A value that is not possible: `32 May`, `25:00`, `21th`, and a range that goes down (`10–5`).
//! - A number and a sign with more than one reading. A sign has the reading of each list that has it, the units and the scales, and
//!   a sign of one letter is also that letter: `5 m` is "five metres", "five million", or "five m" as in "item 5 m". In Spanish, `ha`
//!   is also a word: `2020 ha`.
//! - `Ω` with no number: the ohm or the letter.

mod en;
mod es;
mod facts;
mod forms;
mod marks;
mod numbers;
mod pt;
mod roman;
mod short;
#[cfg(test)]
mod tests;
mod unclear;
mod units;

use std::collections::HashSet;
use std::ops::Range;

pub use marks::{
    CLAUSE, FINAL, OPENING, composed, ends_sentence, is_end_mark, lower_first, without_closing,
};

use facts::Full;
use forms::{Found, Reading, Row, Rule, Table};
pub use unclear::Why;
use unclear::{NO_FORM, No};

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

/// The words that a person says for each written word of `text`, which is one sentence. `given` has the places of the words whose sound the
/// caller has: they are not in the answer.
///
/// # Errors
///
/// Each part of the text that has no form in the table, or that has more than one meaning, and each mark that can end the
/// sentence before the end of the text.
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
            let answer = decide(table, &line, start, &words, at, is_given);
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
                    let point = if answer.has_point { "." } else { "" };
                    unclear.push(Unclear { written: place, text: format!("{part}{point}"), why });
                }
            }
        }
        start += words[at..at + count].iter().map(|word| word.len() + 1).sum::<usize>();
        at += count;
    }
    for place in places.iter().rev().skip(1) {
        let word = without_closing(&text[place.clone()]);
        let end = place.start + word.len();
        // The mark of a given word is a part of that word.
        let is_given = given.iter().any(|one| one.start < end && end <= one.end);
        let has_error = unclear
            .iter()
            .any(|one| one.written.start < place.end && place.start < one.written.end);
        if ends_sentence(word) && !is_given && !has_error {
            let text = word.trim_start_matches(|c| OPENING.contains(c)).to_string();
            unclear.push(Unclear { written: place.clone(), text, why: Why::InnerEnd });
        }
    }
    unclear.sort_by_key(|one| one.written.start);
    if unclear.is_empty() { Ok(spoken) } else { Err(unclear) }
}

/// Each short form of `language`, and true when it is an error only with its point.
#[cfg(feature = "test-support")]
pub fn short_forms(language: Language) -> impl Iterator<Item = (&'static str, bool)> {
    let facts = facts::Facts::of(language);
    let of = |list: &'static [short::Short], is_pointed| {
        list.iter().flat_map(move |(ways, _)| ways.split(',').map(move |way| (way, is_pointed)))
    };
    of(facts.short, false).chain(of(facts.pointed, true))
}

/// What the table says for the text at a written word.
struct Answer {
    /// The number of its written words.
    count: usize,
    /// Its form ends with a point.
    has_point: bool,
    words: Result<String, Why>,
}

/// A row of the table whose form is the text at a written word.
struct Match<'a> {
    /// The form, and the marks that touch it.
    lead: &'a str,
    text: &'a str,
    trail: &'a str,
    /// The number of its written words.
    count: usize,
    said: Said,
}

/// What a row says for its form.
enum Said {
    /// All the readings of its rule.
    Readings(Vec<Reading>),
    /// The row has only a message, for a text that no rule reads.
    Message(Why),
    /// It is a short form, which no rule reads.
    Short(Why),
}

impl Match<'_> {
    /// The bytes to the end of its form, with no marks after it.
    fn length(&self) -> usize {
        self.lead.len() + self.text.len()
    }
}

/// Each row whose form starts at the word `first`.
fn matches<'a>(
    table: &'static Table,
    line: &'a str,
    words: &'a [&'a str],
    first: usize,
) -> Vec<Match<'a>> {
    let of_row = |row: &'static Row| {
        let parts = row.pattern.captures(line)?;
        let part = |name| parts.name(name).map_or("", |part| part.as_str());
        let (lead, text, trail) = (part("lead"), part("form"), part("trail"));
        let count = line[..lead.len() + text.len() + trail.len()].split(' ').count();
        let said = match row.rule {
            _ if text.is_empty() => return None,
            Rule::Read(form) => {
                let mut readings = match (form.words)(&Found { facts: row.facts, parts, text }) {
                    Ok(readings) => readings,
                    Err(No::Refused(message)) => vec![Err(message)],
                    Err(No::OtherForm) => return None,
                };
                readings.extend(unclear::of_marks(lead, text, trail).map(Err));
                Said::Readings(readings)
            }
            Rule::Short => {
                let Full { words: full, word } = row.facts.full(text)?;
                Said::Short(Why::Short { full, word, has_rest: first + count < words.len() })
            }
            Rule::Refuse(form) => Said::Message(match (form.write)(text, row.facts) {
                Some(words) => Why::Unread {
                    reason: form.refusal.reason.to_string(),
                    fix: format!("write {words:?}"),
                },
                None => form.refusal.why(row.facts.language),
            }),
        };
        Some(Match { lead, text, trail, count, said })
    };
    table.rows.iter().filter_map(of_row).collect()
}

/// The one function that decides. It takes the longest form at the word `first`, which starts at the byte `start` of `line`, with the
/// readings of all the rules that match it. One reading gives the words. With more, the author picks. A short form, and then a
/// reading that is not written, is an error before the readings.
fn decide(
    table: &'static Table,
    line: &str,
    start: usize,
    words: &[&str],
    first: usize,
    is_given: impl Fn(usize) -> bool,
) -> Answer {
    let language = table.facts.language;
    let mut matches = matches(table, &line[start..], words, first);
    matches.retain(|one| !(first..first + one.count).any(&is_given));
    let longest = matches.iter().map(Match::length).max().unwrap_or(0);
    matches.retain(|one| one.length() == longest);
    let Some(&Match { text, trail, count, .. }) = matches.first() else {
        let word = words[first];
        let only_marks = word.chars().all(|c| is_end_mark(c) || OPENING.contains(c) || c == '—');
        let words = if only_marks { Ok(word.to_string()) } else { Err(NO_FORM.why(language)) };
        return Answer { count: 1, has_point: false, words };
    };
    let short = matches.iter().find_map(|one| match &one.said {
        Said::Short(why) => Some(why.clone()),
        _ => None,
    });
    if let Some(why) = short {
        return Answer { count, has_point: text.ends_with('.'), words: Err(why) };
    }
    let mut readings: Vec<(&str, String)> = vec![];
    // A reading with no words, and the message of a row that reads nothing.
    let (mut unwritten, mut message) = (None, None);
    for one in &matches {
        match &one.said {
            Said::Message(why) => message = message.or(Some(why)),
            Said::Short(_) => {}
            Said::Readings(all) => {
                let form = start + one.lead.len()..start + one.length();
                let that_ask = roman::that_ask(line, form, table.facts);
                for reading in all {
                    match reading {
                        Ok(words) => {
                            let all = roman::readings(words, &that_ask, table.facts);
                            readings.extend(all.into_iter().map(|words| (one.lead, words)));
                        }
                        Err(refusal) => unwritten = unwritten.or(Some(refusal)),
                    }
                }
            }
        }
    }
    let mut seen = HashSet::new();
    readings.retain(|one| seen.insert(one.clone()));
    let words = match (unwritten, &readings[..]) {
        (Some(refusal), _) => Err(refusal.why(language)),
        (None, [(lead, words)]) => Ok(format!("{lead}{words}{trail}")),
        (None, []) => Err(message.cloned().unwrap_or_else(|| NO_FORM.why(language))),
        (None, all) => Err(Why::Readings(all.iter().map(|(_, words)| words.clone()).collect())),
    };
    Answer { count, has_point: text.ends_with('.'), words }
}
