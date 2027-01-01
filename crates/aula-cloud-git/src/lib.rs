//! # What it is
//!
//! The git repositories of aula-cloud, with their drafts and their published versions: a git host, as Gitea is, for one
//! product and with no database. It answers git clients over HTTP, checks each push, publishes and closes a draft, and
//! reads the commits and the files. `docs/contracts/git.md` is its contract.
//!
//! It knows the words of git and those of aula-cloud for a repository: draft, version, publish, close. It is a part of the
//! git + build server (`aula-cloud-git-build`), and no other product can use it.
//!
//! # What it refuses
//!
//! - **What needs the database.** The rows of a draft look right here, but a push gets its rows, its build and its lines for
//!   the person from the `GitHost`. The tests then need only a folder.
//! - **Who can do something.** The caller checked it before, and gives the `GitUser`. This crate reads no token, and no header
//!   of the calls between the two servers.
//! - **A repository that is not one of aula-cloud.** A commit of `main` that is no version is an error.
//!
//! Its API has no project, address, role, build, run, page or speech.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `Repositories`, with `RepositoryError` | The folder of the bare repositories: create one, publish or close a draft, and add a version to a draft. `RepositoryError` separates a refusal, which a person reads, from a failure of the disk | The repository service of Gitea |
//! | `NewVersion` | What a person publishes, for the message of the version | `git commit-tree` |
//! | `Merged`, `MergedSide` | The merge of a version into a draft, before a ref has it: the caller decides if it keeps each video | `git merge-tree` |
//! | `Repository`, `Refs`, `Version` | The reads: the drafts, the versions, the commits, the files and the changes. `Version` is what the message of a commit of `main` says. The types of the other answers are in `aula_cloud_rules::git` | `Repository` of `gix` |
//! | `GitHttp`, `GitUser` | The answer to a clone, a fetch or a push of a person | `git http-backend` |
//! | `GitHost`, `FileLimit`, `Push` | What a push needs to know from the caller, and what the caller gets after it | The hooks of git |
//! | `CopyUrls`, `CopyPush` | The copies of a repository on GitHub and on GitLab: where each host is, and the push of all the refs. `Repositories` makes and removes the key of each copy | `git push --mirror` |
//! | `pre_receive` | The check of a push. Git runs it as a program | The hook `pre-receive` |
//!
//! `Repositories::command` gives git to the caller: a build writes the files of a commit with it, and stops it with its other
//! programs. The caller also runs a `CopyPush`, and a stop of the server ends it.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Check the token and the role of a person | `aula-cloud-bff` |
//! | Let in only the frontend server, and read who asks | `aula-cloud-git-build` |
//! | Write the rows of a draft and of a version, and start the builds | `aula-cloud-git-build` |
//! | Say what a draft is, and when it does not have the newest version | `aula_cloud_rules::drafts` |
//! | Decide if a merge keeps each video | `aula-cloud-git-build` |
//!
//! # What the server that uses it does
//!
//! 1. Its `main` calls `pre_receive` first. Git starts the same program again as the `pre-receive`
//!    hook of a push, and this call is then the whole program.
//! 2. It gives each request to `/git/` to `GitHttp::answer`, with the person who asks.
//! 3. It calls the functions of `Repositories` and of a `Repository` where a thread can block: each one reads the disk or runs
//!    git. One process serves the folder: a lock in the process gives each change its turn.
//!
//! ```no_run
//! use std::process::ExitCode;
//!
//! fn main() -> ExitCode {
//!     if let Some(code) = aula_cloud_git::pre_receive() {
//!         return code;
//!     }
//!     // Start the server.
//!     ExitCode::SUCCESS
//! }
//! ```
//!
//! # How it runs git
//!
//! It runs the program `/usr/bin/git`, with a clean environment and no configuration of the machine or the user. It never
//! searches `PATH`. A repository is one bare repository in the folder of `Repositories`.
//!
//! It also runs `/usr/bin/ssh-keygen`, for the key of a copy, and git starts `/usr/bin/ssh` for its push.
//!
//! Most reads use the library `gix`, not the program git: one page reads the commits of many repositories.
//!
//! # How a publish is refused
//!
//! `aula_cloud_rules::publish` says when a person can publish a draft, and has the texts. The page of the draft asks it, and
//! the git + build server asks it again before it calls `Repositories::publish`. This crate then checks what can change until
//! git writes. It reads the refs under its lock, and git checks them again when it moves them.
//!
//! | Check at the write | Why the rule is not enough |
//! | --- | --- |
//! | The head of the draft is the commit that the person reviewed | A push can come after the page of the person, and also during the publish. Only git sees it |
//! | The draft is not published and not closed | The refs of git are the truth, and the database can have lost a row |
//! | The draft has the newest version | The same: the row of the newest version can be lost |
//! | The draft has a commit that no version has | The rule does not ask it. `Repositories::publish` refuses such a draft |
//!
//! # How a push is refused
//!
//! The hook checks the push while git keeps its new objects apart, so a push that it refuses leaves
//! nothing.
//!
//! The pushes of one repository run one at a time, from the hook to the end of `GitHost::pushed`. So the
//! hook sees each push before it. The server reads the
//! whole request before the turn of the push: a slow client does not stop the others.
//!
//! A person can publish a draft after the hook accepts a push to it and before git moves the ref. The
//! draft then has the commits of that push, and the version does not. The draft stays published, and
//! the refusal of the next push gives the commands that put these commits too in a new draft.
//!
//! Git's own answer to a refusal is only `pre-receive hook declined`. The hook writes the reason in a
//! file of the request, and the server puts it in the answer, next to the name of the ref.

mod changes;
mod copies;
mod git;
mod hook;
mod http;
mod pkt;
mod publish;
mod read;
mod repositories;

pub use copies::{CopyPush, CopyUrls};
pub use hook::pre_receive;
pub use http::{FileLimit, GitHost, GitHttp, GitUser, Push};
pub use publish::{Merged, MergedSide, NewVersion};
pub use read::{Refs, Repository, Version};
pub use repositories::{Repositories, RepositoryError};
