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
const SUSPICIONS: &str = "repolice/suspicions/crates/list/no-panic.json";
const OUTCOMES: &str = "repolice/outcomes/crates/list/no-panic.json";
/// The line of the pair in `repolice todo suspect`.
const TO_SUSPECT: &str = "crates/list/no-panic  repolice/rules/no-panic.md  crates/list\n";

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

    fn todo_suspect(&self) -> String {
        self.ok(&["todo", "suspect"], "")
    }

    fn todo_review(&self) -> String {
        self.ok(&["todo", "review"], "")
    }

    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.path().join(path)).unwrap()
    }

    /// Commits a new text of the package `list`.
    fn change_code(&self, code: &str) {
        self.write("crates/list/src/lib.rs", code);
        self.commit();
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

fn suspicions() -> String {
    let place = |code: &str| {
        format!(
            r#"{{ "file": "src/lib.rs", "code": "{code}", "rule": "A function **never**\npanics.", "fact": "An empty\nlist panics." }}"#
        )
    };
    answer(&format!(r#""places": [{}, {}]"#, place("list[0]"), place("*list.last() .unwrap()")))
}

fn no_places() -> String {
    answer(r#""places": []"#)
}

#[test]
fn each_suspicion_is_wrong_or_goes_to_an_issue() {
    let repo = Repo::new();
    assert_eq!(repo.todo_review(), "");
    assert_eq!(repo.todo_suspect(), TO_SUSPECT);
    assert_eq!(repo.ok(&["suspect", PAIR], &suspicions()), "2 suspicions\n");
    assert_eq!(repo.todo_suspect(), "");
    assert_eq!(repo.todo_review(), format!("crates/list  {PAIR} 1,2\n"));

    let hash = |path: &str| {
        let args = ["rev-parse", &format!("HEAD:{path}")];
        let output = Command::new("git").args(args).current_dir(repo.path()).output().unwrap();
        String::from_utf8(output.stdout).unwrap().trim_end().to_owned()
    };
    let suspected = format!(
        r#"{{
  "rule": "{}",
  "package": "{}",
  "places": [
    {{
      "file": "src/lib.rs",
      "line": 4,
      "code": "list[0]",
      "rule": "A function **never**\npanics.",
      "fact": "An empty\nlist panics."
    }},
    {{
      "file": "src/lib.rs",
      "line": 7,
      "code": "*list.last() .unwrap()",
      "rule": "A function **never**\npanics.",
      "fact": "An empty\nlist panics."
    }}
  ]
}}
"#,
        hash("repolice/rules/no-panic.md"),
        hash("crates/list"),
    );
    assert_eq!(repo.read(SUSPICIONS), suspected);
    assert!(!repo.path().join("repolice/outcomes").exists());

    // The agent of the role "review" has changes with no commit.
    repo.write("crates/list/src/lib.rs", "//! A list.\n");
    assert_eq!(repo.ok(&["wrong", PAIR, "2", "It is `private`."], ""), "1 with no outcome\n");
    assert_eq!(repo.todo_review(), format!("crates/list  {PAIR} 1\n"));
    assert_eq!(repo.ok(&["report", PAIR, "1", "12"], ""), "0 with no outcome\n");
    assert_eq!(repo.todo_review(), "");
    assert_eq!(repo.read(SUSPICIONS), suspected);
    let outcomes = r#"[
  {
    "file": "src/lib.rs",
    "code": "*list.last() .unwrap()",
    "rule": "A function **never**\npanics.",
    "status": {
      "wrong": {
        "why": "It is `private`."
      }
    }
  },
  {
    "file": "src/lib.rs",
    "code": "list[0]",
    "rule": "A function **never**\npanics.",
    "status": {
      "reported": {
        "issue": 12
      }
    }
  }
]
"#;
    assert_eq!(repo.read(OUTCOMES), outcomes);

    // The work on the issue shows that the suspicion is wrong.
    assert_eq!(repo.ok(&["wrong", PAIR, "1", "The list has an item."], ""), "0 with no outcome\n");
    assert!(!repo.read(OUTCOMES).contains("reported"));
}

#[test]
fn a_corrected_place_whose_line_is_still_there_leaves_the_list() {
    let repo = Repo::new();
    repo.ok(&["suspect", PAIR], &suspicions());
    repo.ok(&["report", PAIR, "1", "12"], "");
    let corrected = |now| ["corrected", PAIR, "1", now];
    assert_eq!(repo.refused(&corrected(" "), ""), "now is empty.\n");
    assert_eq!(repo.ok(&corrected("The caller checks the list."), ""), "1 with no outcome\n");
    assert_eq!(repo.todo_review(), format!("crates/list  {PAIR} 2\n"));
    assert!(repo.read(OUTCOMES).contains(r#""now": "The caller checks the list.""#));
    assert_eq!(
        repo.refused(&["report", PAIR, "1", "13"], ""),
        "Place 1 is corrected already: The caller checks the list.\n"
    );
}

#[test]
fn a_change_of_the_rule_or_of_the_package_needs_a_new_check() {
    let repo = Repo::new();
    assert_eq!(repo.ok(&["suspect", PAIR], &no_places()), "0 suspicions\n");
    repo.commit();
    assert_eq!(repo.todo_suspect(), "");

    repo.write("repolice/rules/no-panic.md", &format!("{RULE}\nA test can panic.\n"));
    assert!(
        repo.refused(&["todo", "suspect"], "")
            .contains("Commit them first:\n M repolice/rules/no-panic.md")
    );
    repo.commit();
    assert_eq!(repo.todo_suspect(), TO_SUSPECT);
    assert_eq!(repo.ok(&["suspect", PAIR], &no_places()), "0 suspicions\n");

    repo.write("crates/list/src/new.rs", "");
    assert!(
        repo.refused(&["suspect", PAIR], &no_places())
            .contains("Commit them first:\n?? crates/list/src/new.rs")
    );
    repo.commit();
    assert_eq!(repo.todo_suspect(), TO_SUSPECT);
}

#[test]
fn a_changed_package_with_an_open_suspicion_is_in_the_two_lists() {
    let repo = Repo::new();
    repo.ok(&["suspect", PAIR], &suspicions());
    // The correction of the first place moves the second one.
    let corrected = CODE.replace("    list[0]", "    // No panic.\n    0");
    repo.change_code(&corrected);
    assert_eq!(repo.todo_suspect(), TO_SUSPECT);
    assert_eq!(repo.todo_review(), format!("crates/list  {PAIR} 2\n"));
    assert_eq!(
        repo.refused(&["wrong", PAIR, "1", "It is corrected."], ""),
        "Place 1 needs no outcome: its code or its sentence of the rule is not in the last commit.\n"
    );

    // A new check replaces the places: the agent does not give the open one again.
    assert_eq!(repo.ok(&["suspect", PAIR], &no_places()), "0 suspicions\n");
    assert!(repo.read(SUSPICIONS).contains(r#""places": []"#));
    assert_eq!(repo.todo_suspect(), "");
    assert_eq!(repo.todo_review(), "");

    // The code is there, but the rule does not have the sentence now.
    repo.change_code(CODE);
    repo.ok(&["suspect", PAIR], &suspicions());
    repo.write("repolice/rules/no-panic.md", "# No panic\n\nA library returns an error.\n");
    repo.commit();
    assert_eq!(repo.todo_review(), "");
    let new_rule =
        no_places().replace("A function **never** panics.", "A library returns an error.");
    assert_eq!(repo.ok(&["suspect", PAIR], &new_rule), "0 suspicions\n");
}

#[test]
fn a_finished_suspicion_comes_back_only_when_its_line_changes() {
    let repo = Repo::new();
    repo.ok(&["suspect", PAIR], &suspicions());
    repo.ok(&["wrong", PAIR, "1", "The list has an item."], "");
    repo.ok(&["report", PAIR, "2", "12"], "");

    // Another change of the package, and the next agent gives the two places again, with other white space.
    repo.change_code(&format!("{CODE}// 1\n"));
    let again = suspicions().replace("list[0]", "list [0]");
    assert_eq!(repo.ok(&["suspect", PAIR], &again), "2 suspicions\n");
    assert_eq!(repo.todo_review(), "");

    // The line of the wrong place changes. The next outcome of the pair drops the old one.
    repo.change_code(&CODE.replace("list[0]", "list[1]"));
    let changed = suspicions().replace("list[0]", "list[1]");
    assert_eq!(repo.ok(&["suspect", PAIR], &changed), "2 suspicions\n");
    assert_eq!(repo.todo_review(), format!("crates/list  {PAIR} 1\n"));
    assert_eq!(repo.ok(&["wrong", PAIR, "1", "The list has two."], ""), "0 with no outcome\n");
    assert!(!repo.read(OUTCOMES).contains("list[0]"));
}

#[test]
fn each_role_writes_and_deletes_only_its_own_files() {
    let repo = Repo::new();
    repo.ok(&["suspect", PAIR], &suspicions());
    let suspected = repo.read(SUSPICIONS);
    repo.ok(&["wrong", PAIR, "1", "The list has an item."], "");
    assert_eq!(repo.read(SUSPICIONS), suspected);
    let outcomes = repo.read(OUTCOMES);
    repo.change_code(&format!("{CODE}// 1\n"));
    repo.ok(&["suspect", PAIR], &suspicions());
    assert_eq!(repo.read(OUTCOMES), outcomes);

    repo.write("repolice.json", r#"{ "workspaces": ["Cargo.toml"], "exclude": ["crates/list"] }"#);
    let todo = |role: &str, path: &str, printed: &str| {
        let output = repo.run(&["todo", role], "");
        assert_eq!(
            String::from_utf8(output.stderr).unwrap(),
            format!("Deleted {path}: its rule or its package does not exist now.\n")
        );
        assert_eq!(String::from_utf8(output.stdout).unwrap(), printed);
        assert!(!repo.path().join(path).exists());
    };
    todo("review", OUTCOMES, "");
    assert!(repo.path().join(SUSPICIONS).exists());
    todo("suspect", SUSPICIONS, "crates/text/no-panic  repolice/rules/no-panic.md  crates/text\n");
}

#[test]
fn todo_review_has_one_line_for_each_package() {
    let repo = Repo::new();
    repo.write("repolice/rules/no-index.md", RULE);
    repo.commit();
    repo.ok(&["suspect", PAIR], &suspicions());
    repo.ok(&["suspect", "crates/list/no-index"], &suspicions());
    repo.ok(&["wrong", PAIR, "1", "The list has an item."], "");
    assert_eq!(repo.todo_review(), format!("crates/list  crates/list/no-index 1,2  {PAIR} 2\n"));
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
    let todo = "crates/text/no-panic  repolice/rules/no-panic.md  crates/text\n\
                packages/list/no-panic  repolice/rules/no-panic.md  packages/list\n";
    assert_eq!(repo.todo_suspect(), todo);

    let config = |text: &str| {
        repo.write("repolice.json", text);
        repo.refused(&["todo", "suspect"], "")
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
    let suspect = |answer: &str| repo.refused(&["suspect", PAIR], answer);
    let place_with = |file: &str, code: &str, rule: &str, fact: &str| {
        suspect(&answer(&format!(
            r#""places": [{{ "file": "{file}", "code": "{code}", "rule": "{rule}", "fact": "{fact}" }}]"#
        )))
    };
    let place = |file: &str, code: &str, rule: &str| place_with(file, code, rule, "It panics.");
    assert!(suspect(&answer(r#""places": [], "sure": true"#)).contains("unknown field `sure`"));
    let missing = suspect(r#"{ "places": [] }"#);
    assert!(
        missing.contains("missing field `rule`") && missing.contains(repolice_core::ANSWER),
        "{missing}"
    );
    assert_eq!(
        suspect(&answer(r#""places": []"#).replace("**never**", "never")),
        "rule.quote is not in its file. Copy the text exactly. You sent: A function never panics.\n"
    );
    assert_eq!(
        suspect(&answer(r#""places": []"#).replace("//! A list.", "//! A map.")),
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
    assert_eq!(
        place_with("src/lib.rs", "list[0]", "A function", " "),
        "places[0].fact is empty.\n"
    );
    for file in ["../text/src/lib.rs", "crates/list/src/lib.rs", "src"] {
        assert_eq!(
            place(file, "//!", "A function"),
            format!(
                "`{file}` is not a file of the package. Give its path from the folder crates/list.\n"
            )
        );
    }
    assert!(
        repo.refused(&["suspect", "the-list/no-panic"], "")
            .starts_with("`the-list/no-panic` is not a pair.")
    );
    assert!(!repo.path().join("repolice/suspicions").exists());

    repo.ok(&["suspect", PAIR], &suspicions());
    let saved = repo.read(SUSPICIONS);
    assert!(suspect(&suspicions()).contains("is not to check"));
    assert_eq!(repo.read(SUSPICIONS), saved);
}

#[test]
fn a_wrong_outcome_is_refused_and_saves_nothing() {
    let repo = Repo::new();
    let refused = |args: &[&str], error: &str| {
        assert_eq!(repo.refused(args, ""), format!("{error}\n"));
    };
    refused(
        &["wrong", PAIR, "1", "It is private."],
        "crates/list/no-panic has no file in repolice/suspicions.",
    );
    repo.ok(&["suspect", PAIR], &suspicions());
    refused(&["wrong", PAIR, "1", " "], "why is empty.");
    refused(&["wrong", PAIR, "one", "It is private."], "`one` is not the number of a place.");
    for place in ["0", "3"] {
        let error = format!("There is no place {place}. The number of places of this pair is 2.");
        refused(&["wrong", PAIR, place, "It is private."], &error);
    }
    refused(&["report", PAIR, "1", "#12"], "`#12` is not the number of an issue, such as 12.");
    assert!(!repo.path().join("repolice/outcomes").exists());

    repo.ok(&["wrong", PAIR, "1", "It is private."], "");
    repo.ok(&["report", PAIR, "2", "12"], "");
    let saved = repo.read(OUTCOMES);
    refused(
        &["wrong", PAIR, "1", "Again."],
        "Place 1 has the outcome \"wrong\" already: It is private.",
    );
    refused(
        &["report", PAIR, "1", "13"],
        "Place 1 has the outcome \"wrong\" already: It is private.",
    );
    refused(&["report", PAIR, "2", "13"], "Place 2 is reported already, in issue 12.");
    assert_eq!(repo.read(OUTCOMES), saved);
    for args in [&["todo"][..], &["wrong", PAIR, "1"]] {
        assert!(repo.refused(args, "").starts_with("Use one of these commands:"));
    }
}

#[test]
fn the_prompt_shows_the_form_that_the_program_reads() {
    assert!(include_str!("../prompts/suspect.md").contains(repolice_core::ANSWER));
}
