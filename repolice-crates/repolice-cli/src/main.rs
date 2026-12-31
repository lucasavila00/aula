//! # What it is
//!
//! The program `repolice`: a review of a repository by agents of AI, one rule and one package at a time. It knows the words of
//! a repository: git, a workspace, a rule, a package.
//!
//! # What it refuses
//!
//! - **An agent.** To start the agents here looks right, but the program has no AI. The AI that starts the run reads
//!   [`prompts/run.md`](prompts/run.md), and starts one agent for each line of `repolice todo`.
//! - **A setting for a rule.** A rule says in its own text what it is about.
//! - **A copy of what git, cargo and pnpm know.** A package is a workspace member, and the hashes are those of git.
//!
//! # What it exports
//!
//! It is a program, so it exports no Rust. A script or an agent calls these commands. A person never does.
//!
//! | Command | What it does |
//! | --- | --- |
//! | `repolice todo` | It lists all the work: `accuse` (the pair needs an accuser), `defend` (it needs a defender) or `fix` (it has a known bug), then the pair, the file of the rule, and the folder of the package. When the correction is committed, a `fix` line is `accuse` again. It also deletes the files of pairs that do not exist now |
//! | `repolice accuse <pair>` | It reads the answer of the accuser from stdin, and saves "ok" or "accused". A place of the last check that is still there goes to the defender, also when the accuser does not give it. Only a place that a defender called false does not come back |
//! | `repolice defend <pair>` | It reads the answer of the defender from stdin, and saves "ok" or "broken" |
//! | `repolice broken` | It lists the broken places: the pair, the number of the place, its file and line, and the reason |
//! | `repolice wrong <pair> <place>` | It marks a broken place as false, after a person said it |
//!
//! The prompts of the two agents are [`accuser.md`](prompts/accuser.md) and [`defender.md`](prompts/defender.md).
//!
//! The model of each agent depends on the AI that starts the run:
//!
//! | The AI | Accuser | Defender |
//! | --- | --- | --- |
//! | Claude | Sonnet | Opus |
//! | GLM | GLM 5.3 Flash | GLM 5.4 |
//!
//! **A broken place is a bug, and the agent that started the run corrects it.** It does not send the places to a person, and
//! does not ask what to do: [`fixer.md`](prompts/fixer.md).
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Decide what comes next for a pair, and check an answer | `repolice-core` |
//! | Correct the code | The agent that reads `repolice broken` |
//!
//! # Use it
//!
//! `repolice.json` at the root of the repository names the workspaces, and the packages that no rule looks at:
//!
//! ```json
//! { "workspaces": ["Cargo.toml", "package.json"], "exclude": ["crates/old"] }
//! ```
//!
//! A pair is `<path of the package>/<name of the rule>`. The rule `repolice/rules/errors.md` and the package `crates/list`
//! are the pair `crates/list/errors`, and its state is in `repolice/state/crates/list/errors.json`. Only the program writes
//! this file. Commit the rules and the packages before `todo`, `accuse` and `defend`: they use the hashes of the last
//! commit.
//!
//! To start a run, the AI reads [`prompts/run.md`](prompts/run.md). It needs no script of a tool: each AI that can start an
//! agent with a prompt and a model can run repolice. A tool that has a script for it can use the script, such as
//! `repolice-workflow.js` for the Workflow tool of Claude Code in aula.
mod repo;

use std::io::{self, Read};
use std::process::ExitCode;

use repo::{Repo, rule_path};
use repolice_core::{Next, Pair, Record, next};

