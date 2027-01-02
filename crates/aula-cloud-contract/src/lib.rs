//! # What it is
//!
//! The web interface of aula-cloud, as data: each path, who can ask for it, and the types of what it takes and gives. The server
//! and the web app read the same declaration: `aula-cloud-bff` uses these types, and the program of this crate writes them as
//! TypeScript.
//!
//! It knows the words of aula-cloud, and it opens nothing outside the process. Its program only prints a text.
//!
//! # What it refuses
//!
//! - **An answer that no page and no card reads.** The answer of the tool `errors` looks right here, because it has the errors of
//!   the page of a run. But only an agent reads it, so `aula-cloud-bff` has it, beside the tool.
//! - **A field that no page, no card and no agent reads.** The server keeps the value for itself.
//! - **What only the server needs to make an answer:** a row, a query, a handler.
//!
//! Its API has no table, no object of the bucket and no word of the protocol of Inertia.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `ROUTES`, and one constant for each path, for example `PROJECT` | The table of the routes (`routes.rs`): the path, its parameters, its page or its body, who can ask, and who can keep the answer. The server makes its router and its links from it, and the web app its links and its actions | The paths of an OpenAPI file |
//! | `who`, `Who`, `Credential` | Who can ask for a path, as a type that the server gives a guard, and as data | The security schemes of an OpenAPI file |
//! | `is_reserved` | The addresses that an organization cannot have, because a path of the table starts with them | |
//! | The props of each page, for example `ProjectProps`, with their parts | What the server sends and a page shows | The response schemas of an OpenAPI file |
//! | `PageOf`, `PageAfter` | The two forms of a long list, for a page and for a tool: `docs/adr/52-a-long-list-is-in-pages.md` | The connections of Relay |
//! | The body of each action, for example `CreateOrg`, and the errors of the forms | What the web app sends, and what a form shows after a refusal | The request schemas of an OpenAPI file |
//! | `Refusal`, with `limit_text`, the text of a limit, and `minute`, the form of a time, both for an agent | Why the server did not do what a person or their agent asked, as a code with its values. The web app has the text of each code in each language, and the English text here is for an agent | The problem types of RFC 9457 |
//! | `Shown`, `Watched` | What a card in a chat shows: it is a page in the frame of another program, and the tools `show` and `watch` give it its data | |
//! | `code_key` | The name under which the browser keeps the changed files between two commits. The server reads it in a request, and then does not send them again | The key of a query of TanStack Query |
//! | `typescript` | The text of the TypeScript file | `openapi-typescript` |
//!
//! The TypeScript file is `packages/aula-cloud-client/src/generated/contract.ts`. `pnpm install` and `pnpm build:engine` write
//! it, and git does not keep it. It has:
//!
//! | Part | Contents |
//! | --- | --- |
//! | The types | Each type that the web app can get or send, with its comment |
//! | The parsers | One for the props of each component, the path and the query of each page, the body of each action, the answer of `watch`, the lines of a log, and the errors of each form. Beff makes their code from the types. |
//! | `EMBED_HEADERS` | The headers of the embed page: the web tests serve their embed page with them |
//! | `ROLE_RIGHTS` | A table of `aula-cloud-rules`: the rights of each role |
//! | `declaration` | The components, the pages and the actions, with their parsers. `cloudApp` of `aula-cloud-client` is made from it. |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | The form of a table of routes, the router, the protocol between the page and the server, and the form of `declaration` | `aula-inertia` |
//! | Check who asks, and make the data | `aula-cloud-bff` |
//! | The answers and the inputs of the tools for an agent | `aula-cloud-bff` |
//! | Say what a role, a right or a state is | `aula-cloud-rules` |
//! | The calls between the two servers | `aula-cloud-rules`, in `s2s` |
//! | The messages between the web app and a player | `aula-contract` |
//! | Write the text of the TypeScript types | `aula-typescript` |
//!
//! # Change a page or an action
//!
//! 1. Change the type here. A new page or action is a row of the table of the routes (`routes.rs`): `routes!` of
//!    `aula-inertia` says how to write it. A new component is a line of `components!`.
//! 2. Give a new row its handler in `Handlers`, in `aula-cloud-bff` (`routes.rs`). A row that has no handler does
//!    not compile.
//! 3. Run `pnpm install`. `pnpm check:static` then gives an error for each place in the web app that does not
//!    agree with the change.

#![expect(missing_docs, reason = "the comment of a type says what its fields are")]

use std::collections::BTreeMap;
use std::fmt::{self, Display, Formatter};

use aula_cloud_rules::git::{ChangedFile, CodeEntryKind, CommitId, Squashed};
use aula_cloud_rules::publish::DraftRefusal;
use aula_cloud_rules::sites::ChangeCounts;
use aula_cloud_rules::{
    Action, AgentSetup, CopyHost, DoneBy, DraftState, FileOf, FileOptions, InstallAction,
    InstallSetting, Platform, Right, Role, RunState, SpeechResult, Visibility,
};
use aula_contract::{
    Dollars, Finding, ListedVideo, NarrationLanguage, Start, VideoPlaylist, Writing,
};
use aula_diagnostic::FileSize;
use aula_inertia::{Once, Props};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

mod access;
mod paths;
mod refusal;
mod routes;
mod typescript;

pub use access::*;
pub use paths::*;
pub use refusal::{Refusal, limit_text, minute};
pub use routes::*;
pub use typescript::typescript;

/// For an agent.
impl Display for NotPassed {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::StoppedBy { person } => write!(text, "stopped by {person}"),
            Self::Failed { error } => text.write_str(error),
        }
    }
}

/// The headers of the page of the route [`EMBED`], each with its name and its value.
pub const EMBED_HEADERS: [(&str, &str); 2] = [
    // Each site can show the page, and its sandbox gives it an opaque origin.
    (
        "content-security-policy",
        "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; frame-ancestors *",
    ),
    // A site with cross-origin isolation can show it too.
    ("cross-origin-resource-policy", "cross-origin"),
];

/// The types of the data, as the web app reads it.
macro_rules! data {
    ($($type:item)*) => {
        $(
            #[derive(Clone, Serialize, TS)]
            #[serde(rename_all = "camelCase")]
            $type
        )*
    };
}

/// The page components, and the type of the props of each.
macro_rules! components {
    ($($component:literal: $props:ident $(=> $once:ident)?,)*) => {
        $(impl Props for $props {
            const COMPONENT: &'static str = $component;

            $(fn once(&self) -> Option<Once> {
                self.$once()
            })?
        })*

        fn write_components(file: &mut aula_inertia::typescript::Declaration) {
            $(file.line::<$props>($component);)*
        }
    };
}

/// The key of the code changes of a project from the commit `from` to the commit `to`. Two commits always have the same
/// changes, and the link of their lines is that of the project.
pub fn code_key(project: &ProjectPath, from: Option<&str>, to: &str) -> String {
    format!("code:{}:{}:{to}", CHANGED_LINES.href(project), from.unwrap_or_default())
}

/// The browser keeps `codeChanges` while the page loads again during a build.
fn code_once(org: &str, address: &str, from: Option<&str>, to: &str) -> Once {
    let project = ProjectPath { org: org.to_owned(), address: address.to_owned() };
    Once { prop: "codeChanges", key: code_key(&project, from, to) }
}

impl<T> PageOf<T> {
    /// The same page of the list, with the items that `items` makes from its items.
    pub fn map<U>(self, items: impl FnOnce(Vec<T>) -> Vec<U>) -> PageOf<U> {
        let Self { items: old, total, start, size, previous_cursor, next_cursor } = self;
        PageOf { items: items(old), total, start, size, previous_cursor, next_cursor }
    }
}

impl<T> PageAfter<T> {
    /// The same page of the list, with the items that `items` makes from its items.
    pub fn map<U>(self, items: impl FnOnce(Vec<T>) -> Vec<U>) -> PageAfter<U> {
        let Self { items: old, previous_cursor, next_cursor } = self;
        PageAfter { items: items(old), previous_cursor, next_cursor }
    }
}

impl Base {
    /// The commit of the version.
    pub fn commit(&self) -> Option<&str> {
        match self {
            Self::Version { commit, .. } => Some(commit),
            Self::First | Self::None => None,
        }
    }
}

impl BranchProps {
    fn code_once(&self) -> Option<Once> {
        let base = self.base.commit().filter(|_| self.bar.code_mode)?;
        Some(code_once(&self.org, &self.address, Some(base), &self.commit))
    }
}

impl VersionProps {
    fn code_once(&self) -> Option<Once> {
        let base = self.base.commit().filter(|_| self.bar.code_mode)?;
        Some(code_once(&self.org, &self.address, Some(base), &self.version.source))
    }
}

impl CommitProps {
    fn code_once(&self) -> Option<Once> {
        let commit = &self.commit;
        Some(code_once(&self.org, &self.address, commit.parent.as_deref(), &commit.commit.hash))
    }
}

/// Makes a project with the address `address` and the name `name`.
#[derive(Deserialize, TS)]
pub struct CreateProject {
    pub address: String,
    pub name: String,
}

/// Makes an organization with the address `address` and the name `name`. The person is its owner.
#[derive(Deserialize, TS)]
pub struct CreateOrg {
    pub address: String,
    pub name: String,
}

/// Gives the organization the name `name` and the main address `address`. Its other addresses stay.
#[derive(Deserialize, TS)]
pub struct RenameOrg {
    pub address: String,
    pub name: String,
    /// The page to show again.
    pub back: String,
}

/// Sets the role of each person who signs in and is not a member of the organization. Null: nobody joins in this way.
#[derive(Deserialize, TS)]
pub struct SetAutoJoin {
    /// Not the owner: only a transfer gives this role.
    pub role: Option<Role>,
}

/// Makes a member the owner of the organization. The old owner becomes an admin.
#[derive(Deserialize, TS)]
pub struct TransferOrg {
    /// The id of the person.
    pub person: String,
}

/// Makes a person of the install the owner of an organization, for an install admin. The old owner becomes an admin.
#[derive(Deserialize, TS)]
pub struct SetOwner {
    /// The address of the organization.
    pub org: String,
    /// The id of the person. They can be no member yet.
    pub person: String,
    /// The page to show again.
    pub back: String,
}

/// Gives the project the name `name` and the main address `new_address`. Its other addresses stay.
#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RenameProject {
    /// The address that the page has.
    pub address: String,
    pub name: String,
    pub new_address: String,
    /// The page to show again.
    pub back: String,
}

