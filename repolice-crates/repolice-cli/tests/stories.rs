//! Stories with the real program, each in a new git repository.
use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};

use tempfile::TempDir;

const RULE: &str = "# No panic\n\nA function **never** panics.\n";
const CODE: &str = "//! A list.\n\npub fn first(list: &[u8]) -> u8 {\n    list[0]\n}\npub fn last(list: &[u8]) -> u8 {\n    \
                    *list.last().unwrap()\n}\n";
const PAIR: &str = "crates/list/no-panic";
const STATE: &str = "repolice/state/crates/list/no-panic.json";

/// A repository with the crates `list` and `text`, and one rule.
struct Repo(TempDir);

impl Repo {
    fn new() -> Self {
        let repo = Self(tempfile::tempdir().unwrap());
        repo.git(&["init", "--quiet"]);
        repo.write("Cargo.toml", "[workspace]\nresolver = \"3\"\nmembers = [\"crates/*\"]\n");
        for (name, code) in [("list", CODE), ("text", "//! A text.\n")] {
            let manifest = format!(
                "[package]\nname = \"the-{name}\"\nversion = \"0.1.0\"\nedition = \"2024\"\n"
            );
            repo.write(&format!("crates/{name}/Cargo.toml"), &manifest);
            repo.write(&format!("crates/{name}/src/lib.rs"), code);
        }
        repo.write("repolice/rules/no-panic.md", RULE);
        repo.write(
            "repolice.json",
            r#"{ "workspaces": ["Cargo.toml"], "exclude": ["crates/text"] }"#,
        );
        repo.commit();
        repo
    }

    fn path(&self) -> &Path {
        self.0.path()
    }

    fn write(&self, path: &str, text: &str) {
        let path = self.path().join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn git(&self, args: &[&str]) {
        let user = [
            "-c",
            "user.name=test",
            "-c",
            "user.email=test@example.com",
            "-c",
            "commit.gpgsign=false",
        ];
        assert!(
            Command::new("git")
                .args(user)
                .args(args)
                .current_dir(self.path())
                .status()
                .unwrap()
                .success()
        );
    }

    fn commit(&self) {
        self.git(&["add", "--all"]);
        self.git(&["commit", "--quiet", "--message", "change"]);
    }

    fn run(&self, args: &[&str], stdin: &str) -> Output {
        let mut child = Command::new(env!("CARGO_BIN_EXE_repolice"))
            .args(args)
            .current_dir(self.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        // A command that refuses its pair ends before it reads the answer.
        let _ = child.stdin.take().unwrap().write_all(stdin.as_bytes());
        child.wait_with_output().unwrap()
    }

    /// What a command prints when it succeeds.
    fn ok(&self, args: &[&str], stdin: &str) -> String {
        let output = self.run(args, stdin);
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        String::from_utf8(output.stdout).unwrap()
    }

    /// The error of a command that must fail.
    fn refused(&self, args: &[&str], stdin: &str) -> String {
        let output = self.run(args, stdin);
        assert_eq!(output.status.code(), Some(1));
        assert_eq!(output.stdout, b"");
        String::from_utf8(output.stderr).unwrap()
    }

    fn todo(&self) -> String {
        self.ok(&["todo"], "")
    }
}

/// An answer that shows that the agent read the rule and the package, with `rest`.
fn answer(rest: &str) -> String {
    format!(
        r#"{{
          "rule": {{ "summary": "No panics.", "quote": "A function **never** panics." }},
          "package": {{ "summary": "A list.", "file": "src/lib.rs", "quote": "//! A list." }},
          {rest}
        }}"#
    )
}

