//! The answers of the agents. An answer is good only when each of its quotes is in its text.
use serde::Deserialize;
use serde::de::DeserializeOwned;

use crate::pair::{Place, Record};

/// The text of a file of the package, by its path from the folder of the package.
pub type ReadFile<'a> = &'a dyn Fn(&str) -> Result<String, String>;

/// The JSON that an accuser sends.
pub const ACCUSATION: &str = r#"{
  "rule": { "summary": "…", "quote": "…" },
  "package": { "summary": "…", "file": "…", "quote": "…" },
  "places": [{ "file": "…", "code": "…", "rule": "…", "reason": "…" }]
}"#;

/// The JSON that a defender sends.
pub const DEFENSE: &str = r#"{
  "rule": { "summary": "…", "quote": "…" },
  "package": { "summary": "…", "file": "…", "quote": "…" },
  "verdicts": [{ "place": 1, "true": false, "reason": "…" }]
}"#;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Accusation {
    rule: AboutRule,
    package: AboutPackage,
    places: Vec<Accused>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Defense {
    rule: AboutRule,
    package: AboutPackage,
    verdicts: Vec<Verdict>,
}

/// It shows that the agent read the rule.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AboutRule {
    summary: String,
    quote: String,
}

/// It shows that the agent read the package.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AboutPackage {
    summary: String,
    file: String,
    quote: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Accused {
    file: String,
    code: String,
    rule: String,
    reason: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Verdict {
    place: usize,
    r#true: bool,
    reason: String,
}

/// Checks the answer `text` of an accuser. `rule` is the text of the rule, and `old` has the places of the last check. It
/// gives the places of the pair: those of the answer, and each old one that is still there and that no defender called false.
pub fn accuse(
    text: &str,
    rule: &str,
    file_text: ReadFile<'_>,
    old: Vec<Place>,
) -> Result<Vec<Place>, String> {
    let answer: Accusation = parse(text, ACCUSATION)?;
    check_reading(&answer.rule, &answer.package, rule, file_text)?;
    let mut places = Vec::new();
    for (index, Accused { file, code, rule: sentence, reason }) in
        answer.places.into_iter().enumerate()
    {
        let line = line_of(&format!("places[{index}].code"), &code, &file_text(&file)?)?;
        line_of(&format!("places[{index}].rule"), &sentence, rule)?;
        check_filled(&format!("places[{index}].reason"), &reason)?;
        places.push(Place { file, line, code, rule: sentence, reason, r#true: None });
    }
    for place in old.into_iter().filter(|place| place.r#true != Some(false)) {
        if let Some(line) = line_now(&place, rule, file_text)
            && !places.iter().any(|given| is_same(given, &place))
        {
            places.push(Place { line, r#true: None, ..place });
        }
    }
    Ok(places)
}

/// The line of an old place now. It has none when its code or its sentence of the rule is gone.
fn line_now(place: &Place, rule: &str, file_text: ReadFile<'_>) -> Option<usize> {
    line_of("rule", &place.rule, rule).ok()?;
    line_of("code", &place.code, &file_text(&place.file).ok()?).ok()
}

/// If two places have the same code and the same sentence of the rule.
fn is_same(a: &Place, b: &Place) -> bool {
    a.file == b.file && squeeze(&a.code) == squeeze(&b.code) && squeeze(&a.rule) == squeeze(&b.rule)
}

/// Checks the answer `text` of a defender, and writes its verdicts in the accused pair `record`.
pub fn defend(
    text: &str,
    rule: &str,
    file_text: ReadFile<'_>,
    record: &mut Record,
) -> Result<(), String> {
    let answer: Defense = parse(text, DEFENSE)?;
    check_reading(&answer.rule, &answer.package, rule, file_text)?;
    let count = record.places.len();
    for (index, Verdict { place: number, r#true, reason }) in
        answer.verdicts.into_iter().enumerate()
    {
        let place = number.checked_sub(1).and_then(|index| record.places.get_mut(index));
        let place =
            place.ok_or(format!("There is no place {number}. The places are 1 to {count}."))?;
        if place.r#true.is_some() {
            return Err(format!("Place {number} has two verdicts. Send one."));
        }
        check_filled(&format!("verdicts[{index}].reason"), &reason)?;
        place.r#true = Some(r#true);
        place.reason = reason;
    }
    if let Some(index) = record.places.iter().position(|place| place.r#true.is_none()) {
        return Err(format!(
            "Place {} has no verdict. Send one for each place, 1 to {count}.",
            index + 1
        ));
    }
    record.settle();
    Ok(())
}

fn parse<T: DeserializeOwned>(text: &str, form: &str) -> Result<T, String> {
    serde_json::from_str(text)
        .map_err(|error| format!("The answer is wrong: {error}. Send this JSON:\n{form}"))
}

fn check_reading(
    about_rule: &AboutRule,
    about_package: &AboutPackage,
    rule: &str,
    file_text: ReadFile<'_>,
) -> Result<(), String> {
    check_filled("rule.summary", &about_rule.summary)?;
    line_of("rule.quote", &about_rule.quote, rule)?;
    check_filled("package.summary", &about_package.summary)?;
    line_of("package.quote", &about_package.quote, &file_text(&about_package.file)?)?;
    Ok(())
}

fn check_filled(name: &str, text: &str) -> Result<(), String> {
    if text.trim().is_empty() { Err(format!("{name} is empty.")) } else { Ok(()) }
}

/// The line of `text` where the first `quote` starts. White space does not count.
fn line_of(name: &str, quote: &str, text: &str) -> Result<usize, String> {
    check_filled(name, quote)?;
    let start = squeeze(text)
        .find(&squeeze(quote))
        .ok_or(format!("{name} is not in its file. Copy the text exactly. You sent: {quote}"))?;
    let mut length = 0;
    let before = text.lines().take_while(|line| {
        length += squeeze(line).len();
        length <= start
    });
    Ok(before.count() + 1)
}

/// `text` with no white space.
fn squeeze(text: &str) -> String {
    text.split_whitespace().collect()
}