/// Archives the project.
#[derive(Deserialize, TS)]
pub struct ArchiveProject {
    pub address: String,
}

/// Sets who can watch the published videos of a project. Only an organization admin can.
#[derive(Deserialize, TS)]
pub struct SetVisibility {
    pub address: String,
    pub visibility: Visibility,
    /// The page to show again.
    pub back: String,
}

/// Makes the key of a new copy of the repository of a project on GitHub or GitLab. Only an organization admin can.
#[derive(Deserialize, TS)]
pub struct MakeCopy {
    pub address: String,
    pub host: CopyHost,
    /// The name of the repository on the host: `acme/finance`.
    pub repository: String,
    /// The page to show again.
    pub back: String,
}

/// Pushes the repository of a project to its copy on a host again, or removes the copy.
#[derive(Deserialize, TS)]
pub struct CopyAction {
    pub address: String,
    pub host: CopyHost,
    /// The page to show again.
    pub back: String,
}

/// Gives the draft `branch` the name `name`.
#[derive(Deserialize, TS)]
pub struct RenameDraft {
    pub address: String,
    pub branch: String,
    pub name: String,
    /// The page to show again.
    pub back: String,
}

/// Publishes the draft.
#[derive(Deserialize, TS)]
pub struct PublishDraft {
    pub address: String,
    pub branch: String,
    /// The head of the draft that the page showed.
    pub commit: String,
    /// The page to show again.
    pub back: String,
}

/// Closes the draft.
#[derive(Deserialize, TS)]
pub struct CloseDraft {
    pub address: String,
    pub branch: String,
    /// The head of the draft that the page showed.
    pub commit: String,
    /// The page to show again when the draft does not close.
    pub back: String,
}

/// Writes an issue on a paragraph of a published video.
#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WriteIssue {
    pub address: String,
    /// The commit of the version that the person watches.
    pub commit: String,
    /// The `localId` of the video, in that version.
    pub local_id: String,
    /// The id of the chapter.
    pub chapter: String,
    /// The number of the paragraph in the chapter. The first is 1.
    pub number: usize,
    pub text: String,
    /// The page to show again.
    pub back: String,
}

/// Closes an issue, with the answer of the person.
#[derive(Deserialize, TS)]
pub struct CloseIssue {
    pub address: String,
    /// The id of the issue.
    pub issue: String,
    /// Why the person closes it.
    pub text: String,
    /// The page to show again.
    pub back: String,
}

/// A sentence of a video of one build, which an action names with the commit of the build.
#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SentenceOf {
    /// The `localId` of the video, in that build.
    pub local_id: String,
    /// The id of the chapter.
    pub chapter: String,
    /// The number of the paragraph in the chapter. The first is 1.
    pub number: usize,
}

/// Writes a comment on a draft.
#[derive(Deserialize, TS)]
pub struct WriteComment {
    pub address: String,
    pub branch: String,
    /// The commit of the revision that the person watches.
    pub commit: String,
    /// The sentence that the comment is on, in that revision. Null: the comment is on the whole draft.
    pub place: Option<SentenceOf>,
    pub text: String,
    /// The page to show again, with each refusal: that of the draft or that of a video of the draft.
    pub back: String,
}

/// Answers a comment on a draft. The comment stays open or closed.
#[derive(Deserialize, TS)]
pub struct AnswerComment {
    pub address: String,
    pub branch: String,
    /// The id of the comment.
    pub comment: String,
    pub text: String,
    /// The page to show again, as in `WriteComment`.
    pub back: String,
}

/// Closes a comment on a draft or opens it again, with an answer.
#[derive(Deserialize, TS)]
pub struct ChangeComment {
    pub address: String,
    pub branch: String,
    /// The id of the comment.
    pub comment: String,
    pub text: String,
    pub does: CommentChange,
    /// The page to show again, as in `WriteComment`.
    pub back: String,
}

/// Which issues a list shows.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum IssueView {
    Open,
    Closed,
}

/// Whose actions the page of the activity shows.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ActivityView {
    /// The actions of the signed-in person: on the pages, and by their agent.
    Mine,
    /// The actions of all the people.
    All,
}

/// The time of a limit in dollars. It ends now.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PlanPeriod {
    Hour,
    Day,
    Week,
}

/// Gives a person a role, and shows the page of the people that has the person, or the home page to an organization admin who
/// takes their own role away.
#[derive(Deserialize, TS)]
pub struct SetRole {
    /// The id of the person.
    pub person: String,
    /// Not the owner: only a transfer gives this role.
    pub role: Role,
    /// The search of the page.
    pub q: Option<String>,
}

/// Makes the person with an email a member, and shows the page of the people that has them. The person signed in one time or
/// more.
#[derive(Deserialize, TS)]
pub struct AddMember {
    pub email: String,
    /// Not the owner: only a transfer gives this role.
    pub role: Role,
    /// The search of the page.
    pub q: Option<String>,
}

/// Removes a member from the organization. The owner cannot be removed.
#[derive(Deserialize, TS)]
pub struct RemoveMember {
    /// The id of the person.
    pub person: String,
    /// The page to show again.
    pub back: String,
}

/// The action **Leave**: the person is no longer a member of the organization. The owner cannot leave. It has no fields.
#[derive(Deserialize, TS)]
#[ts(type = "Record<string, never>")]
pub struct LeaveOrg {}

/// Stops a run that waits or runs, or puts a run that waits at the top of the queue. Each other run stays as it is.
#[derive(Deserialize, TS)]
pub struct RunAction {
    /// The number of the run.
    pub run: i64,
    /// The page to show again.
    pub back: String,
}

/// Starts a new run of the build or of the download of a run.
#[derive(Deserialize, TS)]
pub struct Retry {
    /// The number of the run. It does not change.
    pub run: i64,
    /// The page to show again. Null: the page of the new run.
    pub back: Option<String>,
}

/// Turns the code mode of the person who sends it on or off.
#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetCodeMode {
    pub code_mode: bool,
}

/// Changes the language of the person who sends it.
#[derive(Deserialize, TS)]
pub struct SetLanguage {
    pub language: NarrationLanguage,
}

/// The action **Sign out**: ends the session in the app and at the issuer. It has no fields.
#[derive(Deserialize, TS)]
#[ts(type = "Record<string, never>")]
pub struct SignOut {}

components! {
    "Orgs": OrgsProps,
    "Videos": VideosProps,
    "Welcome": WelcomeProps,
    "ListedHome": ListedHomeProps,
    "Project": ProjectProps,
    "Code": CodeProps,
    "Branches": BranchesProps,
    "Branch": BranchProps => code_once,
    "Commits": CommitsProps,
    "Commit": CommitProps => code_once,
    "Runs": RunsProps,
    "ProjectRuns": ProjectRunsProps,
    "Activity": ActivityProps,
    "OrgDrafts": OrgDraftsProps,
    "OrgIssues": OrgIssuesProps,
    "Narration": NarrationProps,
    "People": PeopleProps,
    "OrgSettings": OrgSettingsProps,
    "PersonSettings": PersonSettingsProps,
    "InstallSettings": InstallSettingsProps,
    "InstallOrgs": InstallOrgsProps,
    "InstallPeople": InstallPeopleProps,
    "InstallActivity": InstallActivityProps,
    "Run": RunProps,
    "Issues": IssuesProps,
    "History": HistoryProps,
    "Downloads": DownloadsProps,
    "ProjectSettings": ProjectSettingsProps,
    "Version": VersionProps => code_once,
    "Video": VideoProps,
    "Watch": WatchProps,
    "ListedProject": ListedProjectProps,
    "VideoDiff": VideoDiffProps,
    "Error": ErrorProps,
    "Authorize": AuthorizeProps,
}

/// The path of a page or of an action of an organization.
#[derive(Deserialize, Serialize, TS)]
pub struct OrgPath {
    /// The address of the organization.
    pub org: String,
}

/// The path of a page of a project. The address can be each one of the project.
#[derive(Deserialize, Serialize, TS)]
pub struct ProjectPath {
    pub org: String,
    pub address: String,
}

/// A draft, or `main`.
#[derive(Deserialize, Serialize, TS)]
pub struct BranchPath {
    pub org: String,
    pub address: String,
    pub branch: String,
}

/// The path of the diff of one video of a draft.
#[derive(Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BranchVideoPath {
    pub org: String,
    pub address: String,
    /// The `linkId` of the video: the page compares two builds.
    pub link_id: String,
    pub branch: String,
}

/// The path of the page of a video of a revision of a draft.
#[derive(Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RevisionVideoPath {
    pub org: String,
    pub address: String,
    /// The number of the revision.
    pub revision: i64,
    pub local_id: String,
    pub branch: String,
}

/// The path of the page of one commit of a branch.
#[derive(Deserialize, Serialize, TS)]
pub struct CommitPath {
    pub org: String,
    pub address: String,
    /// A draft, or `main`.
    pub branch: String,
    pub commit: CommitId,
}

/// The path of the page of a version.
#[derive(Deserialize, Serialize, TS)]
pub struct VersionPath {
    pub org: String,
    pub address: String,
    pub version: i64,
}

/// The path of the page of one video of a version.
#[derive(Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct VersionVideoPath {
    pub org: String,
    pub address: String,
    pub version: i64,
    pub local_id: String,
}

/// The path of the diff of one video of a version.
#[derive(Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct VersionChangesPath {
    pub org: String,
    pub address: String,
    pub version: i64,
    /// The `linkId` of the video: the page compares two builds.
    pub link_id: String,
}

/// A ref, then a path in the code of the project.
#[derive(Deserialize, Serialize, TS)]
pub struct CodePath {
    pub org: String,
    pub address: String,
    pub path: String,
}

/// The path of the page of a run.
#[derive(Deserialize, Serialize, TS)]
pub struct RunPath {
    pub org: String,
    pub address: String,
    /// The number of the run.
    pub run: i64,
}

/// The link id of a published video.
#[derive(Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WatchPath {
    pub org: String,
    pub link_id: String,
}

/// The token of a narration URL.
#[derive(Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NarrationPath {
    pub org: String,
    pub token: String,
}

// The query of each page. Absent is the default: the whole list, its first page, the first filter, and the first tab.
// `docs/contracts/public-urls.md` has the table.

/// The query of a list that the browser has in full.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct SearchQuery {
    /// The text of the search. The browser searches: it has all the items.
    q: Option<String>,
}

