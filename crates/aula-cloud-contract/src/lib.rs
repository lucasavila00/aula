//! The contract between the frontend server and the web app of aula-cloud: the table of the routes (`routes.rs`), who can
//! ask for each one (`access.rs`), and the types of the data of each page and action. It is the one source of both sides: `aula-cloud-bff` uses the
//! types, and the program of this crate writes them as TypeScript with `aula-typescript`.
//!
//! `pnpm install` and `pnpm build:engine` run the program and write
//! `packages/aula-cloud-client/src/generated/contract.ts`. Git does not keep that file. It has:
//!
//! | Part | Contents |
//! | --- | --- |
//! | The types | One for each type of this crate, with its comment |
//! | The parsers | One for the props of each component, the path and the query of each page, and the body of each action. Beff makes their code from the types. |
//! | `declaration` | The components, the pages and the actions, with their parsers. `cloudApp` of `aula-cloud-client` is made from it. |
//!
//! The crate also has six answers of the MCP server: those to the cards of the videos in a chat, of the tools
//! `show` (`Shown`) and `watch` (`Watched`), and those of the tools `errors` (`RunErrors`), `warnings`
//! (`RunWarnings`), `issues` (`ProjectIssues`) and `comments` (`DraftComments`).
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

use aula_contract::{ChangeSpan, ChangeState, ChapterPart, Dollars, Finding, Start, Writing};
use aula_inertia::{Once, Props};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

mod access;
mod commit_id;
mod paths;
mod routes;
mod typescript;

pub use access::*;
pub use commit_id::CommitId;
pub use paths::*;
pub use routes::*;
pub use typescript::typescript;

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

        fn write_components(file: &mut typescript::Declaration) {
            $(file.line::<$props>($component);)*
        }
    };
}

/// The key of the code changes from the commit `from` to the commit `to`. Two commits always have the same changes.
pub fn code_key(from: Option<&str>, to: &str) -> String {
    format!("code:{}:{to}", from.unwrap_or_default())
}

/// The browser keeps `codeChanges` while the page loads again during a build.
fn code_once(bar: &TopBarData, from: Option<&str>, to: &str) -> Option<Once> {
    bar.code_mode.then(|| Once { prop: "codeChanges", key: code_key(from, to) })
}

impl<T> Page<T> {
    /// The same page of the list, with the items that `items` makes from its items.
    pub fn map<U>(self, items: impl FnOnce(Vec<T>) -> Vec<U>) -> Page<U> {
        let Self { items: old, total, start, size, previous_cursor, next_cursor } = self;
        Page { items: items(old), total, start, size, previous_cursor, next_cursor }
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

impl RunState {
    /// Whether the run is queued or running.
    pub const fn is_active(self) -> bool {
        matches!(self, Self::Queued | Self::Running)
    }
}

impl CodeEntryKind {
    /// Its mode, as git writes it.
    pub fn mode(self) -> &'static str {
        match self {
            Self::Tree => "40000",
            Self::Blob => "100644",
            Self::Exec => "100755",
            Self::Symlink => "120000",
            Self::Gitlink => "160000",
        }
    }
}

impl BranchProps {
    fn code_once(&self) -> Option<Once> {
        code_once(&self.bar, Some(self.base.commit()?), &self.commit)
    }
}

impl VersionProps {
    fn code_once(&self) -> Option<Once> {
        code_once(&self.bar, Some(self.base.commit()?), &self.version.source)
    }
}

impl CommitProps {
    fn code_once(&self) -> Option<Once> {
        let key = code_key(self.commit.parent.as_deref(), &self.commit.commit.hash);
        Some(Once { prop: "codeChanges", key })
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

/// Who can watch the published videos of a project.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum Visibility {
    /// Only a member of the organization.
    Private,
    /// Anyone with the link of a video, with no sign-in. Nothing lists the videos for them.
    PublicUnlisted,
    /// Anyone, with no sign-in. The page of the project lists the videos for them.
    PublicListed,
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

/// How a sentence got its sound.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum SpeechResult {
    /// The speech server spoke it.
    New,
    /// The install had its sound.
    Cached,
    /// It got none: the answer was an error.
    Failed,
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

/// Invites the person with an email, and shows the page of the people that has them. When a person with the email is in
/// aula-cloud, they are a member at once. An email that is invited gets the new role.
#[derive(Deserialize, TS)]
pub struct Invite {
    pub email: String,
    /// Not the owner: only a transfer gives this role.
    pub role: Role,
    /// The search of the page.
    pub q: Option<String>,
}

/// Takes an invitation back.
#[derive(Deserialize, TS)]
pub struct CancelInvitation {
    pub email: String,
    /// The page to show again.
    pub back: String,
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

/// A way to connect an agent to the app. The settings of the install say which ones the web app shows.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum AgentSetup {
    /// Each person adds the connector to their Claude.
    Claude,
    /// The owner of a team of Claude added the connector, and each member signs in.
    ClaudeTeam,
}

/// The name of a setting of the install: a field of [`InstallSettingsForm`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum InstallSetting {
    BuildsPerPersonPerHour,
    GitTokensPerPersonPerHour,
    McpToolCallsPerPersonPerHour,
    SpeechCallsPerPersonPerHour,
    SpeechDollarsPerPersonPerHour,
    SpeechDollarsPerPersonPerDay,
    SpeechDollarsPerPersonPerWeek,
    MaxFileMegabytes,
    MaxProjectMediaMegabytes,
    CanCreateOrgs,
    CanAutoJoin,
    AgentSetups,
}

impl InstallSetting {
    /// Each setting, in the order of the page.
    pub const ALL: [Self; 12] = [
        Self::SpeechDollarsPerPersonPerHour,
        Self::SpeechDollarsPerPersonPerDay,
        Self::SpeechDollarsPerPersonPerWeek,
        Self::SpeechCallsPerPersonPerHour,
        Self::BuildsPerPersonPerHour,
        Self::GitTokensPerPersonPerHour,
        Self::McpToolCallsPerPersonPerHour,
        Self::MaxFileMegabytes,
        Self::MaxProjectMediaMegabytes,
        Self::CanCreateOrgs,
        Self::CanAutoJoin,
        Self::AgentSetups,
    ];

