//! The contract of the calls: the text of all that the two servers must agree on, and its hash.

use std::collections::BTreeSet;
use std::fmt::Write as _;

use sha2::{Digest as _, Sha256};
use ts_rs::{Config, TS, TypeVisitor};

use crate::calls::{READ_FILE, ReadFile, add_calls};
use crate::{ASK_SPEECH, AskSpeech, EMAIL, PERSON, SpeechRefusal};

/// A hash of the calls, of their types and of the names of the headers: 16 hexadecimal characters. Two servers with the
/// same one can call each other. A comment does not change it.
pub fn contract() -> String {
    let mut hash = format!("{:x}", Sha256::digest(text()));
    hash.truncate(16);
    hash
}

/// A line for each call and each header, then the TypeScript declaration of each type that a call has, in order.
fn text() -> String {
    let mut contract = Contract::default();
    add_calls(&mut contract);
    contract.call::<ReadFile>(READ_FILE, "bytes");
    contract.add::<SpeechRefusal>();
    contract.call::<AskSpeech>(ASK_SPEECH, "bytes | SpeechRefusal");
    let Contract { mut calls, types, .. } = contract;
    let _ = writeln!(calls, "{PERSON}\n{EMAIL}");
    types.into_iter().fold(calls, |text, declaration| text + &declaration + "\n")
}

#[derive(Default)]
pub struct Contract {
    config: Config,
    calls: String,
    types: BTreeSet<String>,
}

impl Contract {
    /// Adds the call `C` at `path`, whose answer has JSON of the type `Answer`.
    pub fn json_call<C: TS + 'static, Answer: TS + 'static>(&mut self, path: &str) {
        self.add::<Answer>();
        let answer = Answer::name(&self.config);
        self.call::<C>(path, &answer);
    }

    fn call<C: TS + 'static>(&mut self, path: &str, answer: &str) {
        self.add::<C>();
        let _ = writeln!(self.calls, "{path} {} {answer}", C::name(&self.config));
    }

    /// Adds `T`, and the types in a `Vec`, an `Option` or a `Result`.
    fn add<T: TS + 'static>(&mut self) {
        self.visit::<T>();
        T::visit_generics(self);
    }
}

impl TypeVisitor for Contract {
    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        // A type of Rust itself has no declaration.
        if T::output_path().is_none() {
            return;
        }
        // ts-rs writes the comment of a field on lines of its own.
        let declaration = T::decl(&self.config);
        let declaration =
            declaration.lines().filter(|line| !line.starts_with("/**") && !line.starts_with(" *"));
        if self.types.insert(declaration.collect()) {
            T::visit_dependencies(self);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_contract_has_each_call_and_each_type_that_a_call_reaches() {
        let text = text();
        for line in [
            "/log Log Array<Commit>",
            "/build-head BuildHead { Ok : boolean } | { Err : NoBuild }",
            "/file ReadFile bytes",
            "/ask-speech AskSpeech bytes | SpeechRefusal",
            "aula-email",
            "type CommitId = string;",
            "type Platform = \"web\" | \"mcp\";",
        ] {
            assert!(text.lines().any(|one| one == line), "{line}: {text}");
        }
        // The type of a field of an answer.
        assert!(text.contains("type Signature = { name: string,"), "{text}");
        assert!(!text.contains("/**"), "{text}");
        assert_eq!(contract().len(), 16);
    }
}
