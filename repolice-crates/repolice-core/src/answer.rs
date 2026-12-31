//! The answer of the agent that suspects. It is good only when each of its quotes is in its text.
use serde::Deserialize;

use crate::pair::{Suspicion, line_now};
use crate::text::{ReadFile, check_filled, line_of};

/// The JSON that the agent sends.
pub const ANSWER: &str = r#"{
  "rule": { "summary": "…", "quote": "…" },
  "package": { "summary": "…", "file": "…", "quote": "…" },
  "places": [{ "file": "…", "code": "…", "rule": "…", "reason": "…" }]
}"#;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    rule: AboutRule,
    package: AboutPackage,
    places: Vec<Suspected>,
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
struct Suspected {
    file: String,
    code: String,
    rule: String,
    reason: String,
}

/// Checks the answer `text` of the agent. `rule` is the text of the rule, and `old` has the suspicions of the last check.
/// It gives the suspicions of the pair: each old one that is still there, and then the new ones.
pub fn suspect(
    text: &str,
    rule: &str,
    file_text: ReadFile<'_>,
    old: Vec<Suspicion>,
) -> Result<Vec<Suspicion>, String> {
    let answer: Answer = serde_json::from_str(text)
        .map_err(|error| format!("The answer is wrong: {error}. Send this JSON:\n{ANSWER}"))?;
    check_filled("rule.summary", &answer.rule.summary)?;
    line_of("rule.quote", &answer.rule.quote, rule)?;
    check_filled("package.summary", &answer.package.summary)?;
    line_of("package.quote", &answer.package.quote, &file_text(&answer.package.file)?)?;
    let mut places = Vec::new();
    for place in old {
        if let Some(line) = line_now(&place.file, &place.code, &place.rule, rule, file_text) {
            places.push(Suspicion { line, ..place });
        }
    }
    for (index, Suspected { file, code, rule: sentence, reason }) in
        answer.places.into_iter().enumerate()
    {
        let line = line_of(&format!("places[{index}].code"), &code, &file_text(&file)?)?;
        line_of(&format!("places[{index}].rule"), &sentence, rule)?;
        check_filled(&format!("places[{index}].reason"), &reason)?;
        let place = Suspicion { file, line, code, rule: sentence, reason };
        if !places.iter().any(|known: &Suspicion| known.is_same(&place)) {
            places.push(place);
        }
    }
    Ok(places)
}
