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
//! An agent can be wrong each time. So a suspicion only says where to look, and code changes only with a proof. The work has
//! two roles. Two AIs can do them at the same time, each one in its own checkout, because each role writes only its own
//! folder:
//!
//! | Role | Who | Prompt | Claude | GLM | It writes |
//! | --- | --- | --- | --- | --- | --- |
//! | Suspect | A cheap agent for each package and rule | [`suspect.md`](prompts/suspect.md) | Sonnet | GLM 5.3 | `repolice/suspicions/` |
//! | Prove, and correct | A strong agent for each package | [`prove.md`](prompts/prove.md) | Opus | GLM 5.4 | `repolice/outcomes/` |
//!
//! | Command of the role "suspect" | What it does |
//! | --- | --- |
//! | `repolice todo suspect` | It lists each pair whose rule or package changed after its last check: the pair, the file of the rule, and the folder of the package |
//! | `repolice suspect <pair>` | It reads the answer of the agent from stdin, and saves its places. It keeps each old place whose code and sentence of the rule are still there. It prints the number of places |
//!
//! | Command of the role "prove" | What it does |
//! | --- | --- |
//! | `repolice todo prove` | It lists each package that has a place with no outcome, when the code and the sentence of the rule are still in the last commit: the folder of the package, then each pair with the numbers of these places |
//! | `repolice close <pair> <place> "<why>"` | It closes a place, also a proven one. `why` says what the code does |
//! | `repolice prove <pair> <place> <issue>` | It gives a place to the issue that has its proof |
//!
//! The number of a place is its position in the file of its suspicions, from 1. `close` and `prove` print how many places of
//! the pair have no outcome. They also drop each outcome whose code or sentence is gone. Each `todo` deletes the files of its
//! role for the pairs that do not exist now.
//!
//! A package with no suspicion is not proven correct: no agent found a problem in it.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Decide which work is left for a pair, and check an answer | `repolice-core` |
//! | Prove a suspicion, correct the code, and write an issue | The strong agent |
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
//! are the pair `crates/list/errors`. Its files are `repolice/suspicions/crates/list/errors.json` and
//! `repolice/outcomes/crates/list/errors.json`, and only the program writes them. All commands read the rules and the
//! packages of the last commit. The role "suspect" refuses changes with no commit.
//!
//! A person starts a run with `/repolice suspect` or `/repolice prove` in Claude Code or OpenCode. Free text after it is an
//! instruction for the run, such as the model or the number of agents. The AI then reads [`prompts/run.md`](prompts/run.md). It needs no script of a tool: each AI that can start an
//! agent with a prompt and a model can run repolice. A tool that has a script for it can use the script, such as
//! `repolice-workflow.js` for the Workflow tool of Claude Code in aula.
mod repo;

use std::io::{self, Read};
use std::process::ExitCode;

use repo::{OUTCOMES, Repo, SUSPICIONS, rule_path};
use repolice_core::{Outcomes, Pair, Status, Suspicions};