/// The query of a list in pages.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct ListQuery {
    /// The text of the search.
    pub q: Option<String>,
    /// The `previousCursor` or the `nextCursor` of the page on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The query of a list with no search.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct CursorQuery {
    /// The `previousCursor` or the `nextCursor` of the page on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The query of the home page of an organization.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct ProjectsQuery {
    /// The text of the search. The browser searches: it has all the items.
    q: Option<String>,
    /// Absent: `active`. Only an organization admin can see the archived ones: each other person gets the active ones.
    view: Option<ProjectView>,
    /// Only for a person with no sign-in. The `previousCursor` or the `nextCursor` of the page on the screen. Absent: the
    /// first page.
    pub cursor: Option<String>,
}

/// Which projects the home page shows.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ProjectView {
    Active,
    Archived,
}

/// The query of the drafts of a project.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct DraftsQuery {
    /// The text of the search. The browser searches: it has all the items.
    q: Option<String>,
    /// The state of the drafts. Absent: `open`.
    view: Option<DraftState>,
}

/// The query of the page of a draft.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct DraftQuery {
    /// Absent: `changes`.
    tab: Option<PageTab>,
    /// The text of the search of the comments. The browser searches: it has all of them.
    comments_q: Option<String>,
    /// Which comments. Absent: `open`.
    comments_view: Option<IssueView>,
}

/// The query of the page of a version.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct VersionQuery {
    /// Absent: `changes`.
    tab: Option<PageTab>,
}

/// A tab of the page of a draft or of a version. The page shows **Changes** for a tab that it does not have.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PageTab {
    Changes,
    Videos,
    Revisions,
    Comments,
    Issues,
    Commits,
    Runs,
}

/// The query of the issues of a project.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct IssuesQuery {
    /// The text of the search.
    pub q: Option<String>,
    /// Absent: `open`.
    pub view: Option<IssueView>,
    /// The `previousCursor` or the `nextCursor` of the page on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The query of the link of a published video, or of a video of a version.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct VideoQuery {
    /// Where the video starts (ADR 57): `<chapter id>.<number>` is a paragraph, and `<chapter id>` is the start
    /// of the chapter.
    pub at: Option<String>,
    /// The text of the search of the issues below the video. The server searches the closed ones.
    pub q: Option<String>,
    /// Which issues. Absent: `open`.
    pub view: Option<IssueView>,
    /// The `previousCursor` or the `nextCursor` of the page of the closed issues on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The query of the link of a video of a draft.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct RevisionVideoQuery {
    /// Where the video starts, as in [`VideoQuery`].
    pub at: Option<String>,
    /// The text of the search of the comments. The browser searches: it has all of them.
    comments_q: Option<String>,
    /// Which comments. Absent: `open`.
    comments_view: Option<IssueView>,
}

/// The query of the page of the activity.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct ActivityQuery {
    /// The text of the search.
    pub q: Option<String>,
    /// Absent: `mine`.
    pub view: Option<ActivityView>,
    /// The `previousCursor` or the `nextCursor` of the page on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The query of the page Narration.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct NarrationQuery {
    /// The text of the search.
    pub q: Option<String>,
    /// Only the sentences of the person with this id. An organization admin with no such query sees those of all the people. Each other
    /// person sees only their own ones, also with the id of another person here.
    pub person: Option<String>,
    /// The `previousCursor` or the `nextCursor` of the page on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The query of the page of a run.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct RunQuery {
    /// The open group of warnings: its place in `groups` of [`ShownWarnings`]. Absent: no group is open.
    pub group: Option<usize>,
    /// The `previousCursor` or the `nextCursor` of the page of its warnings on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The query of the page of the MP4 files of a project.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct DownloadsQuery {
    /// Only this download, by its number.
    pub download: Option<i64>,
    /// The text of the search.
    pub q: Option<String>,
    /// The `previousCursor` or the `nextCursor` of the page on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The path of an MP4 file of a project.
#[derive(Deserialize, Serialize, TS)]
pub struct DownloadPath {
    pub org: String,
    pub address: String,
    /// The number of the download.
    pub download: i64,
}

