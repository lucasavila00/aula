//! # What it is
//!
//! The data and the decisions that the programs of aula-cloud share, as plain types and functions: a policy library, as
//! Cedar is, but for one product. It knows the words of aula-cloud: draft, version, build, site, role, right, setting. No
//! other product can use it.
//!
//! It is one crate because the database, the git server, the two servers and the web pages must read the same value in the
//! same way. The database must not depend on the pages, and the pages must not depend on the database.
//!
//! # What it refuses
//!
//! - **A decision of one program.** The rules of a push look right here, but only the git server checks a push, so
//!   `aula-cloud-git` has them. The rule of a merge is in `aula-cloud-git-build` for the same reason.
//! - **What opens something outside the process:** a file, a connection, the clock, another program.
//! - **A row of the database.** A function takes plain values: a state, a commit, a site.
//!
//! Its API has no table, no transaction, no page and no path of the web app. A sentence is here only when both servers say it.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `Role`, `Right` | Which role has which right: one table | The policies of Cedar |
//! | `drafts`: `DraftState`, `is_draft`, `is_behind`, `first_build`, with the sentences for the agent that pushed, and `NO_DRAFT` | What a draft is, when it needs the newest version, and when its first build starts. Also what a person reads when the project has no such draft. The git + build server acts on it, and the frontend server says it to a person or an agent | The state of a pull request of GitHub, "behind" too |
//! | `publish`: `not_publishable`, `DraftRefusal` | When a person can publish a draft, and each reason why not. The page of the draft and the tool `draft` show it, the git + build server asks again at the publish, and git gives the same reasons | The merge box of a pull request of GitHub |
//! | `sites`: `SiteFile`, `SiteDiff` | The site of a build, and what it changes from another one. One server writes this in the row of a version, and the other one shows it for a draft | `git diff --stat` |
//! | `RunState`, `Visibility`, `DownloadCaptions`, `SpeechResult`, `Platform`, `DoneBy` | The closed lists and the small values of the rows, which a page or a tool has too | The enums of a schema |
//! | `CopyHost`, `CopyRefusal` | The hosts that can have a copy of the repository of a project, with all that is different between the two, and why there is no copy. One server pushes to them, and the other one shows their pages | The providers of a sign-in library |
//! | `Action`, `InstallAction`, with what they name | What a row of the activity says that somebody did. The two servers write it, and the page writes its sentence in the language of the person | The events of an audit log |
//! | `one_line` | A name is one line. The frontend server makes the name of an organization, a project or a draft so, and the git server each value in the message of a version | |
//! | `InstallSetting`, `AgentSetup` | The names of the settings: on their page, in the error of a limit, and in a config file that must not have them | |
//! | `git` | What a repository has: a commit, an entry of a folder, a changed file | `gix`, with its whole code |
//! | `s2s` | The calls of the frontend server to the git + build server, with their types | A `.proto` file |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Keep and find the rows and the files of the bucket | `aula-cloud-store` |
//! | Check a publish at the moment of the write: the head of the draft did not move, and git has the newest version in it | `aula-cloud-git`, under its lock |
//! | Check that no other project took a link id of the draft | `aula-cloud-git-build`, in the transaction of the publish |
//! | Run git, and check a push | `aula-cloud-git` |
//! | Send and answer the calls of `s2s` | The two servers |
//! | The data and the paths of the pages, and the TypeScript of all types | `aula-cloud-contract` |
//! | Say what changed inside a video: its chapters and its words | `aula-cloud-bff`, the only program that shows it |
//!
//! The JSON of a site is a stored file: `docs/contracts/stored-data.md` has its form.

#![expect(missing_docs, reason = "the comment of a type says what its fields are")]

mod actions;
mod activity;
mod copies;
pub mod drafts;
pub mod git;
mod names;
mod projects;
pub mod publish;
mod roles;
mod runs;
pub mod s2s;
mod settings;
pub mod sites;

pub use actions::{DoneBy, Platform};
pub use activity::{
    Action, Draft, FileOf, FileOptions, InstallAction, Makes, OnCopy, OnDraft, OnRun, OnTask,
    OnVideo, SettingValue,
};
pub use copies::{CopyHost, CopyRefusal};
pub use drafts::DraftState;
pub use names::one_line;
pub use projects::Visibility;
pub use roles::{Right, Role};
pub use runs::{DownloadCaptions, RunState, SpeechResult};
pub use settings::{AgentSetup, InstallSetting};
