//! A pair is one rule and one package. It has one file with its state.
use std::fmt::{self, Display};

use serde::{Deserialize, Serialize};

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

/// The state in the file of a pair. A pair that is to check has no file, or a file with an old hash.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// The accuser says that the package breaks the rule.
    Accused,
    /// The defender agrees.
    Broken,
    /// No accusation is true.
    Ok,
}

impl Display for State {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Accused => "accused",
            Self::Broken => "broken",
            Self::Ok => "ok",
        })
    }
}

/// The file of a pair.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Record {
    /// The hash of the file of the rule in git, at the check.
    rule: String,
    /// The hash of the folder of the package in git, at the check.
    package: String,
    /// What the last answer says.
    pub state: State,
    /// The places of the accuser, and then the known places that it did not give. Their numbers start at 1, and change only
    /// at a new check.
    pub places: Vec<Place>,
}

/// A place that breaks the rule, as the accuser says.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Place {
    /// The path of the file, from the folder of the package.
    pub file: String,
    /// The line where `code` starts.
    pub line: usize,
    /// The text of the file that breaks the rule.
    pub code: String,
    /// The sentence of the rule.
    pub rule: String,
    /// The reason of the accuser. The reason of the defender replaces it.
    pub reason: String,
    /// If the place breaks the rule. It is absent until the defender answers.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub r#true: Option<bool>,
}

impl Record {
    /// The file of a pair after the accuser. `rule` and `package` are the hashes that git has now.
    pub fn new(rule: String, package: String, places: Vec<Place>) -> Self {
        let state = if places.is_empty() { State::Ok } else { State::Accused };
        Self { rule, package, state, places }
    }

    /// Reads the text of the file of a pair.
    pub fn parse(text: &str) -> Result<Self, String> {
        serde_json::from_str(text).map_err(|error| error.to_string())
    }

    /// The text of the file of the pair.
    pub fn text(&self) -> String {
        serde_json::to_string_pretty(self).expect("texts and numbers are always JSON") + "\n"
    }

    /// Marks the place `number` as false, after a person said it.
    pub fn wrong(&mut self, number: usize) -> Result<(), String> {
        let place = number.checked_sub(1).and_then(|index| self.places.get_mut(index));
        let Some(place) = place.filter(|place| place.r#true == Some(true)) else {
            return Err(format!(
                "Place {number} is not a broken place of this pair. `repolice broken` lists the broken places."
            ));
        };
        place.r#true = Some(false);
        self.settle();
        Ok(())
    }

    /// Sets the state from the verdicts: one true place is enough for "broken".
    pub(crate) fn settle(&mut self) {
        let broken = self.places.iter().any(|place| place.r#true == Some(true));
        self.state = if broken { State::Broken } else { State::Ok };
    }
}

/// What comes next for a pair.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Next {
    /// It is to check: an accuser.
    Accuse,
    /// It is accused: a defender.
    Defend,
    /// It is broken: a correction of the package.
    Fix,
    /// Nothing, until a hash changes.
    Nothing,
}

/// What comes next for the pair with the file `record`. `rule` and `package` are the hashes that git has now.
pub fn next(record: Option<&Record>, rule: &str, package: &str) -> Next {
    match record {
        Some(record) if record.rule == rule && record.package == package => match record.state {
            State::Accused => Next::Defend,
            State::Broken => Next::Fix,
            State::Ok => Next::Nothing,
        },
        _ => Next::Accuse,
    }
}