fn accusation() -> String {
    let place = |code: &str| {
        format!(
            r#"{{ "file": "src/lib.rs", "code": "{code}", "rule": "A function **never**\npanics.", "reason": "An empty\nlist panics." }}"#
        )
    };
    answer(&format!(r#""places": [{}, {}]"#, place("list[0]"), place("*list.last() .unwrap()")))
}

fn defense(first: bool, second: bool) -> String {
    answer(&format!(
        r#""verdicts": [
          {{ "place": 2, "true": {second}, "reason": "The second\nreason." }},
          {{ "place": 1, "true": {first}, "reason": "The first reason." }}
        ]"#
    ))
}

#[test]
fn a_new_rule_is_accused_defended_and_corrected_by_a_person() {
    let repo = Repo::new();
    assert_eq!(repo.todo(), format!("accuse  {PAIR}  repolice/rules/no-panic.md  crates/list\n"));
    assert_eq!(repo.ok(&["accuse", PAIR], &accusation()), "accused\n");
    assert_eq!(repo.ok(&["broken"], ""), "");
    assert_eq!(repo.todo(), format!("defend  {PAIR}  repolice/rules/no-panic.md  crates/list\n"));
    assert_eq!(repo.ok(&["defend", PAIR], &defense(false, true)), "broken\n");
    assert_eq!(repo.todo(), format!("fix  {PAIR}  repolice/rules/no-panic.md  crates/list\n"));
    assert_eq!(repo.ok(&["broken"], ""), format!("{PAIR} 2 src/lib.rs:7 The second reason.\n"));

    // The correction changes the package, before the person says that the place is wrong.
    repo.write("crates/list/src/lib.rs", "//! A list.\n");
    assert_eq!(repo.ok(&["wrong", PAIR, "2"], ""), "ok\n");
    assert_eq!(repo.ok(&["broken"], ""), "");
    repo.git(&["checkout", "--", "crates"]);
    assert_eq!(repo.todo(), "");

    let hash = |path: &str| {
        let args = ["rev-parse", &format!("HEAD:{path}")];
        let output = Command::new("git").args(args).current_dir(repo.path()).output().unwrap();
        String::from_utf8(output.stdout).unwrap().trim_end().to_owned()
    };
    let state = format!(
        r#"{{
  "rule": "{}",
  "package": "{}",
  "state": "ok",
  "places": [
    {{
      "file": "src/lib.rs",
      "line": 4,
      "code": "list[0]",
      "rule": "A function **never**\npanics.",
      "reason": "The first reason.",
      "true": false
    }},
    {{
      "file": "src/lib.rs",
      "line": 7,
      "code": "*list.last() .unwrap()",
      "rule": "A function **never**\npanics.",
      "reason": "The second\nreason.",
      "true": false
    }}
  ]
}}
"#,
        hash("repolice/rules/no-panic.md"),
        hash("crates/list"),
    );
    assert_eq!(fs::read_to_string(repo.path().join(STATE)).unwrap(), state);
}