    /// The name that people read: on the page, in the activity and in the error of a limit.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::SpeechDollarsPerPersonPerHour => "Speech per hour",
            Self::SpeechDollarsPerPersonPerDay => "Speech per day",
            Self::SpeechDollarsPerPersonPerWeek => "Speech per week",
            Self::SpeechCallsPerPersonPerHour => "Sentences per hour",
            Self::BuildsPerPersonPerHour => "Builds per hour",
            Self::GitTokensPerPersonPerHour => "Git tokens per hour",
            Self::McpToolCallsPerPersonPerHour => "Tool calls per hour",
            Self::MaxFileMegabytes => "Largest file in a push",
            Self::MaxProjectMediaMegabytes => "Media of a project",
            Self::CanCreateOrgs => "People can make organizations",
            Self::CanAutoJoin => "Organizations can add everyone who signs in",
            Self::AgentSetups => "Ways to connect",
        }
    }

    /// The end of the error of a limit: where an install admin changes it.
    #[must_use]
    pub fn place(self) -> String {
        format!("The page Settings of the Install Admin Panel has this limit: {}.", self.label())
    }
}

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

/// Turns code mode on or off.
#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SetCodeMode {
    pub code_mode: bool,
    /// The page to show again.
    pub back: String,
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

/// The path of the page of one commit.
#[derive(Deserialize, Serialize, TS)]
pub struct CommitPath {
    pub org: String,
    pub address: String,
    pub commit: String,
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
    pub q: Option<String>,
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
pub struct CursorQuery {
    /// The `previousCursor` or the `nextCursor` of the page on the screen. Absent: the first page.
    pub cursor: Option<String>,
}

/// The query of the home page of an organization.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct ProjectsQuery {
    /// The text of the search. The browser searches: it has all the items.
    pub q: Option<String>,
    /// Absent: `active`. Only an organization admin can see the archived ones: each other person gets the active ones.
    pub view: Option<ProjectView>,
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
    pub q: Option<String>,
    /// The state of the drafts. Absent: `open`.
    pub view: Option<DraftState>,
}

/// The query of the page of a draft.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct DraftQuery {
    /// Absent: `changes`.
    pub tab: Option<PageTab>,
    /// The text of the search of the comments. The browser searches: it has all of them.
    pub comments_q: Option<String>,
    /// Which comments. Absent: `open`.
    pub comments_view: Option<IssueView>,
}

/// The query of the page of a version.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct VersionQuery {
    /// Absent: `changes`.
    pub tab: Option<PageTab>,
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
    pub comments_q: Option<String>,
    /// Which comments. Absent: `open`.
    pub comments_view: Option<IssueView>,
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

