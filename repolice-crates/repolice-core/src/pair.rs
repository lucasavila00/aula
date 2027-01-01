//! A pair is one rule and one package. It has a file with its suspicions, and a file with its outcomes.
use std::fmt::{self, Display};

use serde::{Deserialize, Serialize};

use crate::text::{ReadFile, check_filled, line_of, squeeze};

/// A package: the path of a workspace member, from the root of the repository.
#[derive(Clone, Deserialize, Eq, Ord, PartialEq, PartialOrd)]
pub struct Package(pub String);

impl Display for Package {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// A rule and a package. Its text is `<path of the package>/<name of the rule>`.
pub struct Pair {
    /// The package.
    pub package: Package,
    /// The name of the file of the rule, with no `.md`.
    pub rule: String,
}

impl Display for Pair {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}/{}", self.package, self.rule)
    }
}

/// The file that the first agent writes for a pair.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Suspicions {
    /// The hash of the file of the rule in git, at the check.
    pub rule: String,
    /// The hash of the folder of the package in git, at the check.
    pub package: String,
    /// The places that can break the rule. Their numbers start at 1, and change only at a new check.
    pub places: Vec<Suspicion>,
}

/// A place that can break the rule.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Suspicion {
    /// The path of the file, from the folder of the package.
    pub file: String,
    /// The line where `code` starts.
    pub line: usize,
    /// The text of the file that can break the rule.
    pub code: String,
    /// The sentence of the rule.
    pub rule: String,
    /// What another agent can check to see that the code breaks the rule. The sentence of the rule says what it must give.
    pub fact: String,
}

/// The file that the second agent writes for a pair.
#[derive(Default, Deserialize, Serialize)]
pub struct Outcomes(Vec<Outcome>);

/// The end of the suspicion that has the same file, code and sentence of the rule.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Outcome {
    file: String,
    code: String,
    rule: String,
    status: Status,
}

/// How a suspicion ended.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase", deny_unknown_fields)]
pub enum Status {
    /// The suspicion is wrong: the code does not break the rule.
    Wrong {
        /// What the code does.
        why: String,
    },
    /// The code is corrected, and its line is still there.
    Corrected {
        /// What the code does now.
        now: String,
    },
    /// The code breaks the rule, and an issue reports it. The correction can come later.
    Reported {
        /// The number of the issue.
        issue: u32,
    },
}

impl Suspicions {
    /// If an agent must check the pair. `rule` and `package` are the hashes that git has now.
    pub fn is_old(&self, rule: &str, package: &str) -> bool {
        self.rule != rule || self.package != package
    }

    /// The numbers of the suspicions that are still there and have no outcome. `rule` is the text of the rule.
    pub fn open(&self, outcomes: &Outcomes, rule: &str, file_text: ReadFile<'_>) -> Vec<usize> {
        let is_open = |place: &Suspicion| {
            line_now(&place.file, &place.code, &place.rule, rule, file_text).is_some()
                && !outcomes.0.iter().any(|outcome| outcome.is_of(place))
        };
        (1..)
            .zip(&self.places)
            .filter(|(_, place)| is_open(place))
            .map(|(number, _)| number)
            .collect()
    }
}

impl Suspicion {
    /// If two suspicions have the same file, code and sentence of the rule.
    pub(crate) fn is_same(&self, other: &Self) -> bool {
        is_same([&self.file, &self.code, &self.rule], [&other.file, &other.code, &other.rule])
    }
}

impl Outcomes {
    /// Saves how the suspicion `number` of `suspicions` ended, and drops each outcome whose code or sentence is gone.
    /// `rule` is the text of the rule.
    pub fn end(
        &mut self,
        suspicions: &Suspicions,
        number: usize,
        status: Status,
        rule: &str,
        file_text: ReadFile<'_>,
    ) -> Result<(), String> {
        let place = number.checked_sub(1).and_then(|index| suspicions.places.get(index));
        let place = place.ok_or(format!(
            "There is no place {number}. The number of places of this pair is {}.",
            suspicions.places.len()
        ))?;
        match &status {
            Status::Wrong { why } => check_filled("why", why)?,
            Status::Corrected { now } => check_filled("now", now)?,
            Status::Reported { .. } => {}
        }
        if line_now(&place.file, &place.code, &place.rule, rule, file_text).is_none() {
            return Err(format!(
                "Place {number} needs no outcome: its code or its sentence of the rule is not in the last commit."
            ));
        }
        match self.0.iter().find(|outcome| outcome.is_of(place)).map(|outcome| &outcome.status) {
            Some(Status::Wrong { why }) => {
                return Err(format!("Place {number} has the outcome \"wrong\" already: {why}"));
            }
            Some(Status::Corrected { now }) => {
                return Err(format!("Place {number} is corrected already: {now}"));
            }
            Some(Status::Reported { issue }) if matches!(status, Status::Reported { .. }) => {
                return Err(format!("Place {number} is reported already, in issue {issue}."));
            }
            Some(Status::Reported { .. }) | None => {}
        }
        self.0.retain(|outcome| {
            !outcome.is_of(place)
                && line_now(&outcome.file, &outcome.code, &outcome.rule, rule, file_text).is_some()
        });
        let Suspicion { file, code, rule, .. } = place;
        self.0.push(Outcome { file: file.clone(), code: code.clone(), rule: rule.clone(), status });
        Ok(())
    }
}

impl Outcome {
    fn is_of(&self, place: &Suspicion) -> bool {
        is_same([&self.file, &self.code, &self.rule], [&place.file, &place.code, &place.rule])
    }
}

/// The line of `code` in `file` now. It has none when the code, or its sentence of the rule, is gone.
fn line_now(
    file: &str,
    code: &str,
    sentence: &str,
    rule: &str,
    file_text: ReadFile<'_>,
) -> Option<usize> {
    line_of("rule", sentence, rule).ok()?;
    line_of("code", code, &file_text(file).ok()?).ok()
}

/// If two places have the same file, code and sentence of the rule. White space does not count.
fn is_same(a: [&str; 3], b: [&str; 3]) -> bool {
    a.map(squeeze) == b.map(squeeze)
}