#[test]
fn a_change_of_the_rule_or_of_the_package_needs_a_new_check() {
    let repo = Repo::new();
    let accuse = format!("accuse  {PAIR}  repolice/rules/no-panic.md  crates/list\n");
    let no_places = answer(r#""places": []"#);
    assert_eq!(repo.ok(&["accuse", PAIR], &no_places), "ok\n");
    repo.commit();
    assert_eq!(repo.todo(), "");

    repo.write("repolice/rules/no-panic.md", &format!("{RULE}\nA test can panic.\n"));
    assert!(
        repo.refused(&["todo"], "").contains("Commit them first:\n M repolice/rules/no-panic.md")
    );
    repo.commit();
    assert_eq!(repo.todo(), accuse);
    assert_eq!(repo.ok(&["accuse", PAIR], &no_places), "ok\n");

    repo.write("crates/list/src/new.rs", "");
    assert!(
        repo.refused(&["accuse", PAIR], &no_places)
            .contains("Commit them first:\n?? crates/list/src/new.rs")
    );
    repo.commit();
    assert_eq!(repo.todo(), accuse);
}

#[test]
fn a_known_place_stays_until_its_code_or_its_sentence_is_gone() {
    let repo = Repo::new();
    let no_places = answer(r#""places": []"#);
    let line = |step: &str| format!("{step}  {PAIR}  repolice/rules/no-panic.md  crates/list\n");
    repo.ok(&["accuse", PAIR], &accusation());
    repo.ok(&["defend", PAIR], &defense(true, true));
    repo.commit();
    assert_eq!(repo.todo(), line("fix"));

    // The correction of the first place moves the second one, and the accuser finds none.
    let corrected = CODE.replace("    list[0]", "    // No panic.\n    0");
    repo.write("crates/list/src/lib.rs", &corrected);
    repo.commit();
    assert_eq!(repo.todo(), line("accuse"));
    assert_eq!(repo.ok(&["accuse", PAIR], &no_places), "accused\n");
    assert_eq!(repo.todo(), line("defend"));
    let confirmed = answer(r#""verdicts": [{ "place": 1, "true": true, "reason": "It panics." }]"#);
    assert_eq!(repo.ok(&["defend", PAIR], &confirmed), "broken\n");
    assert_eq!(repo.ok(&["broken"], ""), format!("{PAIR} 1 src/lib.rs:8 It panics.\n"));

    // The accuser gives the place again: it is there one time, so one verdict is enough.
    repo.write("crates/list/src/lib.rs", &format!("{corrected}// 1\n"));
    repo.commit();
    let again = answer(
        r#""places": [{ "file": "src/lib.rs", "code": "*list.last().unwrap()", "rule": "A function **never** panics.", "reason": "It panics." }]"#,
    );
    repo.ok(&["accuse", PAIR], &again);
    assert_eq!(repo.ok(&["defend", PAIR], &confirmed), "broken\n");

    // The code is there, but the rule does not have the sentence now.
    repo.write("repolice/rules/no-panic.md", "# No panic\n\nA library returns an error.\n");
    repo.commit();
    let new_rule = no_places.replace("A function **never** panics.", "A library returns an error.");
    assert_eq!(repo.ok(&["accuse", PAIR], &new_rule), "ok\n");
}

#[test]
fn a_place_with_no_verdict_stays_when_the_next_accuser_does_not_give_it() {
    let repo = Repo::new();
    repo.ok(&["accuse", PAIR], &accusation());
    repo.write("crates/list/src/lib.rs", &CODE.replace("    list[0]", "    0"));
    repo.commit();
    assert_eq!(repo.ok(&["accuse", PAIR], &answer(r#""places": []"#)), "accused\n");
    let confirmed = answer(r#""verdicts": [{ "place": 1, "true": true, "reason": "It panics." }]"#);
    assert_eq!(repo.ok(&["defend", PAIR], &confirmed), "broken\n");
    assert_eq!(repo.ok(&["broken"], ""), format!("{PAIR} 1 src/lib.rs:7 It panics.\n"));
}

#[test]
fn a_false_place_does_not_come_back() {
    let repo = Repo::new();
    repo.ok(&["accuse", PAIR], &accusation());
    repo.ok(&["defend", PAIR], &defense(false, true));
    repo.ok(&["wrong", PAIR, "2"], "");
    repo.write("crates/list/src/lib.rs", &format!("{CODE}// 1\n"));
    repo.commit();
    assert_eq!(repo.ok(&["accuse", PAIR], &answer(r#""places": []"#)), "ok\n");
}

#[test]
fn the_state_of_a_removed_rule_or_an_excluded_package_goes_away() {
    let repo = Repo::new();
    repo.ok(&["accuse", PAIR], &accusation());
    repo.write("repolice.json", r#"{ "workspaces": ["Cargo.toml"], "exclude": ["crates/list"] }"#);
    let output = repo.run(&["todo"], "");
    assert_eq!(
        String::from_utf8(output.stderr).unwrap(),
        format!("Deleted {STATE}: its rule or its package does not exist now.\n")
    );
    assert_eq!(
        String::from_utf8(output.stdout).unwrap(),
        "accuse  crates/text/no-panic  repolice/rules/no-panic.md  crates/text\n"
    );
    assert!(!repo.path().join(STATE).exists());
}

#[test]
fn the_packages_are_the_members_of_the_two_workspaces() {
    let repo = Repo::new();
    repo.write("package.json", r#"{ "private": true }"#);
    repo.write("pnpm-workspace.yaml", "packages:\n  - packages/*\n");
    repo.write("packages/list/package.json", r#"{ "name": "the-list" }"#);
    repo.write(
        "repolice.json",
        r#"{ "workspaces": ["Cargo.toml", "package.json"], "exclude": ["crates/list"] }"#,
    );
    repo.commit();
    let todo = "accuse  crates/text/no-panic  repolice/rules/no-panic.md  crates/text\n\
                accuse  packages/list/no-panic  repolice/rules/no-panic.md  packages/list\n";
    assert_eq!(repo.todo(), todo);

    let config = |text: &str| {
        repo.write("repolice.json", text);
        repo.refused(&["todo"], "")
    };
    assert_eq!(
        config(r#"{ "workspaces": ["Cargo.toml"], "exclude": ["the-list"] }"#),
        "repolice.json excludes `the-list`, but no workspace member has this path. Correct it or delete it.\n"
    );
    assert!(
        config(r#"{ "workspaces": ["go.mod"], "exclude": [] }"#)
            .contains("unknown variant `go.mod`")
    );
    assert!(
        config(r#"{ "workspaces": [], "exclude": [], "folders": [] }"#)
            .contains("unknown field `folders`")
    );
}

#[test]
fn a_wrong_answer_is_refused_and_saves_nothing() {
    let repo = Repo::new();
    let accuse = |answer: &str| repo.refused(&["accuse", PAIR], answer);
    let place = |file: &str, code: &str, rule: &str| {
        accuse(&answer(&format!(
            r#""places": [{{ "file": "{file}", "code": "{code}", "rule": "{rule}", "reason": "It panics." }}]"#
        )))
    };
    assert!(accuse(&answer(r#""places": [], "sure": true"#)).contains("unknown field `sure`"));
    let missing = accuse(r#"{ "places": [] }"#);
    assert!(
        missing.contains("missing field `rule`") && missing.contains(repolice_core::ACCUSATION),
        "{missing}"
    );
    assert_eq!(
        accuse(&answer(r#""places": []"#).replace("**never**", "never")),
        "rule.quote is not in its file. Copy the text exactly. You sent: A function never panics.\n"
    );
    assert_eq!(
        accuse(&answer(r#""places": []"#).replace("//! A list.", "//! A map.")),
        "package.quote is not in its file. Copy the text exactly. You sent: //! A map.\n"
    );
    assert_eq!(
        place("src/lib.rs", "list[1]", "A function"),
        "places[0].code is not in its file. Copy the text exactly. You sent: list[1]\n"
    );
    assert_eq!(
        place("src/lib.rs", "list[0]", "No lists"),
        "places[0].rule is not in its file. Copy the text exactly. You sent: No lists\n"
    );
    assert_eq!(place("src/lib.rs", " ", "A function"), "places[0].code is empty.\n");
    for file in ["../text/src/lib.rs", "crates/list/src/lib.rs", "src"] {
        assert_eq!(
            place(file, "//!", "A function"),
            format!(
                "`{file}` is not a file of the package. Give its path from the folder crates/list.\n"
            )
        );
    }
    assert!(
        repo.refused(&["accuse", "the-list/no-panic"], "")
            .starts_with("`the-list/no-panic` is not a pair.")
    );
    assert!(repo.refused(&["defend", PAIR], "").contains("is not accused"));
    assert!(!repo.path().join(STATE).exists());

    repo.ok(&["accuse", PAIR], &accusation());
    let accused = fs::read_to_string(repo.path().join(STATE)).unwrap();
    assert!(accuse(&accusation()).contains("is not to check"));
    let defend = |answer: &str| repo.refused(&["defend", PAIR], answer);
    let two = defense(true, true);
    assert_eq!(
        defend(&two.replace(r#""place": 2"#, r#""place": 1"#)),
        "Place 1 has two verdicts. Send one.\n"
    );
    assert_eq!(
        defend(&two.replace(r#""place": 2"#, r#""place": 3"#)),
        "There is no place 3. The places are 1 to 2.\n"
    );
    let one = answer(r#""verdicts": [{ "place": 1, "true": false, "reason": "It is a test." }]"#);
    assert_eq!(defend(&one), "Place 2 has no verdict. Send one for each place, 1 to 2.\n");
    assert!(repo.refused(&["wrong", PAIR, "1"], "").starts_with("Place 1 is not a broken place"));
    assert_eq!(fs::read_to_string(repo.path().join(STATE)).unwrap(), accused);
}

#[test]
fn each_prompt_shows_the_form_that_the_program_reads() {
    assert!(include_str!("../prompts/accuser.md").contains(repolice_core::ACCUSATION));
    assert!(include_str!("../prompts/defender.md").contains(repolice_core::DEFENSE));
}