/// The query of the commits of a branch.
#[derive(Clone, Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct CommitsQuery {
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

/// The changes of the files between two commits. The git + build server makes them, and a page shows them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CodeChanges {
    /// The changed files, in the order of their paths: the first ones when there are too many.
    pub files: Vec<ChangedFile>,
    /// How many other files changed.
    pub omitted: usize,
}

/// A changed file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFile {
    pub path: String,
    /// The path before a rename.
    pub old_path: Option<String>,
    pub status: FileStatus,
    /// The mode of git before the change. `null`: the file is new.
    pub old_mode: Option<String>,
    /// The mode of git after the change. `null`: the file is deleted.
    pub new_mode: Option<String>,
    pub diff: FileDiff,
}

/// What happened to a file. A renamed file has the same bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum FileStatus {
    Added,
    Modified,
    Deleted,
    Renamed,
}

/// The changed lines of a file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FileDiff {
    Text {
        additions: usize,
        deletions: usize,
        /// The hunks of the unified diff, with no header.
        patch: String,
        /// The whole text before the change. Empty for a new file.
        old: String,
        /// The whole text after the change. Empty for a deleted file.
        new: String,
    },
    Binary,
    /// The file, or all the files before it, have too many bytes.
    TooLarge,
}

data! {
    // The long lists.
    // `page` of `aula-cloud-bff` makes each one. The web app and the MCP server give this same type.
    /// One page of a list. A client sends a cursor back as it got it.
    #[derive(JsonSchema)]
    pub struct Page<T> {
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

    // Who did something.
    /// Who did something, and when. The page says what.
    #[derive(PartialEq, Eq, JsonSchema)]
    pub struct DoneBy {
        /// The email of the person.
        pub person: String,
        /// ISO 8601.
        pub time: String,
    }

    // The top bar.
    /// What the top bar of a page shows.
    pub struct TopBarData {
        /// The address of the organization of the page, or null when the person is not a member of it.
        pub org: Option<String>,
        /// The link of the mark of aula: the list of the projects of the organization.
        pub home: String,
        /// The way up of the page, or null on the first page of the person.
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
        /// Whether the page is of an archived project: it has no New issue, no New comment, no Answer and no Settings.
        pub archived: bool,
        pub about: TopBarAbout,
        /// The link to sign in. The bar shows it when there is no user.
        pub sign_in: String,
    }
    /// The way up of a page: its place in the app, which is the same from wherever a person came.
    pub struct TopBarUp {
        /// The name of the project; null for the list of the projects and for `/`, the list of the organizations.
        pub project: Option<String>,
        /// The project, its tab that has the page, or the list.
        pub href: String,
        /// The nearest level, when the page is not directly below the project.
        pub level: Option<TopBarLevel>,
    }
    /// The level between a project and a page: a draft, or a tab of the project.
    pub struct TopBarLevel {
        pub title: String,
        pub href: String,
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
    /// A video of a build: its folder, the title, the description and the chapter count of its bundle, its
    /// length, its link, and the URL of its thumbnail.
    pub struct Video {
        /// Its `localId`.
        pub local_id: String,
        pub title: String,
        pub description: Option<String>,
        pub chapters: usize,
        /// Its length, with its title card and its first narrator.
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
    /// The state of a run (ADR 39): `queued` (it waits for a place to run) and `running` are not ended;
    /// `passed`, `failed`, `refused` and `stopped` are ended.
    #[derive(Copy, Debug, Deserialize, PartialEq)]
    pub enum RunState { Queued, Running, Passed, Failed, Stopped }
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
        /// The `localId` of the video.
        pub local_id: String,
        /// The title of the video.
        pub title: String,
        /// The page of the video, in its version or in its revision of the draft.
        pub link: String,
        /// `v12`, or the name of the draft.
        pub version: String,
        /// The id of the voice.
        pub narrator: String,
        /// The lines of the picture.
        pub height: i64,
        /// The frames of a second.
        pub fps: i64,
        pub captions: Captions,
        /// The options for a person: `George, 1080p, 60 fps`.
        pub options: String,
        /// The email of the person.
        pub person: String,
        pub platform: Platform,
        /// ISO 8601.
        pub asked_at: String,
        /// `asked_at` as relative text: `5 min ago`.
        pub time: String,
        pub state: DownloadState,
    }
    /// The state of a download: that of its newest run, or that of its file when the run passed.
    #[serde(tag = "kind", rename_all_fields = "camelCase")]
    pub enum DownloadState {
        /// The run did not pass. `place` and `percent` are those of `RunRow`.
        Run { state: RunState, place: Option<i64>, percent: Option<i64> },
        /// `size` is for a person: `84 MB`. The file is at `href` until the time `until` (ISO 8601).
        Ready { size: String, until: String, href: String },
        /// The file is not there any more.
        Expired,
    }
    /// Where the captions of an MP4 file are: in a track that the viewer turns on and off, in the picture, or not in the file.
    #[derive(Copy, Debug, Deserialize, JsonSchema, PartialEq, Eq)]
    pub enum Captions { Track, Picture, Off }
    /// What a run makes.
    #[derive(Copy, PartialEq)]
    pub enum TaskKind { Build, Download }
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
        /// What it makes.
        pub kind: TaskKind,
        /// The number of its build or of its download.
        pub id: i64,
        /// What a person reads of it: the first line of the message of the commit, or
        /// `Bond prices, v12, George, 1080p, 60 fps`.
        pub detail: String,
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
        /// Why it did not pass, in one line.
        pub error: Option<String>,
        /// The number of its warnings.
        pub warning_count: i64,
        /// The email of the person who asked for it.
        pub person: String,
        pub platform: Platform,
        /// How long it ran, or runs or waits until now, in milliseconds. Null: it ended and did not run.
        pub milliseconds: Option<i64>,
        pub created_at: String,
        pub ended_at: Option<String>,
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
        pub page: Option<Page<Finding>>,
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
    /// The `structuredContent` of the tool `warnings`.
    #[derive(JsonSchema)]
    pub struct RunWarnings {
        /// The number of the run.
        pub run: i64,
        /// The number of the warnings of the run for each video and rule, most first. The filters do
        /// not change it.
        pub summary: Vec<WarningCount>,
        /// The warnings that the filters keep.
        pub warnings: Page<Finding>,
    }
    /// The `structuredContent` of the tool `errors`.
    #[derive(JsonSchema)]
    pub struct RunErrors {
        /// The number of the run.
        pub run: i64,
        /// The step that ended the run: `npm ci`. The errors of `aula check` are of `build`.
        pub step: Option<String>,
        pub errors: Page<Finding>,
    }
    /// The state of a draft: open, or ended by a Publish or a Close. A push of new commits opens
    /// a closed draft again. A published draft takes no more commits.
    #[derive(Copy, Debug, Deserialize, PartialEq, Eq)]
    pub enum DraftState { Open, Published, Closed }

    // Why the server refuses a form. A field that is there is an error of that field.
    /// Why the server refused the name or the address of a project or of an organization.
    pub struct NameErrors {
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional = nullable)]
        pub name: Option<&'static str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional = nullable)]
        pub address: Option<String>,
    }
    /// Why the server refused an invitation.
    pub struct InviteErrors {
        pub email: String,
    }
    /// Why the server refused the settings of the install: a text for each wrong field.
    pub struct InstallSettingsErrors(pub BTreeMap<InstallSetting, String>);
    /// Why the server refused the text of an issue, of its close, of a comment or of an answer.
    pub struct TextErrors {
        pub text: String,
    }

    // What a commit changes.
    /// The old or the new text of a paragraph.
    pub struct ParagraphText {
        /// Its start in its own video, with the first narrator of the video, as each time of a change.
        pub seconds: f64,
        pub text: Vec<ChangeSpan>,
    }
    /// One paragraph of narration in a change.
    pub struct ParagraphChange {
        pub state: ChangeState,
        /// The text in the base. An added paragraph has none.
        pub before: Option<ParagraphText>,
        /// The text in this version. A removed paragraph has none.
        pub after: Option<ParagraphText>,
        /// The link that plays the video of this version from this paragraph. A removed paragraph has none.
        pub link: Option<String>,
    }
    /// What a version changes in a chapter.
    pub struct ChapterChange {
        pub id: String,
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
    /// A part of a video that is not the same. A title, a narrator, a playlist and a `localId` have the old and the new text.
    pub struct PartChange {
        pub part: VideoPart,
        #[serde(flatten)]
        pub sides: BeforeAfter,
    }
    /// A part of a video besides its chapters.
    pub enum VideoPart {
        Title,
        Description,
        Narrator,
        Voices,
        Thumbnail,
        TitleCard,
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
    /// What a version changes from its base. `line` says it in one line. `videos` has each video: the added ones, the
    /// removed ones, the changed ones, then the ones that are the same. With no base to compare with, it is empty. `many` is
    /// true when the changed videos start closed: they have more than 10 chapters that are not the same.
    pub struct Changes {
        pub many: bool,
        pub line: String,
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
    /// newest push. `updated` is that time as relative text ("12 min ago").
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
        pub time: String,
        pub updated: String,
    }
    /// One commit of a branch's history, with the state of its build.
    pub struct CommitRow {
        pub hash: String,
        /// The first line of its message.
        pub subject: String,
        /// The other lines of its message.
        pub body: String,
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
    /// A commit of a draft: its id and the first line of its message.
    #[derive(Debug, PartialEq, Eq, Deserialize)]
    pub struct Squashed {
        pub commit: CommitId,
        pub subject: String,
    }
    /// A published version: the number of the commit of main (1 is the first), its title, the draft and
    /// the draft commit that was built and reviewed (`source`), who published it, the time of the commit
    /// (ISO 8601), and the commit of main.
    pub struct Version {
        pub number: i64,
        pub title: String,
        pub draft: String,
        pub source: String,
        pub published_by: String,
        pub date: String,
        pub commit: String,
    }
    /// A version in the History tab: its changes in one line.
    pub struct VersionRow {
        #[serde(flatten)]
        pub version: Version,
        /// The name of the draft that the version published.
        pub draft_name: String,
        pub summary: String,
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
    /// link that plays it, the URL of its thumbnail, its length in seconds with its title card and its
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
        pub page: Option<Page<ClosedIssue>>,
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
        /// The number of its chapter. The first is 1.
        pub chapter_number: usize,
        /// The title of its chapter.
        pub title: String,
        /// Its number in the chapter. The first is 1.
        pub number: usize,
        /// Its time in the video with each of its prebuilt voices, by the id of the voice.
        pub starts: BTreeMap<String, f64>,
        pub text: String,
    }
    /// The `structuredContent` of the tool `issues`.
    #[derive(JsonSchema)]
    pub struct ProjectIssues {
        /// The open issues of the project, the oldest first. `place` is in the published video.
        pub issues: Page<OpenIssue>,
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
    /// Where a person did something: on a page (`web`), or through their agent with a tool (`mcp`).
    #[derive(Copy, Deserialize, JsonSchema)]
    pub enum Platform { Web, Mcp }
    /// What an answer does to its comment.
    #[derive(Copy, Deserialize, JsonSchema)]
    pub enum CommentChange { Close, Open }
    /// The `structuredContent` of the tool `comments`.
    #[derive(JsonSchema)]
    pub struct DraftComments {
        /// The open comments on the draft, the oldest first.
        pub comments: Page<Comment>,
    }

    // The cards of the videos in a chat.
    /// The `structuredContent` of the tool `show`: a card for each link.
    pub struct Shown {
        pub cards: Vec<Card>,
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
    pub enum Card {
        Commit {
            link: String,
            /// The link that the button opens: the page of the draft for an open draft, else `link`.
            page: String,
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
            link: String,
            /// The link that the button opens: `link`.
            page: String,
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
        pub issues: Page<ListedIssue>,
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
        pub issues: Page<ListedIssue>,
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
        /// Why the server does not start the build of `newest` now. Null: it has a build, or it starts in about a minute.
        pub waits: Option<String>,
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
        pub not_publishable: Option<String>,
        /// Which action was refused, and why: "Publish refused: …", or null.
        pub refused: Option<String>,
        /// Null when no build has videos to show.
        pub info: Option<Info>,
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
        pub commits: Page<CommitRow>,
    }
    /// The page of one commit.
    pub struct CommitProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        pub address: String,
        /// The name of the draft of the commit, or `main`.
        pub name: String,
        /// The branch of the commit: that of its newest build, when it has one.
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
    }
    /// The page of one version, and what it changed from the version before it.
    pub struct VersionProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        pub address: String,
        pub version: Version,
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
        pub from: DiffFrom,
        pub base: Base,
    }
    /// The draft or the version that a page of a diff belongs to.
    pub struct DiffFrom {
        pub kind: DiffFromKind,
        /// The name of the draft, or "version 3".
        pub name: String,
        pub href: String,
    }
    /// What a page of a diff belongs to.
    pub enum DiffFromKind { Draft, Version }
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
    /// What an entry of a folder is: a folder, a file, a program, a symbolic link, or a commit of another repository.
    #[derive(Copy, Debug, PartialEq, Eq, Deserialize)]
    pub enum CodeEntryKind { Tree, Blob, Exec, Symlink, Gitlink }
    /// What is at the path of a file.
    #[serde(tag = "kind")]
    pub enum CodeFile {
        /// `size` is in bytes, and `url` gives the bytes.
        Text { text: String, size: usize, url: String },
        Binary { size: usize, url: String },
        /// More than 4 MiB.
        TooLarge,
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
        /// What the person or their agent did, for example "created the project Finance".
        pub text: String,
        /// How many times in a row they did it.
        pub times: usize,
        /// The page of the project, the draft or the video that `text` names. Null when it is not there now,
        /// or when `text` names no such thing.
        pub href: Option<String>,
        /// The time of the action, the newest one of many: `2026-12-18T14:05:00.000Z`.
        pub time: String,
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
        /// A build. With code mode on, `Run 418` and the page of the run. With code mode off, the name and the page of the
        /// project.
        Build { name: String, href: String },
        /// A build of an archived project that the person cannot read.
        Hidden,
    }
    /// The page of the people, only for an organization admin or the owner: each member and each person who is invited, in the
    /// order of their emails.
    pub struct PeopleProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The name of the organization.
        pub org_name: String,
        pub open_items: OpenItems,
        pub people: Page<PersonRow>,
    }
    /// A member of the organization, or a person who is invited.
    pub struct PersonRow {
        /// A UUID, for `SetRole`. Null: the person is invited, and is not a member.
        pub id: Option<String>,
        pub email: String,
        /// Only a transfer changes the role of the owner.
        pub role: Role,
        /// Who set the role, or who invited the person. Null: nobody changed the first one.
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
        pub members: Option<Vec<OrgMember>>,
    }
    /// The setting **Everyone who signs in joins**.
    pub struct AutoJoin {
        /// Null: it is off.
        pub role: Option<Role>,
    }
    /// A member of an organization, for a choice.
    pub struct OrgMember {
        /// A UUID.
        pub id: String,
        pub email: String,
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
        pub orgs: Page<InstallOrgRow>,
    }
    /// An organization of the install. It names no project: the install admin can be no member of it.
    pub struct InstallOrgRow {
        pub name: String,
        pub address: String,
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
        pub people: Page<InstallPersonRow>,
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
        pub activity: PageAfter<ActivityRow>,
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
    /// The page `/`: the organizations of the person.
    pub struct OrgsProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The origin of the app, for the address of a new organization.
        pub app: String,
        /// Whether people can make organizations.
        pub can_create: bool,
        pub orgs: Vec<OrgLink>,
    }
    /// An organization on the page `/`.
    pub struct OrgLink {
        pub name: String,
        pub href: String,
    }
    /// The consent page of the OAuth server of the MCP clients: the name that the client registered (not
    /// verified), the host that gets the tokens, whether that host is this computer, and the handle that
    /// the form sends back. The page has no path in the table.
    pub struct AuthorizeProps {
        pub client: String,
        pub redirect_host: String,
        pub local: bool,
        pub handle: String,
    }
    /// An error answer of the app: the HTTP status and the message. The page of an error that nobody expected is this one
    /// too: its message says that the log of the server has the error.
    pub struct ErrorProps {
        pub bar: TopBarData,
        pub head: PageHead,
        pub status: u16,
        pub message: String,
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
        /// The next video of the playlist, in the same revision or version. Null when there is none.
        pub next: Option<NextVideo>,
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
    /// search engine. The title has the name of the thing first, then the project.
    #[derive(Deserialize)]
    pub struct PageHead {
        pub title: String,
        pub description: Option<String>,
    }
    /// The page of a published video of a public project, for a person with no sign-in who has its link. Only for a
    /// listed project, it has the way up to the project and the next video.
    pub struct WatchProps {
        /// The bar of a person with no sign-in.
        pub bar: TopBarData,
        pub head: PageHead,
        /// The URL of the frame.
        pub frame: String,
        /// The next video of the playlist. Null when there is none, and when the project is not listed.
        pub next: Option<NextVideo>,
    }
    /// The video after the one of the page.
    pub struct NextVideo {
        pub title: String,
        pub link: String,
    }
    /// The home page of a person with no sign-in, when a listed project has a published video.
    pub struct ListedHomeProps {
        pub bar: TopBarData,
        pub head: PageHead,
        /// The address of the organization.
        pub org: String,
        /// The listed projects that have a published video.
        pub projects: Page<ListedProject>,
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