const USAGE: &str = "Use one of these commands: repolice todo | repolice accuse <pair> | repolice defend <pair> | \
                     repolice broken | repolice wrong <pair> <place>";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match args[..] {
        ["todo"] => todo(),
        ["accuse", pair] => accuse(pair),
        ["defend", pair] => defend(pair),
        ["broken"] => broken(),
        ["wrong", pair, place] => wrong(pair, place),
        _ => Err(USAGE.to_owned()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

fn todo() -> Result<(), String> {
    let repo = Repo::open()?;
    repo.check_committed()?;
    let pairs = repo.pairs()?;
    for path in repo.delete_old_records(&pairs)? {
        eprintln!("Deleted {path}: its rule or its package does not exist now.");
    }
    for pair in &pairs {
        let step = match now(&repo, pair)?.next {
            Next::Accuse => "accuse",
            Next::Defend => "defend",
            Next::Fix => "fix",
            Next::Nothing => continue,
        };
        println!("{step}  {pair}  {}  {}", rule_path(pair), pair.package);
    }
    Ok(())
}

fn accuse(name: &str) -> Result<(), String> {
    let repo = Repo::open()?;
    repo.check_committed()?;
    let pair = find(&repo, name)?;
    let now = now(&repo, &pair)?;
    if now.next != Next::Accuse {
        return Err(format!(
            "{pair} is not to check: this rule and this package have an answer of an accuser."
        ));
    }
    let file_text = |file: &str| file_text(&repo, &pair, file);
    let old = now.record.map(|record| record.places).unwrap_or_default();
    let places = repolice_core::accuse(&stdin()?, &repo.text(&rule_path(&pair))?, &file_text, old)?;
    save(&repo, &pair, &Record::new(now.rule, now.package, places))
}

fn defend(name: &str) -> Result<(), String> {
    let repo = Repo::open()?;
    repo.check_committed()?;
    let pair = find(&repo, name)?;
    let now = now(&repo, &pair)?;
    let (Next::Defend, Some(mut record)) = (now.next, now.record) else {
        return Err(format!(
            "{pair} is not accused: this rule and this package have nothing to defend."
        ));
    };
    let file_text = |file: &str| file_text(&repo, &pair, file);
    repolice_core::defend(&stdin()?, &repo.text(&rule_path(&pair))?, &file_text, &mut record)?;
    save(&repo, &pair, &record)
}

fn broken() -> Result<(), String> {
    let repo = Repo::open()?;
    for pair in repo.pairs()? {
        let places = repo.record(&pair)?.map(|record| record.places).unwrap_or_default();
        for (index, place) in
            places.iter().enumerate().filter(|(_, place)| place.r#true == Some(true))
        {
            let reason = place.reason.split_whitespace().collect::<Vec<_>>().join(" ");
            println!("{pair} {} {}:{} {reason}", index + 1, place.file, place.line);
        }
    }
    Ok(())
}

fn wrong(name: &str, place: &str) -> Result<(), String> {
    let repo = Repo::open()?;
    let pair = find(&repo, name)?;
    let place = place.parse().map_err(|_| format!("`{place}` is not the number of a place."))?;
    let mut record = repo.record(&pair)?.ok_or(format!("{pair} has no answer of an agent."))?;
    record.wrong(place)?;
    save(&repo, &pair, &record)
}

/// A pair with the hashes that git has now.
struct Now {
    record: Option<Record>,
    rule: String,
    package: String,
    next: Next,
}

fn now(repo: &Repo, pair: &Pair) -> Result<Now, String> {
    let record = repo.record(pair)?;
    let rule = repo.hash(&rule_path(pair))?;
    let package = repo.hash(&pair.package.0)?;
    let next = next(record.as_ref(), &rule, &package);
    Ok(Now { record, rule, package, next })
}

fn find(repo: &Repo, name: &str) -> Result<Pair, String> {
    let pair = repo.pairs()?.into_iter().find(|pair| pair.to_string() == name);
    pair.ok_or(format!(
        "`{name}` is not a pair. A pair is <path of the package>/<name of the rule>."
    ))
}

fn file_text(repo: &Repo, pair: &Pair, file: &str) -> Result<String, String> {
    let package = &pair.package;
    repo.text(&format!("{package}/{file}")).map_err(|_| {
        format!("`{file}` is not a file of the package. Give its path from the folder {package}.")
    })
}

/// Saves the file of the pair, and prints its state.
fn save(repo: &Repo, pair: &Pair, record: &Record) -> Result<(), String> {
    repo.save(pair, record)?;
    println!("{}", record.state);
    Ok(())
}

fn stdin() -> Result<String, String> {
    let mut text = String::new();
    io::stdin()
        .read_to_string(&mut text)
        .map_err(|error| format!("Cannot read the answer: {error}."))?;
    Ok(text)
}