const USAGE: &str = "Use one of these commands: repolice todo suspect | repolice suspect <pair> | repolice todo prove | \
                     repolice close <pair> <place> \"<why>\" | repolice prove <pair> <place> <issue>";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match args[..] {
        ["todo", "suspect"] => todo_suspect(),
        ["todo", "prove"] => todo_prove(),
        ["suspect", pair] => suspect(pair),
        ["close", pair, place, why] => end(pair, place, Status::Closed { why: why.to_owned() }),
        ["prove", pair, place, issue] => prove(pair, place, issue),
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

fn todo_suspect() -> Result<(), String> {
    let repo = Repo::open()?;
    repo.check_committed()?;
    let pairs = repo.pairs()?;
    delete_old(&repo, SUSPICIONS, &pairs)?;
    for pair in &pairs {
        let (rule, package) = hashes(&repo, pair)?;
        let suspicions: Option<Suspicions> = repo.read(SUSPICIONS, pair)?;
        if suspicions.is_none_or(|suspicions| suspicions.is_old(&rule, &package)) {
            println!("{pair}  {}  {}", rule_path(pair), pair.package);
        }
    }
    Ok(())
}

fn todo_prove() -> Result<(), String> {
    let repo = Repo::open()?;
    let pairs = repo.pairs()?;
    delete_old(&repo, OUTCOMES, &pairs)?;
    for pairs in pairs.chunk_by(|a, b| a.package == b.package) {
        let mut line = String::new();
        for pair in pairs {
            let Some(suspicions) = repo.read(SUSPICIONS, pair)? else { continue };
            let outcomes = repo.read(OUTCOMES, pair)?.unwrap_or_default();
            let open = open(&repo, pair, &suspicions, &outcomes)?;
            if !open.is_empty() {
                let numbers: Vec<String> = open.iter().map(usize::to_string).collect();
                line += &format!("  {pair} {}", numbers.join(","));
            }
        }
        if !line.is_empty() {
            println!("{}{line}", pairs[0].package);
        }
    }
    Ok(())
}

fn suspect(name: &str) -> Result<(), String> {
    let repo = Repo::open()?;
    repo.check_committed()?;
    let pair = find(&repo, name)?;
    let (rule, package) = hashes(&repo, &pair)?;
    let old = match repo.read::<Suspicions>(SUSPICIONS, &pair)? {
        Some(old) if !old.is_old(&rule, &package) => {
            return Err(format!(
                "{pair} is not to check: the rule and the package are as at the last check."
            ));
        }
        Some(old) => old.places,
        None => Vec::new(),
    };
    let file_text = |file: &str| file_text(&repo, &pair, file);
    let places =
        repolice_core::suspect(&stdin()?, &repo.text(&rule_path(&pair))?, &file_text, old)?;
    let count = places.len();
    repo.save(SUSPICIONS, &pair, &Suspicions { rule, package, places })?;
    println!("{count} suspicions");
    Ok(())
}

fn prove(name: &str, place: &str, issue: &str) -> Result<(), String> {
    let issue = issue
        .parse()
        .map_err(|_| format!("`{issue}` is not the number of an issue, such as 12."))?;
    end(name, place, Status::Proven { issue })
}

/// Saves how a suspicion ended.
fn end(name: &str, place: &str, status: Status) -> Result<(), String> {
    let repo = Repo::open()?;
    let pair = find(&repo, name)?;
    let place = place.parse().map_err(|_| format!("`{place}` is not the number of a place."))?;
    let suspicions: Suspicions =
        repo.read(SUSPICIONS, &pair)?.ok_or(format!("{pair} has no file in {SUSPICIONS}."))?;
    let mut outcomes: Outcomes = repo.read(OUTCOMES, &pair)?.unwrap_or_default();
    let file_text = |file: &str| file_text(&repo, &pair, file);
    outcomes.end(&suspicions, place, status, &repo.text(&rule_path(&pair))?, &file_text)?;
    repo.save(OUTCOMES, &pair, &outcomes)?;
    println!("{} with no outcome", open(&repo, &pair, &suspicions, &outcomes)?.len());
    Ok(())
}

fn open(
    repo: &Repo,
    pair: &Pair,
    suspicions: &Suspicions,
    outcomes: &Outcomes,
) -> Result<Vec<usize>, String> {
    let file_text = |file: &str| file_text(repo, pair, file);
    Ok(suspicions.open(outcomes, &repo.text(&rule_path(pair))?, &file_text))
}

/// The hashes that git has now for the rule and the package.
fn hashes(repo: &Repo, pair: &Pair) -> Result<(String, String), String> {
    Ok((repo.hash(&rule_path(pair))?, repo.hash(&pair.package.0)?))
}

fn delete_old(repo: &Repo, folder: &str, pairs: &[Pair]) -> Result<(), String> {
    for path in repo.delete_old(folder, pairs)? {
        eprintln!("Deleted {path}: its rule or its package does not exist now.");
    }
    Ok(())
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

fn stdin() -> Result<String, String> {
    let mut text = String::new();
    io::stdin()
        .read_to_string(&mut text)
        .map_err(|error| format!("Cannot read the answer: {error}."))?;
    Ok(text)
}