data! {
    // The long lists.
    // `page` of `aula-cloud-bff` makes each one. The web app and the MCP server give this same type.
    /// One page of a list. A client sends a cursor back as it got it.
    #[derive(JsonSchema)]
    pub struct PageOf<T> {
        /// The items of this page. A list with no items is `[]`.
        pub items: Vec<T>,
        /// The number of all the items of the list.
        pub total: usize,
        /// The index of the first item of this page in the list, from 0.
        pub start: usize,
        /// The most items of a page.
        pub size: usize,
        /// The cursor of the page before this one. `null`: this is the first page.
        pub previous_cursor: Option<String>,
        /// The cursor of the next page. `null`: this is the last page.
        pub next_cursor: Option<String>,
    }

    /// One page of a list that gets new items at its start. It starts after an item and not at a number, so a new item
    /// moves nothing, and the list has no total. A client sends a cursor back as it got it.
    #[derive(JsonSchema)]
    pub struct PageAfter<T> {
        /// The items of this page. A list with no items is `[]`.
        pub items: Vec<T>,
        /// The cursor of the page before this one. `null`: this is the first page.
        pub previous_cursor: Option<String>,
        /// The cursor of the next page. `null`: this is the last page.
        pub next_cursor: Option<String>,
    }

    // The top bar.
    /// What the top bar of a page shows.
    pub struct TopBarData {
        /// The way up of the page, or null. It is never `/`: the mark of aula opens that on each page.
        pub up: Option<TopBarUp>,
        /// The draft that a person can review from the page of a video or of a build, or null.
        pub draft: Option<TopBarDraft>,
        /// The email of the signed-in person, or null.
        pub user: Option<String>,
        /// The rights of the signed-in person. A page shows a control only to a person with its right.
        pub rights: Vec<Right>,
        /// Whether the menu of the profile has the link to the Install Admin Panel: the person is an install admin.
        pub install_admin: bool,
        /// Whether the signed-in person sees the code of the videos: off by default.
        pub code_mode: bool,
        /// The language of the texts of the page: that of the signed-in person, or that of the browser.
        pub language: NarrationLanguage,
        /// Whether the page is of an archived project: it has no New issue, no New comment, no Answer and no Settings.
        pub archived: bool,
        pub about: TopBarAbout,
        /// The link to sign in. The bar shows it when there is no user.
        pub sign_in: String,
    }
    /// The way up of a page: its place in the app, which is the same from wherever a person came.
    pub struct TopBarUp {
        /// The name of the project; null for the list of the projects.
        pub project: Option<String>,
        /// The project, its tab that has the page, or the list.
        pub href: String,
        /// The nearest level, when the page is not directly below the project.
        pub level: Option<TopBarLevel>,
    }
    /// The level between a project and a page.
    pub struct TopBarLevel {
        pub of: LevelOf,
        pub href: String,
    }
    /// What a level is.
    #[serde(tag = "kind")]
    pub enum LevelOf {
        Draft { name: String },
        Version { number: i64 },
        /// The tab History.
        History,
        /// The tab Runs.
        Runs,
    }
    /// The draft of a video: its state, and the link of its page.
    pub struct TopBarDraft {
        pub state: DraftState,
        pub href: String,
        /// The revision of the page.
        pub revision: ShownRevision,
    }
    /// The revision that a page of the videos of a draft shows.
    pub struct ShownRevision {
        pub number: i64,
        /// The number of the newest revision of the draft.
        pub newest: i64,
        /// The state of the videos of the newest revision. Null: their build did not start.
        pub state: Option<RunState>,
        /// The newest revision after this one whose videos are ready. Null: there is none.
        pub ready: Option<ReadyRevision>,
    }
    /// A newer revision whose videos are ready.
    pub struct ReadyRevision {
        pub number: i64,
        /// The same video in it, or the page of the draft when it does not have it.
        pub link: String,
    }
    /// A revision of a draft: one push to it.
    pub struct Revision {
        /// 1 is the first. It never changes.
        pub number: i64,
        /// The first line of the message of its newest commit.
        pub subject: String,
        /// The email of the person who pushed it.
        pub author: String,
        /// The time of the push (ISO 8601).
        pub time: String,
        /// Null when its build did not start.
        pub check: Option<Check>,
        /// The link of its first video. Null: its videos are not ready.
        pub video: Option<String>,
        /// Its newest commit. Null with code mode off.
        pub commit: Option<String>,
    }
    /// The app of the bar, for the About dialog of the profile menu.
    pub struct TopBarAbout {
        pub name: &'static str,
        pub version: String,
        pub commit: TopBarCommit,
    }
    /// The commit that an app was built from: its full hash and its link.
    pub struct TopBarCommit {
        pub hash: String,
        pub href: String,
    }

    /// The build that says if a commit is good: its newest build that passed, or else its newest one. A build
    /// whose cause is the install (its run stopped, or it passed its deadline) is stopped: retry it.
    pub struct Check {
        pub state: RunState,
        /// Null on a page that is not of code mode, with code mode off.
        pub detail: Option<CheckDetail>,
    }
    /// What only code mode shows of the build of a commit.
    pub struct CheckDetail {
        /// The number of the run of the build.
        pub run: i64,
        /// As in `RunRow`.
        pub place: Option<i64>,
        /// The number of the warnings of the build.
        pub warning_count: i64,
        /// The step that ended the build, or null when it runs or passed, or when no step started.
        pub step: Option<String>,
    }
    /// A video of a build: its folder, the title and the chapter count of its bundle, its length, its link,
    /// and the URL of its thumbnail.
    pub struct Video {
        /// Its `localId`.
        pub local_id: String,
        pub title: String,
        pub chapters: usize,
        /// Its length, with its intro and its first narrator.
        pub seconds: f64,
        pub link: String,
        pub still: String,
    }
    /// A published video.
    pub struct PublishedVideo {
        #[serde(flatten)]
        pub video: Video,
        /// The number of its open issues whose paragraph is not in the video.
        pub lost_issues: usize,
    }
    /// A playlist of a project, and its published videos.
    pub struct Playlist {
        pub title: String,
        pub videos: Vec<PublishedVideo>,
    }
    /// A project on the front page: its main address, its name, and its published playlists with their
    /// videos.
    pub struct ProjectRow {
        /// The address of the organization.
        pub org: String,
        pub address: String,
        /// The name of the project: what people read.
        pub name: String,
        /// Who can watch its published videos.
        pub visibility: Visibility,
        /// Who archived it. Null: it is not archived. Only an organization admin gets an archived project, after the others.
        pub archived: Option<DoneBy>,
        /// The number of the drafts that are open.
        pub open_drafts: usize,
        /// The number of its open issues.
        pub open_issues: usize,
        /// Its published playlists, in the order of its site.
        pub playlists: Vec<Playlist>,
    }
    /// A line of the log of a run.
    pub struct LogLine {
        /// Its time, in milliseconds since 1970-01-01 UTC.
        pub at: i64,
        /// The step that ran: `npm ci`.
        pub step: String,
        /// Its text, which the code of a video can write: it is never HTML. Null: the step started.
        pub text: Option<String>,
        /// What it says of a problem. Null: it is a normal line.
        pub level: Option<LogLevel>,
    }
    /// The problem that a line of a log says.
    #[derive(Copy, Debug, PartialEq)]
    pub enum LogLevel {
        Error,
        Warning,
    }
    /// The answer of `RUN_LOG`, with `?after=<next>`: the lines after those that the page has.
    pub struct RunLog {
        pub lines: Vec<LogLine>,
        /// The number of the last line. The page sends it back as it got it.
        pub next: i64,
        /// The time of the end of the run, or of this answer while it runs. In milliseconds, as `at`.
        pub until: i64,
    }
    /// An MP4 file that a person asked for, or their agent.
    pub struct DownloadRow {
        /// The number of the download.
        pub id: i64,
        /// The number of its newest run. The state is of it.
        pub run: i64,
        /// The title of the video.
        pub title: String,
        /// The page of the video, in its version or in its revision of the draft.
        pub link: String,
        /// `v12`, or the name of the draft.
        pub version: String,
        /// What the person chose.
        pub options: FileOptions,
        /// The email of the person.
        pub person: String,
        pub platform: Platform,
        /// ISO 8601.
        pub asked_at: String,
        pub state: DownloadState,
    }
    /// The state of a download: that of its newest run, or that of its file when the run passed.
    #[serde(tag = "kind", rename_all_fields = "camelCase")]
    pub enum DownloadState {
        /// The run did not pass. `place` and `percent` are those of `RunRow`.
        Run { state: RunState, place: Option<i64>, percent: Option<i64> },
        /// The file is at `href` until the time `until` (ISO 8601).
        Ready { size: FileSize, until: String, href: String },
        /// The file is not there any more.
        Expired,
    }
    /// What a run makes, with what a person reads of it.
    #[serde(tag = "kind")]
    pub enum RunMakes {
        /// The build of a commit. `subject` is the first line of the message of the commit.
        Build { subject: String },
        Download(FileOf),
    }
    /// A run in a list.
    pub struct RunRow {
        /// The address of the organization.
        pub org: String,
        /// The number of the run.
        pub run: i64,
        /// The main address of the project.
        pub address: String,
        /// The name of the project: what people read.
        pub project_name: String,
        pub makes: RunMakes,
        /// The number of its build or of its download.
        pub id: i64,
        /// The page of the commit of its build, or the tab Downloads with its download.
        pub href: String,
        /// The branch of its commit.
        pub branch: String,
        pub state: RunState,
        /// The place in the queue of a run that waits: 1 for the next one that starts. Null: it does not wait.
        pub place: Option<i64>,
        /// How much of the work is done, for a run that runs. Null: the run does not say it.
        pub percent: Option<i64>,
        /// The step that runs, or the last one.
        pub step: Option<String>,
        /// Why it did not pass.
        pub why: Option<NotPassed>,
        /// The number of its warnings.
        pub warning_count: i64,
        /// The email of the person who asked for it.
        pub person: String,
        pub platform: Platform,
        /// How long it ran, or runs or waits until now, in milliseconds. Null: it ended and did not run.
        pub milliseconds: Option<i64>,
        pub created_at: String,
    }
    /// The runs that are not ended.
    pub struct RunQueue {
        /// How many runs of all the projects run at the moment.
        pub running: usize,
        /// Those that run, then those that wait, in the order in which they start.
        pub runs: Vec<QueuedRun>,
    }
    /// A run of the queue.
    #[serde(tag = "kind")]
    pub enum QueuedRun {
        Shown { run: Box<RunRow> },
        /// The person cannot see the project of the run.
        Hidden { state: RunState, place: Option<i64>, milliseconds: Option<i64> },
    }
    /// One run.
    pub struct RunDetail {
        #[serde(flatten)]
        pub row: RunRow,
        /// The errors that it found, or one error with the text of the step `step`. Empty while it is not ended, and when it
        /// passed.
        pub errors: Vec<Finding>,
        /// The email of the person who stopped it. Null: no person did.
        pub stopped_by: Option<String>,
        /// The link of its [`RunLog`]: `RUN_LOG`.
        pub log: String,
        /// The link of the whole log as plain text: `RAW_RUN_LOG`.
        pub raw_log: String,
    }
    /// The warnings of a run on its page.
    pub struct ShownWarnings {
        /// The number of the warnings for each video and rule, most first.
        pub groups: Vec<WarningCount>,
        /// A page of the open group. Null: no group is open.
        pub page: Option<PageOf<Finding>>,
    }
    /// The number of the warnings of a build that have this video and this rule.
    #[derive(JsonSchema)]
    pub struct WarningCount {
        /// The `localId` of the video. `null`: the warnings are of the project.
        pub video: Option<String>,
        /// The name of the rule.
        pub rule: Option<String>,
        pub count: usize,
    }

    // Why the server refuses a form. A field that is there is an error of that field.
    /// Why the server refused the name or the address of a project or of an organization.
    pub struct NameErrors {
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional = nullable)]
        pub name: Option<NameRefusal>,
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional = nullable)]
        pub address: Option<AddressRefusal>,
    }
    /// Why a text is no name.
    #[serde(tag = "code")]
    pub enum NameRefusal {
        Empty,
    }
    /// Why an address is refused. The page has the text of each code.
    #[serde(tag = "code")]
    pub enum AddressRefusal {
        /// It has a wrong character or a wrong length.
        Wrong,
        /// It has capital letters.
        Capitals {
            /// The same address in lower case, which is correct.
            lower: String,
        },
        /// A path of the app has it.
        OfApp { address: String },
        /// Another project or another organization has it.
        Taken,
        /// An archived project has it.
        TakenByArchived,
    }
    /// The answer of `KNOWN_EMAILS`, with `?q=<text>`: the emails that have the words of the text, in their order. The first ones
    /// only.
    pub struct KnownEmails {
        pub emails: Vec<String>,
    }
    /// Why the server did not add a person.
    pub struct AddMemberErrors {
        pub email: Refusal,
    }
    /// Why the server refused the settings of the install: what is wrong in each wrong field.
    pub struct InstallSettingsErrors(pub BTreeMap<InstallSetting, WrongSetting>);
    /// What a field of the settings wants, when its value is wrong.
    pub enum WrongSetting {
        /// A whole number from 1 to 1,000,000.
        Count,
        /// An amount from 0.01 to 1,000,000.
        Dollars,
        /// One or more ways to connect an agent, each of them one time.
        Setups,
    }
    /// Why the server refused the text of an issue, of its close, of a comment or of an answer.
    pub struct TextErrors {
        pub text: Refusal,
    }

    // What a commit changes.
    /// What a change does to a video, a chapter or a paragraph.
    #[derive(Copy, Debug, PartialEq, Eq)]
    pub enum ChangeState {
        /// It is the same in the two snapshots.
        Same,
        /// It is in the two snapshots, and it is not the same.
        Changed,
        /// It is only in the new snapshot.
        Added,
        /// It is only in the old snapshot.
        Removed,
    }
    /// What is not the same in a changed chapter.
    #[derive(Copy, Debug, PartialEq, Eq)]
    pub enum ChapterPart {
        /// Its heading.
        Heading,
        /// The words of its narration.
        Narration,
        /// What it shows, without the number and the heading of the default card.
        Picture,
        /// Only something that no other part has: a pause, the time of a clip, or a pronunciation.
        Timing,
        /// Only the text of a `show` or of an `embed`, which a viewer does not see.
        MoveText,
    }
    /// Some words of the old or of the new text of a paragraph.
    #[derive(Debug, PartialEq, Eq, JsonSchema)]
    pub struct ChangeSpan {
        /// The words, with their spaces.
        pub text: String,
        /// The other text of a changed paragraph does not have these words. An added and a removed paragraph have no other text:
        /// `false`.
        pub changed: bool,
    }
    /// The old or the new text of a paragraph.
    pub struct ChangeText {
        /// Its start in its own video, with the first narrator of the video, as each time of a change.
        pub seconds: f64,
        pub text: Vec<ChangeSpan>,
    }
    /// One paragraph of narration in a change.
    pub struct ParagraphChange {
        pub state: ChangeState,
        /// The text in the base. An added paragraph has none.
        pub before: Option<ChangeText>,
        /// The text in this version. A removed paragraph has none.
        pub after: Option<ChangeText>,
        /// The link that plays the video of this version from this paragraph. A removed paragraph has none.
        pub link: Option<String>,
    }
    /// What a version changes in a chapter.
    pub struct ChapterChange {
        pub id: String,
        /// Its number in the video of this version, or in that of the base for a removed chapter. The intro is 0.
        pub number: usize,
        pub heading: String,
        /// The heading in the base, when it is another one.
        pub old_heading: Option<String>,
        pub state: ChangeState,
        /// What is not the same. Only a changed chapter has some, and it has one or more.
        pub parts: Vec<ChapterPart>,
        pub paragraphs: Vec<ParagraphChange>,
        /// Both hashes are null with code mode off.
        pub fingerprint: BeforeAfter,
        /// The link that plays the video of this version from the start of the chapter. An unchanged and a
        /// removed chapter have none.
        pub link: Option<String>,
    }
    /// A text or a hash before a change and after it.
    pub struct BeforeAfter {
        pub before: Option<String>,
        pub after: Option<String>,
    }
    /// What a version changes in a video. `link` plays this version (the base for a removed
    /// video). `href` is the page of the diff of this video.
    pub struct VideoChange {
        /// The `localId` in this version (in the base for a removed video).
        pub local_id: String,
        pub link_id: String,
        pub title: String,
        pub state: ChangeState,
        pub seconds: f64,
        /// What is not the same besides its chapters. Only a changed video has some. It has none when only chapters
        /// are not the same.
        pub parts: Vec<PartChange>,
        pub link: Option<String>,
        pub href: Option<String>,
        pub chapters: Vec<ChapterChange>,
    }
    /// A part of a video that is not the same. A narrator, a playlist and a `localId` have the old and the new text.
    pub struct PartChange {
        pub part: ChangedVideoPart,
        #[serde(flatten)]
        pub sides: BeforeAfter,
    }
    /// A part of a video besides its chapters. Its title is the heading of its intro.
    pub enum ChangedVideoPart {
        Description,
        Narrator,
        Voices,
        Thumbnail,
        Music,
        Captions,
        Playlist,
        LocalId,
        ChapterOrder,
        /// Another setting: the language, the notice, or one that the build did not tell apart.
        Settings,
    }
    /// What a version changes in the project besides its videos.
    pub struct ProjectChange {
        /// The description of the project, when it is another one.
        pub description: Option<BeforeAfter>,
        /// The playlists that the two versions have are in another order.
        pub playlist_order: bool,
        /// Each playlist that is not the same: the added ones, the removed ones, then the changed ones.
        pub playlists: Vec<PlaylistChange>,
    }
    /// What a version changes in a playlist.
    pub struct PlaylistChange {
        pub id: String,
        pub title: String,
        pub state: ChangeState,
        /// What is not the same. Only a changed playlist has some, and it has one or more.
        pub parts: Vec<PlaylistPartChange>,
    }
    /// A part of a playlist that is not the same, with its old and its new text when it has one.
    pub struct PlaylistPartChange {
        pub part: PlaylistPart,
        #[serde(flatten)]
        pub sides: BeforeAfter,
    }
    /// A part of a playlist.
    pub enum PlaylistPart { Title, Description, VideoOrder }
    /// What the changes of a commit are from. The code of the base is known before a build passes.
    #[serde(tag = "kind")]
    pub enum Base {
        /// Nothing: the commit is the first version, or the project has no version.
        First,
        /// Nothing: the project has a version, and the history of the commit has none.
        None,
        /// This version: its number, and its commit of main.
        Version { number: i64, commit: String },
    }
    /// What a version changes from its base. `videos` has each video: the added ones, the
    /// removed ones, the changed ones, then the ones that are the same. With no base to compare with, it is empty. `many` is
    /// true when the changed videos start closed: they have more than 10 chapters after the intro that are not the same.
    pub struct Changes {
        pub many: bool,
        pub videos: Vec<VideoChange>,
        /// Null when the project is the same, and in the first version.
        pub project: Option<ProjectChange>,
    }
    /// The Info dialog of a page: what made its videos. The version of the app is in `TopBarAbout`.
    pub struct Info {
        /// The version of aula that made the videos.
        pub aula: String,
        /// The voices, one item for the videos that have the same ones.
        pub voices: Vec<InfoVoices>,
    }
    /// The voices of some videos of a build.
    pub struct InfoVoices {
        /// The titles of the videos.
        pub videos: Vec<String>,
        /// The id of the initial narrator.
        pub narrator: String,
        /// The ids of the other voices that have audio.
        pub others: Vec<String>,
    }

    /// A draft of a project: its name, its id (the branch), its state, its check, and the person and the time of its
    /// newest push.
    pub struct BranchRow {
        /// The main address of the project.
        pub address: String,
        /// The name of the project: what people read.
        pub project_name: String,
        /// The name of the draft: what people read, and the title that Publish gives the version.
        pub name: String,
        /// The branch of git: the id of the draft.
        pub branch: String,
        pub state: DraftState,
        /// The number of its newest revision.
        pub revision: i64,
        /// Null when the build of the newest revision did not start.
        pub check: Option<Check>,
        /// The email of the person who pushed the newest commit.
        pub author: String,
        /// ISO 8601.
        pub time: String,
    }
    /// One commit of a branch's history, with the state of its build.
    pub struct CommitRow {
        pub hash: String,
        /// The first line of its message.
        pub subject: String,
        /// The email of the person who pushed it, or who published it when it is a version.
        pub author: String,
        pub time: String,
        /// Null when the commit has no build.
        pub check: Option<Check>,
    }
    /// One commit, the link of its first video when its build passed, and its build.
    pub struct CommitDetail {
        #[serde(flatten)]
        pub commit: CommitRow,
        /// The other lines of its message.
        pub body: String,
        /// The id of its first parent. Null: it is the first commit of the repository.
        pub parent: Option<String>,
        /// The link of its first video. Null: it has no build that passed.
        pub video: Option<String>,
        /// Null when the commit has no build.
        pub build: Option<CommitBuild>,
    }
    /// The build of a commit, on the page of the commit.
    pub struct CommitBuild {
        /// The number of the build.
        pub id: i64,
        /// Its runs, newest first.
        pub runs: Vec<RunRow>,
        /// Whether a person can retry it.
        pub retryable: bool,
        /// The new speech of its runs. Null: there is none, and it cost nothing.
        pub new_speech: Option<NewSpeech>,
    }
    /// What the speech servers spoke for the runs of a build. Another build, or a narration URL, paid for the other sentences.
    pub struct NewSpeech {
        pub sentences: i64,
        /// Its cost for a person, `$0.05`, with that of the sentences that failed.
        pub cost: String,
    }
    /// A published version: the number of the commit of main (1 is the first), the draft and the
    /// draft commit that was built and reviewed (`source`), who published it, the time of the commit (ISO 8601), and the
    /// commit of main.
    pub struct PublishedVersion {
        pub number: i64,
        pub draft: String,
        pub source: String,
        pub published_by: String,
        pub date: String,
        pub commit: String,
    }
    /// A version in the History tab.
    pub struct VersionRow {
        #[serde(flatten)]
        pub version: PublishedVersion,
        /// The name of the draft that the version published.
        pub draft_name: String,
        /// What it changes from the version before it. Null: it is the first one.
        pub changes: Option<ChangeCounts>,
    }
    /// A place in the code of a project: a folder or a file, at a ref.
    pub struct CodeLocation {
        /// The main address of the project.
        pub repo: String,
        pub r#ref: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub path: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub file: Option<String>,
    }
    /// A video of one passed build, as the Videos tab of a draft or a version shows it: its title, the
    /// link that plays it, the URL of its thumbnail, its length in seconds with its intro and its
    /// first narrator, and its chapters.
    pub struct TabVideo {
        pub local_id: String,
        pub link_id: String,
        pub title: String,
        pub link: String,
        pub still: String,
        pub seconds: f64,
        pub chapters: Vec<TabChapter>,
    }
    /// A chapter of a `TabVideo`: its heading, its start in seconds with the first narrator, and the link that plays the video from that start.
    pub struct TabChapter {
        pub id: String,
        /// Its number in the video. The intro is 0.
        pub number: usize,
        pub heading: String,
        pub start: f64,
        pub link: String,
    }
    /// The videos of one passed build, and its commit. On the page of a draft, it is the build of its newest revision that is
    /// ready.
    pub struct TabVideos {
        pub commit: String,
        pub videos: Vec<TabVideo>,
    }

    // The issues on the videos.
    /// An issue on a video.
    #[derive(JsonSchema)]
    pub struct Issue {
        /// The id: a UUID. Code mode shows its first 8 characters.
        pub id: String,
        /// The linkId of the video in aula.json: the same video in each version and draft, also with a new localId.
        pub link_id: String,
        /// The id of the chapter that had the paragraph when the person wrote the issue.
        pub chapter: String,
        /// The paragraph that the narrator said when the person wrote the issue.
        pub paragraph: String,
        /// What the person wrote.
        pub text: String,
        /// The person who wrote it, or the person whose agent wrote it.
        pub person: String,
        pub platform: Platform,
        /// The time of the issue (ISO 8601).
        pub time: String,
    }
    /// An issue, and its place in one version of the video.
    #[derive(JsonSchema)]
    pub struct OpenIssue {
        #[serde(flatten)]
        pub issue: Issue,
        /// Where the version says the paragraph. `null`: the paragraph is not in the version.
        pub place: Option<IssuePlace>,
    }
    /// The place of a paragraph in a video.
    #[derive(JsonSchema)]
    pub struct IssuePlace {
        /// The id of the chapter.
        pub chapter: String,
        /// The number of the paragraph in the chapter. The first is 1.
        pub number: usize,
        /// Its time in the video with the voice `narrator` of the call, or with the first narrator of the video.
        /// `null`: the build has no times for this voice.
        pub seconds: Option<f64>,
    }
    /// The closed issues of a video that the search keeps. The page has the number, and the rows come when a person asks for them.
    pub struct ClosedIssues {
        pub count: usize,
        /// The newest close is first. Null: nobody asked for them.
        pub page: Option<PageOf<ClosedIssue>>,
    }
    /// A closed issue on a published video.
    pub struct ClosedIssue {
        #[serde(flatten)]
        pub issue: OpenIssue,
        pub answer: IssueAnswer,
        /// The time of the close (ISO 8601).
        pub closed: String,
    }
    /// How an issue closed.
    #[serde(tag = "kind")]
    pub enum IssueAnswer {
        /// The person with the email `person` closed it, and wrote why.
        Person { person: String, text: String },
        /// The publish of a draft closed it. `version` is the number of the version that the draft is.
        Draft { branch: String, name: String, version: i64 },
    }
    /// A row of the list of the issues of a project, or of all the projects.
    pub struct ListedIssue {
        #[serde(flatten)]
        pub issue: Issue,
        /// The main address of the project.
        pub address: String,
        /// The name of the project: what people read.
        pub project_name: String,
        /// The title of its video. When the published version does not have the video: its title when the person wrote the newest
        /// issue on it.
        pub title: String,
        pub at: IssueAt,
        pub state: IssueState,
    }
    /// Where the published version says the sentence of an issue.
    #[serde(tag = "kind")]
    pub enum IssueAt {
        /// `link` plays the published video from the sentence. `seconds` is its time with the first narrator.
        Sentence { link: String, seconds: Option<f64> },
        /// The video does not say the sentence any more.
        NoSentence,
        /// The published version does not have the video.
        NoVideo,
    }
    /// Whether an issue is open.
    #[serde(tag = "kind")]
    pub enum IssueState {
        /// `drafts` are the open drafts whose publish closes it.
        Open { drafts: Vec<ClosingDraft> },
        /// `time` is the time of the close (ISO 8601).
        Closed { answer: IssueAnswer, time: String },
    }
    /// A draft that has an issue in its list.
    pub struct ClosingDraft {
        pub branch: String,
        pub name: String,
    }
    /// An issue on a published video that the publish of a draft closes or closed.
    pub struct DraftIssue {
        #[serde(flatten)]
        pub issue: Issue,
        /// The title of its video.
        pub title: String,
        /// Null: the draft has no build that passed, or the paragraph is of another version of the video.
        pub says: Option<DraftSays>,
    }
    /// What a revision of a draft says in the place of the paragraph of an issue or of a comment. `chapter` and `number` are the
    /// place of the paragraph in the revision, and `link` plays the revision from there. `seconds` is its time with the voice
    /// `narrator` of the call, or with the first narrator of the video. It is null when the build has no times for this voice.
    #[derive(JsonSchema)]
    #[serde(tag = "kind")]
    pub enum DraftSays {
        /// The same paragraph.
        Same { chapter: String, number: usize, seconds: Option<f64>, link: String },
        /// Another paragraph. `before` is the paragraph of the issue or of the comment, and `after` is the one that is there now:
        /// each has its text in parts, and the words that the other one does not have are `changed`.
        Changed {
            before: Vec<ChangeSpan>,
            after: Vec<ChangeSpan>,
            chapter: String,
            number: usize,
            seconds: Option<f64>,
            link: String,
        },
        /// Nothing.
        Gone,
    }
    /// A paragraph of the narration of a video.
    pub struct VideoParagraph {
        /// The id of its chapter.
        pub chapter: String,
        /// The number of its chapter. The intro is 0.
        pub chapter_number: usize,
        /// The title of its chapter.
        pub title: String,
        /// Its number in the chapter. The first is 1.
        pub number: usize,
        /// Its time in the video with each of its prebuilt voices, by the id of the voice.
        pub starts: BTreeMap<String, f64>,
        pub text: String,
    }

    // The comments on the drafts.
    /// A comment on a draft, with its answers.
    #[derive(JsonSchema)]
    pub struct Comment {
        /// The id: a UUID. Code mode shows its first 8 characters.
        pub id: String,
        /// An open comment stops the publish of the draft.
        pub open: bool,
        /// What the person wrote.
        pub text: String,
        /// The person who wrote it, or the person whose agent wrote it.
        pub person: String,
        pub platform: Platform,
        /// The time of the comment (ISO 8601).
        pub time: String,
        /// The number of the revision that the person watched.
        pub revision: i64,
        /// The sentence that the comment is on. Null: the comment is on the whole draft.
        pub place: Option<CommentPlace>,
        /// The answers, the oldest first.
        pub answers: Vec<CommentAnswer>,
    }
    /// The sentence of a comment.
    #[derive(JsonSchema)]
    pub struct CommentPlace {
        /// The linkId of the video in aula.json: the same video in each revision, also with a new localId.
        pub link_id: String,
        /// The title of the video in `revision`.
        pub title: String,
        /// The id of the chapter of the sentence in `revision`.
        pub chapter: String,
        /// The number of the sentence in the chapter, in `revision`. The first is 1.
        pub number: usize,
        /// The sentence that the narrator said in `revision`.
        pub paragraph: String,
        /// What the newest revision that is ready says there. On the page of a video: what the revision of the page says. Null: no
        /// revision is ready.
        pub says: Option<RevisionSays>,
    }
    /// What a revision says in the place of the sentence of a comment.
    #[derive(JsonSchema)]
    pub struct RevisionSays {
        /// The number of the revision.
        pub revision: i64,
        #[serde(flatten)]
        pub says: DraftSays,
    }
    /// An answer to a comment, or why a person or an agent closed it or opened it again.
    #[derive(JsonSchema)]
    pub struct CommentAnswer {
        /// The person, or the person whose agent wrote it.
        pub person: String,
        pub platform: Platform,
        /// ISO 8601.
        pub time: String,
        pub text: String,
        /// What it did to the comment. Null: it is only an answer.
        pub did: Option<CommentChange>,
        /// The number of the revision that did what the comment asks: an agent closed it with its commit. Null: a person closed
        /// it, or it did not close.
        pub revision: Option<i64>,
    }
    /// What an answer does to its comment.
    #[derive(Copy, Deserialize, JsonSchema)]
    pub enum CommentChange { Close, Open }

    // The cards of the videos in a chat.
    /// The `structuredContent` of the tool `show`: a card for each link.
    pub struct Shown {
        pub cards: Vec<ChatCard>,
    }
    /// The `structuredContent` of the tool `watch`: the state of the build of a link. `player` is the URL of
    /// the page of the lite player, `start` what it plays, and `still` the URL of the picture of the video.
    #[serde(tag = "state")]
    pub enum Watched {
        Ready { player: String, start: Box<Start>, still: String, paragraphs: Vec<VideoParagraph> },
        Loading,
        Error,
    }
    /// The draft of a card.
    pub struct CardDraft {
        /// The name that people read.
        pub name: String,
        pub state: DraftState,
        /// The number of the revision of the video.
        pub revision: i64,
        /// The number of the newest revision of the draft.
        pub newest: i64,
        /// The number of the newest revision after it whose videos are ready, or null.
        pub ready: Option<i64>,
    }
    /// The card of a video: of a commit, or of the published video.
    #[serde(tag = "kind", rename_all_fields = "camelCase")]
    pub enum ChatCard {
        Commit {
            /// The page of the video in the web app: the button opens it.
            link: String,
            title: String,
            /// The main address of the project.
            address: String,
            /// The name of the project: what people read.
            project_name: String,
            /// The draft of the commit, or null.
            draft: Option<CardDraft>,
            /// The number of the version that the commit is, or null.
            version: Option<i64>,
        },
        Main {
            /// The page of the video in the web app: the button opens it.
            link: String,
            title: String,
            /// The main address of the project.
            address: String,
            /// The name of the project: what people read.
            project_name: String,
        },
    }

    // The props of the pages.
    /// The numbers in the tabs of the home pages: what is open in the projects of the organization that are not archived.
    #[derive(Copy, Default)]
    pub struct OpenItems {
        pub drafts: usize,
        pub issues: usize,
    }
    /// The page of the published videos of each project.
    pub struct VideosProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        /// The URL of the organization, for the address of a new project.
        pub app: String,
        /// The URL of the MCP server of the app, which a person gives to the agent.
        pub connector: String,
        /// The ways to connect an agent that the page shows, in this order. It has one or more.
        pub agent_setups: Vec<AgentSetup>,
        pub projects: Vec<ProjectRow>,
    }
    /// The home page of a person with no sign-in, when no listed project has a published video. It says nothing of
    /// what the install has.
    pub struct WelcomeProps {
        /// The link of the button **Sign in**.
        pub sign_in: String,
        /// The language of the browser.
        pub language: NarrationLanguage,
    }
    /// The head of each tab of a project.
    pub struct ProjectHead {
        /// The address of the organization.
        pub org: String,
        /// The main address of the project.
        pub address: String,
        /// The name of the project: what people read.
        pub name: String,
        pub visibility: Visibility,
        /// Who set the visibility. Null: nobody changed it.
        pub visibility_set: Option<DoneBy>,
        /// Who archived the project. Null: it is not archived.
        pub archived: Option<DoneBy>,
        /// The link of the page of the project. Null when the project is not listed.
        pub share: Option<Share>,
        /// What is published.
        pub counts: ProjectCounts,
        /// The number of the drafts that are open.
        pub open_drafts: usize,
        /// The number of the issues that are open.
        pub open_issues: usize,
    }
    /// The number of the published playlists and videos of a project.
    pub struct ProjectCounts {
        pub playlists: usize,
        pub videos: usize,
    }
    /// The page of a project.
    pub struct ProjectProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ProjectHead,
        /// The URL of the MCP server of the app, which a person gives to the agent.
        pub connector: String,
        /// The ways to connect an agent that the page shows, in this order. It has one or more.
        pub agent_setups: Vec<AgentSetup>,
        pub playlists: Vec<Playlist>,
        /// The hosts whose copy of the repository is not up to date, because the last push to it failed.
        pub failed_copies: Vec<CopyHost>,
    }
    /// The Issues tab of a project: the issues of all its videos. `project` has the number of the open ones.
    pub struct IssuesProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ProjectHead,
        /// The number of the open issues that the search keeps.
        pub open: usize,
        /// The number of the closed issues that the search keeps.
        pub closed: usize,
        /// The newest first: the open ones by the time of the issue, the closed ones by the time of the close.
        pub issues: PageOf<ListedIssue>,
    }
    /// The issues of all the projects: the open ones, the newest first.
    pub struct OrgIssuesProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        pub issues: PageOf<ListedIssue>,
    }
    /// The drafts of all the projects: the open ones, the one with the newest push first.
    pub struct OrgDraftsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        pub branches: Vec<BranchRow>,
    }
    /// The Drafts tab of a project: every draft, newest first.
    pub struct BranchesProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ProjectHead,
        pub branches: Vec<BranchRow>,
    }
    /// The page of a draft.
    pub struct BranchProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        pub address: String,
        /// The name of the draft: what people read, and the title that Publish gives the version.
        pub name: String,
        /// The branch of git: the id of the draft.
        pub branch: String,
        /// The commit of the newest revision.
        pub commit: String,
        pub newest: Revision,
        /// The other revisions, newest first.
        pub older: Vec<Revision>,
        /// The number of the revision of `current`.
        pub shown: Option<i64>,
        /// The commit of the revision that a new comment on the page is about: `shown`, or the newest one when no revision is
        /// ready.
        pub comment_commit: String,
        pub state: DraftState,
        /// Who closed the draft. Null: it is not closed.
        pub closed: Option<DoneBy>,
        /// The version that the draft is, or null when it is not published.
        pub version: Option<i64>,
        /// The run that Retry takes, when a new run can make the videos. Null: Retry has no use.
        pub retry: Option<i64>,
        /// The person who pushed `newest` must sign in before the server starts its build.
        pub needs_person: bool,
        /// The errors of the build of `newest`, as `errors` of [`RunDetail`]. Empty with code mode off.
        pub build_errors: Vec<Finding>,
        /// The runs of the builds of `commits`, newest first. Empty with code mode off.
        pub runs: Vec<RunRow>,
        /// The newest commits that Publish squashes or squashed, newest first. Empty with code mode off.
        pub commits: Vec<CommitRow>,
        /// The number of all the commits that Publish squashes or squashed. 0 with code mode off.
        pub commit_count: usize,
        /// The videos of the newest revision that is ready, or null when none is.
        pub current: Option<TabVideos>,
        /// Null until the build passes.
        pub changes: Option<Changes>,
        pub base: Base,
        /// The changes of the code from the base. Null with code mode off, and with no base.
        pub code_changes: Option<CodeChanges>,
        /// The issues that the publish of the draft closes or closed, in the order of the videos of the project.
        pub issues: Vec<DraftIssue>,
        /// All the comments on the draft, the oldest first. An open one stops Publish.
        pub comments: Vec<Comment>,
        /// Why nobody can publish the draft now: Publish is disabled then. Null: a person can publish it.
        pub not_publishable: Option<DraftRefusal>,
        /// The action that was refused, or null.
        pub refused: Option<RefusedAction>,
        /// Null when no build has videos to show.
        pub info: Option<Info>,
    }
    /// An action on a draft that was refused, and why.
    pub struct RefusedAction {
        pub action: DraftAction,
        pub why: DraftRefusal,
    }
    /// What a person does with a draft.
    pub enum DraftAction {
        Publish,
        Close,
    }
    /// The commits of a branch of a project, newest first.
    pub struct CommitsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        pub address: String,
        /// The name of the project: what people read.
        pub project_name: String,
        /// The name of the draft, or `main`.
        pub name: String,
        /// The branch of git: the id of the draft, or `main`.
        pub branch: String,
        pub commits: PageOf<CommitRow>,
    }
    /// The page of one commit.
    pub struct CommitProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        pub address: String,
        /// The name of the draft of the page, or `main`.
        pub name: String,
        /// The branch of the page.
        pub branch: String,
        pub commit: CommitDetail,
        /// The newest commit of the draft, when this one is older.
        pub newest: Option<Squashed>,
        /// Null until the build passes.
        pub changes: Option<Changes>,
        pub base: Base,
        /// The changes of the code from the parent. Null when the browser has them.
        pub code_changes: Option<CodeChanges>,
        /// Null when no build has videos to show.
        pub info: Option<Info>,
    }
    /// The History tab: the versions of main, newest first.
    pub struct HistoryProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ProjectHead,
        pub versions: Vec<VersionRow>,
    }
    /// The Downloads tab: the MP4 files that people asked for, newest first.
    pub struct DownloadsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ProjectHead,
        pub downloads: PageAfter<DownloadRow>,
    }
    /// The Settings tab: what a person changes of the project. `bar.rights` says what they can change.
    pub struct ProjectSettingsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ProjectHead,
        /// The URL of the organization, for the address of the project.
        pub app: String,
        /// The copies of the repository on GitHub and GitLab, at most one on each. Null: the person cannot change them.
        pub copies: Option<Vec<ProjectCopy>>,
    }
    /// A copy of the repository of a project on GitHub or GitLab.
    pub struct ProjectCopy {
        pub host: CopyHost,
        /// The name of the repository on the host: `acme/finance`.
        pub repository: String,
        /// The page of the repository on the host.
        pub page: String,
        /// The page of the host where a person adds `public_key`.
        pub key_page: String,
        pub public_key: String,
        pub state: CopyState,
        /// Whether the host got all one time or more. Until then, the page shows the steps.
        pub has_passed: bool,
    }
    /// What a copy has.
    #[serde(tag = "kind", rename_all_fields = "camelCase")]
    pub enum CopyState {
        /// Nobody pressed **Copy now** yet.
        New,
        /// A change is not there yet.
        Waits,
        /// The host has all since `time`.
        Copied { time: String },
        /// The last push failed.
        Failed {
            time: String,
            /// What git wrote.
            output: String,
        },
    }
    /// The page of one version, and what it changed from the version before it.
    pub struct VersionProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        pub address: String,
        pub version: PublishedVersion,
        /// The name of the draft that the version published.
        pub draft_name: String,
        /// Null when the commit has no build.
        pub check: Option<Check>,
        /// The run that Retry takes, when a new run can make the videos. Null: Retry has no use.
        pub retry: Option<i64>,
        /// The newest of the commits that the version squashed, newest first. Empty with code mode off.
        pub commits: Vec<CommitRow>,
        /// The number of all the commits that the version squashed. 0 with code mode off.
        pub commit_count: usize,
        /// The runs of the build of the version, newest first. Empty with code mode off.
        pub runs: Vec<RunRow>,
        /// The videos of the version, or null until its build passes.
        pub current: Option<TabVideos>,
        /// Null until the build passes.
        pub changes: Option<Changes>,
        pub base: Base,
        /// The changes of the code from the base. Null with code mode off, and with no base.
        pub code_changes: Option<CodeChanges>,
        /// Null when no build has videos to show.
        pub info: Option<Info>,
    }
    /// The page of the diff of one video of a draft or of a version.
    pub struct VideoDiffProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub video: VideoChange,
        /// The draft or the version that has it.
        pub from: TopBarLevel,
        pub base: Base,
    }
    /// The code browser of a project.
    pub struct CodeProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ProjectHead,
        /// Null for the published code of a project with nothing published.
        pub location: Option<CodeLocation>,
        /// The branches: the drafts, then `main` when it has a version.
        pub branches: Vec<CodeBranch>,
        /// Null when the ref does not exist, and with no location.
        pub tree: Option<CodeTree>,
        /// The open file, or the README of the open folder. Null for a folder with no README.
        pub file: Option<CodeFile>,
    }
    /// The changes of the code between two commits.
    pub struct CodeChanges {
        /// The changed files, in the order of their paths.
        pub files: Vec<ChangedFile>,
        /// The link of the changed lines of a text file: `CHANGED_LINES`. The page adds the ids of its two objects.
        pub lines: String,
    }
    /// A branch and its head.
    pub struct CodeBranch {
        pub name: String,
        pub commit: String,
    }
    /// The files at a ref.
    pub struct CodeTree {
        /// The path of each file.
        pub paths: Vec<String>,
        /// The entries of the open folder, the folders first. Null when there is no such folder.
        pub folder: Option<Vec<CodeEntry>>,
    }
    /// An entry of a folder.
    pub struct CodeEntry {
        pub name: String,
        pub kind: CodeEntryKind,
    }
    /// What is at the path of a file.
    #[serde(tag = "kind", rename_all_fields = "camelCase")]
    pub enum CodeFile {
        /// `size` is in bytes, and `file_size` is the same size for a person. `url` gives the bytes.
        Text { text: String, size: usize, file_size: FileSize, url: String },
        Binary { size: usize, file_size: FileSize, url: String },
        Folder,
        Missing,
    }
    /// The page of the runs of all the projects.
    pub struct RunsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        pub queue: RunQueue,
        /// The runs that ended, newest first.
        pub runs: PageAfter<RunRow>,
    }
    /// The page of the runs of one project.
    pub struct ProjectRunsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ProjectHead,
        /// Its runs are those of the project.
        pub queue: RunQueue,
        /// The runs that ended, newest first.
        pub runs: PageAfter<RunRow>,
    }
    /// The page of the activity: the actions in all the projects, newest first. For an organization admin, those of the narration
    /// URLs too. It opens with those of the person.
    pub struct ActivityProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        pub activity: PageAfter<ActivityRow>,
    }
    /// One action of a person or an agent, or the same action many times in a row on one day.
    pub struct ActivityRow {
        /// The email of the person.
        pub person: String,
        pub platform: Platform,
        /// What the person or their agent did.
        pub action: Action,
        /// The page of the project, the draft, the video, the build, the download or the run that the action is about. Null when
        /// it has no page now, or when there is no such thing.
        pub href: Option<String>,
        /// How a request for a file ended. Null for each other action, and while it is not known.
        pub outcome: Option<DownloadOutcome>,
        /// The size of the file of `fileDownloaded`. Null for each other action.
        pub file_size: Option<FileSize>,
        /// How many times in a row they did it.
        pub times: usize,
        /// The time of the action, the newest one of many: `2026-12-18T14:05:00.000Z`.
        pub time: String,
    }
    /// How a request for a file ended.
    #[serde(tag = "kind")]
    pub enum DownloadOutcome {
        Made {
            /// How long it took.
            milliseconds: i64,
            /// The size of the file.
            size: FileSize,
        },
        NotMade {
            /// Null with code mode off.
            why: Option<NotPassed>,
        },
    }
    /// Why a run did not pass.
    #[serde(tag = "kind")]
    pub enum NotPassed {
        StoppedBy {
            /// The email of the person.
            person: String,
        },
        Failed {
            /// The first line of its error, in English.
            error: String,
        },
    }
    /// The page Narration: the use of the voices that cost money. A person sees their own use, and an organization admin that of all the
    /// people of the organization.
    pub struct NarrationProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        /// What the signed-in person used in the last hour, the last day and the last week, in all the organizations.
        pub plan: Vec<PlanUse>,
        /// The people that an organization admin can choose. Null: the person is no organization admin.
        pub people: Option<Speakers>,
        /// The last 30 days of UTC, the oldest first.
        pub days: Vec<DayCost>,
        /// The cost of each voice in these days, the highest first. A voice that cost nothing is not here.
        pub voices: Vec<VoiceCost>,
        /// The sentences, newest first.
        pub calls: PageAfter<SpeechCall>,
    }
    /// What a person used of one of their limits in dollars.
    pub struct PlanUse {
        pub period: PlanPeriod,
        pub used: Dollars,
        pub limit: Dollars,
        /// The time when the person can use more: `2026-12-18T14:05:00.000Z`. Null: the limit is not reached.
        pub again: Option<String>,
    }
    /// The people whose use an organization admin can choose.
    pub struct Speakers {
        /// The id of the admin.
        pub me: String,
        /// Each other person who asked for a sentence in the organization, in the order of their emails.
        pub others: Vec<Speaker>,
    }
    /// A person who asked for a sentence.
    pub struct Speaker {
        pub id: String,
        pub email: String,
    }
    /// The cost of one day.
    pub struct DayCost {
        /// The day in UTC: `2026-12-18`.
        pub day: String,
        /// The cost of each person who used money on this day, in the order of their emails.
        pub people: Vec<PersonCost>,
    }
    /// What one person used.
    pub struct PersonCost {
        /// The email of the person.
        pub person: String,
        pub cost: Dollars,
    }
    /// What one voice cost.
    pub struct VoiceCost {
        /// The id of the voice: `acme/zoey`.
        pub voice: String,
        pub cost: Dollars,
    }
    /// One sentence that a build or a narration URL asked for.
    pub struct SpeechCall {
        /// The time of the answer: `2026-12-18T14:05:00.000Z`.
        pub time: String,
        /// The email of the person.
        pub person: String,
        /// The id of the voice.
        pub voice: String,
        pub text: String,
        pub from: SpeechFrom,
        pub result: SpeechResult,
        pub cost: Dollars,
    }
    /// What asked for a sentence.
    #[serde(tag = "kind")]
    pub enum SpeechFrom {
        /// A narration URL.
        Computer,
        /// A build, for a person with code mode on: the number of its run, and the page of the run.
        Run {
            run: i64,
            href: String,
        },
        /// A build, for a person with code mode off: the name and the page of its project.
        Project { name: String, href: String },
        /// A build of an archived project that the person cannot read.
        Hidden,
    }
    /// The page of the people, only for an organization admin or the owner: each member, in the order of their emails.
    pub struct PeopleProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        /// The link of the [`KnownEmails`] that the organization can add: `KNOWN_EMAILS`.
        pub known_emails: String,
        pub people: PageOf<PersonRow>,
    }
    /// A member of the organization.
    pub struct PersonRow {
        /// A UUID, for `SetRole`.
        pub id: String,
        pub email: String,
        /// Only a transfer changes the role of the owner.
        pub role: Role,
        /// Who set the role, or who added the person. Null: nobody changed the first one.
        pub role_set: Option<DoneBy>,
        /// Whether the signed-in person can remove this member: not the owner, and not themselves.
        pub removable: bool,
    }
    /// The page Settings of an organization. Each member has it: a part that the person cannot use is not there.
    pub struct OrgSettingsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        /// The origin of the app, for the address of the organization.
        pub app: String,
        /// Null: the person is no organization admin, or the settings of the install do not let organizations add people in this
        /// way.
        pub auto_join: Option<AutoJoin>,
        /// The people who can become the owner, in the order of their emails. Null: the person is not the owner.
        pub members: Option<Vec<PersonChoice>>,
    }
    /// The setting **Everyone who signs in joins**.
    pub struct AutoJoin {
        /// Null: it is off.
        pub role: Option<Role>,
    }
    /// A person, for the choice of an owner.
    pub struct PersonChoice {
        /// A UUID.
        pub id: String,
        pub email: String,
    }
    /// The page Settings of a person.
    pub struct PersonSettingsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The language of the web app and of the controls of the player.
        pub language: NarrationLanguage,
        /// Whether the person sees the code of the videos.
        pub code_mode: bool,
    }
    /// The page Settings of the Install Admin Panel.
    pub struct InstallSettingsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The settings that the install has.
        pub settings: InstallSettingsForm,
    }
    /// The page Organizations of the Install Admin Panel.
    pub struct InstallOrgsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// In the order of their names.
        pub orgs: PageOf<InstallOrgRow>,
        /// Each person who can be an owner: all the people of the install, in the order of their emails.
        pub people: Vec<PersonChoice>,
    }
    /// An organization of the install. It names no project: the install admin can be no member of it.
    pub struct InstallOrgRow {
        pub name: String,
        pub address: String,
        /// Null: it has no member.
        pub owner: Option<PersonChoice>,
        pub members: usize,
        /// The number of its projects that are not archived.
        pub projects: usize,
        /// Its home page. Null: the install admin is not a member of it.
        pub href: Option<String>,
    }
    /// The page People of the Install Admin Panel.
    pub struct InstallPeopleProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// In the order of their emails.
        pub people: PageOf<InstallPersonRow>,
    }
    /// A person who signed in one time or more.
    pub struct InstallPersonRow {
        /// A UUID.
        pub id: String,
        pub email: String,
        /// The names of the organizations of the person.
        pub orgs: Vec<String>,
        /// ISO 8601: the last sign-in, in a browser or of an agent. Null: it was before the server kept its time.
        pub last_sign_in: Option<String>,
    }
    /// The page Activity of the Install Admin Panel: what the install admins did, newest first.
    pub struct InstallActivityProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub activity: PageAfter<InstallActivityRow>,
    }
    /// One action of an install admin.
    pub struct InstallActivityRow {
        /// The email of the install admin.
        pub person: String,
        pub action: InstallAction,
        /// The old value of a setting in megabytes. Null for each other action.
        pub was_size: Option<FileSize>,
        /// Its new value.
        pub became_size: Option<FileSize>,
        /// As [`ActivityRow::time`].
        pub time: String,
    }
    /// The settings of the install in the form of the page, and what the form sends. A number is the text of its field: the
    /// server reads it, and says why it is wrong.
    #[derive(Deserialize)]
    pub struct InstallSettingsForm {
        /// The builds that a person starts.
        pub builds_per_person_per_hour: String,
        /// The write tokens of git that the tool `remote` gives a person.
        pub git_tokens_per_person_per_hour: String,
        pub mcp_tool_calls_per_person_per_hour: String,
        /// The sentences that a person asks of their narration URLs.
        pub speech_calls_per_person_per_hour: String,
        /// The cost of the speech of a person, in US dollars.
        pub speech_dollars_per_person_per_hour: String,
        pub speech_dollars_per_person_per_day: String,
        pub speech_dollars_per_person_per_week: String,
        /// The largest file in a push.
        pub max_file_megabytes: String,
        /// The clips and the pictures of all the videos of a project together.
        pub max_project_media_megabytes: String,
        /// Whether people can make organizations.
        pub can_create_orgs: bool,
        /// Whether the setting **Everyone who signs in joins** of the organizations works.
        pub can_auto_join: bool,
        /// The ways to connect an agent, in the order of the web app. It has one or more, each one time.
        pub agent_setups: Vec<AgentSetup>,
    }
    /// The page of one run.
    pub struct RunProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub run: RunDetail,
        /// Its warnings: none until it ended.
        pub warnings: ShownWarnings,
        /// Its commit: that of its build, or of the video of its download.
        pub commit: String,
        /// Whether a person can retry its build or its download. Only the newest run says yes.
        pub retryable: bool,
    }
    /// The page `/`: the organizations of the person, each with some of its projects and their videos.
    pub struct OrgsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The origin of the app, for the address of a new organization.
        pub app: String,
        /// Whether people can make organizations.
        pub can_create: bool,
        /// In the order of their names.
        pub orgs: Vec<OrgSection>,
    }
    /// An organization on the page `/`.
    pub struct OrgSection {
        pub address: String,
        pub name: String,
        /// Its first projects: the one with the newest version is first, and those with nothing published are last. An archived
        /// project is not there.
        pub projects: Vec<OrgSectionProject>,
        /// The number of its projects that are not archived.
        pub project_count: usize,
    }
    /// A project on the page `/`.
    pub struct OrgSectionProject {
        pub address: String,
        pub name: String,
        /// Its first published videos, in the order of its playlists.
        pub videos: Vec<Video>,
        /// The number of its published videos.
        pub video_count: usize,
    }
    /// The consent page of the OAuth server of the MCP clients: the name that the client registered (not
    /// verified), the host that gets the tokens, whether that host is this computer, and the handle that
    /// the form sends back. The page has no path in the table.
    pub struct AuthorizeProps {
        /// The name that the client gave itself. Null: it gave none.
        pub client: Option<String>,
        pub redirect_host: String,
        pub local: bool,
        pub handle: String,
        /// The language of the person, or of the browser with no sign-in.
        pub language: NarrationLanguage,
    }
    /// An error answer of the app: the HTTP status, and why. The page of an error that nobody expected is this one too.
    pub struct ErrorProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub status: u16,
        pub refusal: Refusal,
        /// The path of the page that the person came from. Null when it is the home page, or not known.
        pub back: Option<String>,
    }
    /// The page of a video link: the app's top bar and the video in a frame.
    pub struct VideoProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        pub address: String,
        /// The commit of the build of the page.
        pub commit: String,
        /// The branch of the draft of the page, or null.
        pub draft: Option<String>,
        /// The `localId` of the video.
        pub local_id: String,
        pub link_id: String,
        pub title: String,
        /// The URL of the frame.
        pub frame: String,
        /// The playlist of the video, in the same revision or version. Null when no playlist has the video.
        pub playlist: Option<VideoPlaylist<ListedVideo>>,
        /// The link to share. Null on the page of a video of a draft or of a version.
        pub share: Option<Share>,
        /// The paragraphs of the video, in order.
        pub paragraphs: Vec<VideoParagraph>,
        /// The open issues of the video, in the order of the video. Those whose paragraph is not in this
        /// version are first. None on the page of a draft.
        pub issues: Vec<OpenIssue>,
        /// On the page of a draft: the issues on the video that the publish closes or closed, in the order of the video.
        pub draft_issues: Vec<DraftIssue>,
        /// The closed issues of the video. None on the page of a draft.
        pub closed: ClosedIssues,
        /// On the page of a draft: the comments on this video, the oldest first.
        pub comments: Vec<Comment>,
        /// On the page of a draft: the number of the open comments on its other videos and on the whole draft.
        pub other_open_comments: usize,
        /// What a person can write on the video: an issue on a published video, or a comment on an open draft. Null:
        /// nothing.
        pub takes: Option<Writing>,
    }
    /// A link for the dialog **Share**: that of a published video, or that of the page of a listed project.
    pub struct Share {
        /// For a video, `/<org>/v/<link id>`: the same for each visibility. It always plays the published version of now.
        pub link: String,
        /// The code of an `<iframe>` with the player of the video, for a page of another site. Null when the project is
        /// private, and for the page of a project.
        pub embed: Option<String>,
        pub visibility: Visibility,
    }
    /// The title of the tab of the browser, and the description of a page for anyone. They are in the HTML too, for a
    /// search engine. The title has names only: that of the thing first, then the project, then `aula-cloud`. The web app writes the name of
    /// the page before them, in the language of the person.
    #[derive(Deserialize)]
    pub struct PageHead {
        pub title: String,
        pub description: Option<String>,
    }
    /// The page of a published video of a public project, for a person with no sign-in who has its link. Only for a
    /// listed project, it has the way up to the project and the playlist.
    pub struct WatchProps {
        /// The bar of a person with no sign-in.
        pub bar: TopBarData,
        pub head: PageHead,
        /// The URL of the frame.
        pub frame: String,
        /// The playlist of the video. Null when the project is not listed.
        pub playlist: Option<VideoPlaylist<ListedVideo>>,
    }
    /// The home page of a person with no sign-in, when a listed project has a published video.
    pub struct ListedHomeProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The listed projects that have a published video.
        pub projects: PageOf<ListedProject>,
    }
    /// The page of a listed project, for a person with no sign-in.
    pub struct ListedProjectProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub project: ListedProject,
    }
    /// A listed project: only what anyone can see.
    pub struct ListedProject {
        /// The address of the organization.
        pub org: String,
        pub address: String,
        pub name: String,
        pub playlists: Vec<ListedPlaylist>,
    }
    /// A playlist of a listed project, with its published videos.
    pub struct ListedPlaylist {
        pub title: String,
        pub videos: Vec<Video>,
    }
}
