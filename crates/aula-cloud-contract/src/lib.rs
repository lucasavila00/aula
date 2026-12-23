//! The contract between the server and the web app of aula-cloud: the path of each page and of each
//! action, and the types of their data. It is the one source of both sides: `aula-cloud-server` uses the
//! types, and the program of this crate writes them as TypeScript with
//! [ts-rs](https://github.com/Aleph-Alpha/ts-rs).
//!
//! `pnpm install` and `pnpm build:engine` run the program and write
//! `packages/aula-cloud-core/src/generated/contract.ts`. Git does not keep that file. It has:
//!
//! | Part | Contents |
//! | --- | --- |
//! | The types | One for each type of this crate, with its comment |
//! | The parsers | One for the props of each component, the path and the query of each page, and the body of each action. Beff makes their code from the types. |
//! | `declaration` | The components, the pages and the actions, with their parsers. `cloudApp` of `aula-cloud-core` is made from it. |
//!
//! The crate also has the cards of the videos in a chat (`Shown`), which the tool `show` of the MCP server
//! answers.
//!
//! # Change a page or an action
//!
//! 1. Change the type here. A new page is a line of `pages!`, a new component a line of `components!`, and a
//!    new action a line of `actions!`.
//! 2. Give a new page or action its handler in `Pages` or `Actions`, in `aula-cloud-server`. One that has no
//!    handler does not compile.
//! 3. Run `pnpm install`. `pnpm check:static` then gives an error for each place in the web app that does not
//!    agree with the change.
//!
//! # The types
//!
//! | Rust | TypeScript |
//! | --- | --- |
//! | A number, also `i64` and `usize` | `number` |
//! | `Vec<T>` | `ReadonlyArray<T>` |
//! | `Option<T>` | `T \| null \| undefined`: the server writes `null` |
//! | `Option<T>` with `#[serde(default, skip_serializing_if = "Option::is_none")]`: the server leaves `None` out | `field?: T \| null \| undefined` |
//! | `Option<T>` with `#[ts(optional = nullable)]`: the server writes `null`, and the web app can leave the field out in its own data | `field?: T \| null \| undefined` |

#![expect(missing_docs, reason = "the comment of a type says what its fields are")]

use std::collections::BTreeMap;

use aula_inertia::{Action, ActionHandler, App, Inertia, Page, PageHandler, Props};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

mod typescript;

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
    ($($component:literal: $props:ident,)*) => {
        $(impl Props for $props { const COMPONENT: &'static str = $component; })*

        fn write_components(file: &mut typescript::File) {
            $(file.line::<$props>($component);)*
        }
    };
}

/// The pages: the path of each, the types of its path parameters and of its query, and its props.
macro_rules! pages {
    ($($name:ident: $path:literal ($params:ty, $query:ty) -> $props:ident,)*) => {
        $(pub const $name: Page<$params, $query, $props> = Page::new($path);)*

        /// The handler of each page.
        #[expect(non_snake_case, reason = "a field has the name of its page")]
        pub struct Pages<A> {
            $(pub $name: PageHandler<A, $params, $query, $props>,)*
        }

        impl<A: App> Pages<A> {
            fn add_to(self, inertia: Inertia<A>) -> Inertia<A> {
                inertia$(.page($name, self.$name))*
            }
        }

        fn write_pages(file: &mut typescript::File) {
            $(file.page::<$params, $query>($path, $props::COMPONENT);)*
        }
    };
}

/// The actions: the path of each, and the type of its body.
macro_rules! actions {
    ($($name:ident: $path:literal ($body:ident),)*) => {
        $(pub const $name: Action<$body> = Action::new($path);)*

        /// The handler of each action.
        #[expect(non_snake_case, reason = "a field has the name of its action")]
        pub struct Actions<A> {
            $(pub $name: ActionHandler<A, $body>,)*
        }

        impl<A: App> Actions<A> {
            fn add_to(self, inertia: Inertia<A>) -> Inertia<A> {
                inertia$(.action($name, self.$name))*
            }
        }

        fn write_actions(file: &mut typescript::File) {
            $(file.line::<$body>($path);)*
        }
    };
}

/// The web app. A page or an action with no handler is an error of the compiler.
#[must_use]
pub fn web_app<A: App>(pages: Pages<A>, actions: Actions<A>) -> Inertia<A> {
    actions.add_to(pages.add_to(Inertia::new()))
}

pages! {
    VIDEOS: "/" ((), ()) -> VideosProps,
    REPOSITORY: "/projects/{repository}" (RepositoryPath, ()) -> RepositoryProps,
    DRAFTS: "/projects/{repository}/drafts" (RepositoryPath, ()) -> BranchesProps,
    DRAFT: "/projects/{repository}/drafts/{...branch}" (BranchPath, ViewQuery) -> BranchProps,
    DRAFT_VIDEO: "/projects/{repository}/changes/{video}/{...branch}" (BranchVideoPath, ()) -> VideoDiffProps,
    COMMITS: "/projects/{repository}/commits/{...branch}" (BranchPath, CommitsQuery) -> CommitsProps,
    COMMIT: "/projects/{repository}/commit/{commit}" (CommitPath, ()) -> CommitProps,
    HISTORY: "/projects/{repository}/history" (RepositoryPath, ()) -> HistoryProps,
    VERSION: "/projects/{repository}/history/{version}" (VersionPath, ViewQuery) -> VersionProps,
    VERSION_VIDEO: "/projects/{repository}/history/{version}/changes/{video}" (VersionVideoPath, ()) -> VideoDiffProps,
    TREE_ROOT: "/projects/{repository}/tree" (RepositoryPath, CodeQuery) -> CodeProps,
    TREE: "/projects/{repository}/tree/{...path}" (CodePath, CodeQuery) -> CodeProps,
    BLOB: "/projects/{repository}/blob/{...path}" (CodePath, ()) -> CodeProps,
    REPOSITORY_BUILDS: "/projects/{repository}/builds" (RepositoryPath, BuildsQuery) -> RepositoryBuildsProps,
    REPOSITORY_DEPLOYMENTS: "/projects/{repository}/deployments" (RepositoryPath, BuildsQuery) -> RepositoryDeploymentsProps,
    BUILDS: "/builds" ((), BuildsQuery) -> BuildsProps,
    DEPLOYMENTS: "/deployments" ((), BuildsQuery) -> DeploymentsProps,
    BUILD: "/projects/{repository}/builds/{commit}/{n}" (BuildPath, ()) -> BuildProps,
    VIDEO: "/r/{...link}" (VideoPath, VideoQuery) -> VideoProps,
}

actions! {
    CREATE_PROJECT: "/actions/project/create" (CreateProject),
    RENAME_PROJECT: "/actions/project/rename" (RenameProject),
    ARCHIVE_PROJECT: "/actions/project/archive" (ArchiveProject),
    RENAME_DRAFT: "/actions/draft/rename" (RenameDraft),
    PUBLISH_DRAFT: "/actions/draft/publish" (PublishDraft),
    CLOSE_DRAFT: "/actions/draft/close" (CloseDraft),
    RETRY_BUILD: "/actions/build/retry" (RetryBuild),
    SET_CODE_MODE: "/actions/code-mode" (SetCodeMode),
    SIGN_OUT: "/actions/sign-out" (SignOut),
}

/// Makes the repository with the id `repository` and the name `name`.
#[derive(Deserialize, TS)]
pub struct CreateProject {
    pub repository: String,
    pub name: String,
}

/// Gives the repository the name `name`. Its id never changes.
#[derive(Deserialize, TS)]
pub struct RenameProject {
    pub repository: String,
    pub name: String,
    /// The page to show again.
    pub back: String,
}

/// Archives the repository.
#[derive(Deserialize, TS)]
pub struct ArchiveProject {
    pub repository: String,
}

/// Gives the draft `branch` the name `name`.
#[derive(Deserialize, TS)]
pub struct RenameDraft {
    pub repository: String,
    pub branch: String,
    pub name: String,
}

/// Publishes the draft.
#[derive(Deserialize, TS)]
pub struct PublishDraft {
    pub repository: String,
    pub branch: String,
    /// The head of the draft that the page showed.
    pub commit: String,
    /// The commit of `main` that the changes of the page are from, or `none`.
    pub base: String,
}

/// Closes the draft.
#[derive(Deserialize, TS)]
pub struct CloseDraft {
    pub repository: String,
    pub branch: String,
    /// The head of the draft that the page showed.
    pub commit: String,
}

/// Starts a new build of the commit of a build.
#[derive(Deserialize, TS)]
pub struct RetryBuild {
    pub repository: String,
    pub commit: String,
    pub n: f64,
    pub redirect: AfterRetry,
}

/// The page to show after a retry.
#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum AfterRetry {
    Build,
    Commit,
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
    "Videos": VideosProps,
    "Repository": RepositoryProps,
    "Code": CodeProps,
    "Branches": BranchesProps,
    "Branch": BranchProps,
    "Commits": CommitsProps,
    "Commit": CommitProps,
    "Builds": BuildsProps,
    "RepositoryBuilds": RepositoryBuildsProps,
    "Deployments": DeploymentsProps,
    "RepositoryDeployments": RepositoryDeploymentsProps,
    "Build": BuildProps,
    "History": HistoryProps,
    "Version": VersionProps,
    "Video": VideoProps,
    "VideoDiff": VideoDiffProps,
    "Error": ErrorProps,
    "Authorize": AuthorizeProps,
}

/// The path of a page of a repository.
#[derive(Deserialize, Serialize, TS)]
pub struct RepositoryPath {
    pub repository: String,
}

/// A draft, or `main`.
#[derive(Deserialize, Serialize, TS)]
pub struct BranchPath {
    pub repository: String,
    pub branch: String,
}

/// The path of the diff of one video of a draft.
#[derive(Deserialize, Serialize, TS)]
pub struct BranchVideoPath {
    pub repository: String,
    pub video: String,
    pub branch: String,
}

/// The path of the page of one commit.
#[derive(Deserialize, Serialize, TS)]
pub struct CommitPath {
    pub repository: String,
    pub commit: String,
}

/// The path of the page of a version.
#[derive(Deserialize, Serialize, TS)]
pub struct VersionPath {
    pub repository: String,
    pub version: f64,
}

/// The path of the page of the diff of one video of a version.
#[derive(Deserialize, Serialize, TS)]
pub struct VersionVideoPath {
    pub repository: String,
    pub version: f64,
    pub video: String,
}

/// A ref, then a path of the repository.
#[derive(Deserialize, Serialize, TS)]
pub struct CodePath {
    pub repository: String,
    pub path: String,
}

/// The path of the page of a build.
#[derive(Deserialize, Serialize, TS)]
pub struct BuildPath {
    pub repository: String,
    pub commit: String,
    pub n: f64,
}

/// `<repository>/[@<commit>/][<video>/]`.
#[derive(Deserialize, Serialize, TS)]
pub struct VideoPath {
    pub link: String,
}

/// The query of a draft page and of a version page: the tab that it shows.
#[derive(Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct ViewQuery {
    pub view: Option<PageView>,
}

/// The query of the history of a branch.
#[derive(Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct CommitsQuery {
    /// How many commits come before the page.
    pub offset: Option<f64>,
}

/// The query of the code browser: the tab, and the commit of the commits tab.
#[derive(Default, Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct CodeQuery {
    pub tab: Option<CodeTab>,
    pub commit: Option<String>,
}

/// The query of a list of builds.
#[derive(Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct BuildsQuery {
    /// Only the builds before this time.
    pub before: Option<String>,
}

/// The query of a video link.
#[derive(Deserialize, Serialize, TS)]
#[ts(optional_fields = nullable)]
pub struct VideoQuery {
    /// The second where the video starts.
    pub t: Option<f64>,
}

data! {
    // The top bar.
    /// What the top bar of a page shows.
    pub struct TopBarData {
        /// The link of the home button and of "All projects": the list of the projects.
        pub home: &'static str,
        /// The project of the page, then its video on a page of a video. A video of a draft has its draft
        /// between them. The bar shows the icon and the name of the last level, and the menu lists all. The home
        /// pages have one level of the type "projects".
        pub path: Vec<TopBarLevel>,
        /// The other projects, for the "Switch project" group of the menu.
        pub projects: Vec<TopBarProject>,
        /// The signed-in user, or null.
        pub user: Option<String>,
        /// The email of the signed-in user, or null.
        pub email: Option<String>,
        /// Whether the signed-in person sees the code of the videos: off by default.
        pub code_mode: bool,
        pub about: TopBarAbout,
        /// The link to sign in, when there is no user and the host has a sign-in.
        pub sign_in: Option<String>,
    }
    /// A level of the path of a page: its type, its name and its link.
    pub struct TopBarLevel {
        pub kind: TopBarKind,
        pub name: String,
        pub href: String,
    }
    /// The type of a level: the bar shows its icon, and the menu shows its word.
    pub enum TopBarKind { Projects, Project, Draft, Video }
    /// A project of the "Switch project" group: its name and its link.
    pub struct TopBarProject {
        pub name: String,
        pub href: String,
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

    /// The result of the check of a commit: its build (npm ci, aula check, aula build). `none`: the
    /// commit has no build. `building`: its build is not ended, and `step` says what it does. A build over
    /// `buildsPerPersonPerHour` is refused, with its message. A build whose cause is the install (it did not
    /// start, its run stopped, or it passed its deadline) is stopped: retry it.
    #[serde(tag = "state")]
    pub enum Check {
        None,
        Building {
            #[serde(default, skip_serializing_if = "Option::is_none")]
            step: Option<String>,
        },
        Passed,
        Failed { errors: String },
        Refused { errors: String },
        Stopped { errors: String },
    }
    /// A video of a build: its folder, the title, the description and the chapter count of its bundle, its
    /// link, and the URL of its thumbnail.
    pub struct Video {
        pub video: String,
        pub title: String,
        pub description: Option<String>,
        pub chapters: u32,
        pub link: String,
        pub still: String,
    }
    /// A series of a repository, and its published videos.
    pub struct Series {
        pub title: String,
        pub videos: Vec<Video>,
    }
    /// A repository on the front page: its id, its name, its kind, and its published series with their
    /// videos.
    pub struct RepositoryRow {
        pub repository: String,
        /// The name of the repository: what people read.
        pub name: String,
        #[serde(flatten)]
        pub published: Published,
    }
    /// What the site root of a build is, and its series with their videos, in the order of its site.
    pub struct Published {
        pub kind: SiteRoot,
        pub series: Vec<Series>,
    }
    /// What the site root of a build is: one video, one series or a library.
    #[derive(Copy, Deserialize, PartialEq)]
    pub enum SiteRoot { Video, Series, Library }
    /// A video link in a list or a detail page of a build or a version.
    pub struct VideoLink {
        pub video: String,
        pub title: String,
        pub link: String,
    }
    /// The state of a build (ADR 39): `accepted`, `queued` and `running` are not ended; `passed`,
    /// `failed`, `refused` and `stopped` are ended.
    #[derive(Copy, Debug, Deserialize, PartialEq)]
    pub enum BuildState { Accepted, Queued, Running, Passed, Failed, Refused, Stopped }
    /// The time of one step of a build.
    #[derive(Deserialize)]
    pub struct BuildStep {
        pub step: String,
        pub ms: f64,
    }
    /// A build row of the lists.
    pub struct BuildRow {
        pub id: String,
        pub project: String,
        /// The name of the project: what people read.
        pub project_name: String,
        pub branch: String,
        pub commit: String,
        pub n: i64,
        pub state: BuildState,
        pub step: Option<String>,
        pub site: Option<String>,
        pub error: Option<String>,
        /// The number of the warnings of its check.
        pub warning_count: i64,
        #[serde(rename = "created_at")]
        pub created_at: String,
        #[serde(rename = "queued_at")]
        pub queued_at: Option<String>,
        #[serde(rename = "ended_at")]
        pub ended_at: Option<String>,
        pub time: String,
        /// The number of the version of main that this build is, or null.
        pub version: Option<usize>,
    }
    /// A deployment row of the lists: the build of a publish of main, and its draft.
    pub struct DeploymentRow {
        #[serde(flatten)]
        pub build: BuildRow,
        /// The draft of the version, from the message of its commit.
        pub draft: String,
    }
    /// One build: its row and its result.
    pub struct BuildDetail {
        #[serde(flatten)]
        pub build: BuildRow,
        #[ts(optional = nullable)]
        pub picks: Option<BTreeMap<String, NarratorPick>>,
        pub ended_time: Option<String>,
        pub errors: Option<String>,
        /// The warnings of the check, as the text of `errors`: empty when there is none.
        pub warnings: String,
        pub videos: Vec<VideoLink>,
        pub steps: Option<Vec<BuildStep>>,
    }
    /// The narrator of a video, and the voices that its build made before.
    #[derive(Deserialize)]
    pub struct NarratorPick {
        pub narrator: String,
        pub pre_narrators: Vec<String>,
    }
    /// The state of a draft: open, or ended by a Publish or a Close. A push of new commits opens it again.
    pub enum DraftState { Open, Published, Closed }

    // What a commit changes.
    /// What a change does to a video, a chapter or a paragraph.
    #[derive(Copy, Deserialize, PartialEq)]
    pub enum ChangeState { Same, Changed, New, Removed }
    /// One span of a paragraph: the same words, or the words that one side has.
    #[derive(Deserialize)]
    pub struct ChangeSpan {
        pub text: String,
        #[ts(optional = nullable)]
        pub change: Option<SpanChange>,
    }
    /// The side that has the words of a span: `added` is the new one.
    #[derive(Deserialize)]
    pub enum SpanChange { Added, Removed }
    /// One paragraph of narration in a change.
    pub struct ParagraphChange {
        pub state: ChangeState,
        pub seconds: Option<f64>,
        pub text: Vec<ChangeSpan>,
        /// The link that plays the video of this version from `seconds`.
        pub link: Option<String>,
    }
    /// What a version changes in a chapter.
    pub struct ChapterChange {
        pub id: String,
        pub heading: String,
        pub state: ChangeState,
        pub seconds: Option<f64>,
        pub narration: bool,
        pub picture: bool,
        pub paragraphs: Vec<ParagraphChange>,
        pub fingerprint: BeforeAfter,
        /// The link that plays the video of this version from the start of the chapter.
        pub link: Option<String>,
    }
    /// The hash of a part before a change and after it.
    pub struct BeforeAfter {
        pub before: Option<String>,
        pub after: Option<String>,
    }
    /// What a version changes in a video. `link` plays this version (the published one for a removed
    /// video). `href` is the page of the diff of this video.
    pub struct VideoChange {
        pub id: String,
        pub title: String,
        pub state: ChangeState,
        pub whole: bool,
        pub seconds: Option<f64>,
        pub head: HeadChange,
        pub link: Option<String>,
        pub href: Option<String>,
        pub chapters: Vec<ChapterChange>,
    }
    /// What a version changes in the head of a video.
    pub struct HeadChange {
        pub changed: bool,
        #[serde(flatten)]
        pub sides: BeforeAfter,
    }
    /// What a version changes from its base: the base commit (null: no base, each video is new), the aula
    /// versions when they differ, and each video. `many` is true when the section stays closed: more than 10
    /// changed chapters, or a new aula.
    pub struct Changes {
        pub base: Option<String>,
        pub aula: Option<AulaChange>,
        pub many: bool,
        pub videos: Vec<VideoChange>,
    }
    /// The aula version of the base and of the version.
    #[derive(Deserialize)]
    pub struct AulaChange {
        pub from: String,
        pub to: String,
    }

    /// A draft of a repository: its name, its id (the branch), its state, its check, and the time of its
    /// newest commit. `updated` is that time as relative text ("12 min ago").
    pub struct BranchRow {
        /// The name of the draft: what people read, and the title that Publish gives the version.
        pub name: String,
        /// The branch of git: the id of the draft.
        pub branch: String,
        pub state: DraftState,
        pub check: Check,
        pub time: String,
        pub updated: String,
    }
    /// One commit of a branch's history, with the state of its build.
    pub struct CommitRow {
        pub hash: String,
        pub message: String,
        pub author: String,
        pub time: String,
        pub check: Check,
    }
    /// One commit, the links of its videos when its build passed, and its builds, newest first.
    pub struct CommitDetail {
        #[serde(flatten)]
        pub commit: CommitRow,
        pub videos: Vec<VideoLink>,
        pub builds: Vec<BuildRow>,
    }
    /// One commit of the draft that a version squashed: its id and its subject.
    pub struct Squashed {
        pub commit: String,
        pub subject: String,
    }
    /// A published version: the number of the commit of main (1 is the first), its title, the draft and
    /// the draft commit that was built and reviewed (`source`), who published it, the aula version of its
    /// build, the draft commits that it squashed (oldest first), the time of the commit (ISO 8601), and the
    /// commit of main.
    pub struct Version {
        pub number: usize,
        pub title: String,
        pub draft: String,
        pub source: String,
        pub base: Option<String>,
        pub published_by: String,
        pub aula: String,
        pub squashed: Vec<Squashed>,
        pub date: String,
        pub commit: String,
    }
    /// A version in the History tab: its changes in one line, null while the changes are not known.
    pub struct VersionRow {
        #[serde(flatten)]
        pub version: Version,
        pub summary: Option<String>,
    }
    /// A video of a branch, and the link of the same video on main when main has it.
    pub struct BranchVideo {
        #[serde(flatten)]
        pub video: Video,
        pub main: Option<String>,
    }
    /// A place in the code browser of a repository: a folder, a file, or the commits of a ref.
    pub struct CodeLocation {
        pub repo: String,
        #[serde(rename = "ref")]
        pub at: String,
        pub tab: CodeTab,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub path: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub file: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub commit: Option<String>,
    }
    /// The tab of the code browser.
    #[derive(Copy, Deserialize, PartialEq)]
    pub enum CodeTab { Files, Commits }
    /// The tab of a draft page and of a version page.
    #[derive(Copy, Default, Deserialize, PartialEq)]
    pub enum PageView {
        #[default]
        Changes,
        Videos,
    }
    /// A video of one passed build, as the Videos tab of a draft or a version shows it: its title, the
    /// link that plays it, the URL of its thumbnail, its length in seconds (null when a chapter has no
    /// length), and its chapters.
    pub struct TabVideo {
        pub id: String,
        pub title: String,
        pub link: String,
        pub still: String,
        pub seconds: Option<f64>,
        pub chapters: Vec<TabChapter>,
    }
    /// A chapter of a `TabVideo`: its heading, its start in seconds (null when a chapter before it has no
    /// length) and the link that plays the video from that start.
    pub struct TabChapter {
        pub id: String,
        pub heading: String,
        pub start: Option<f64>,
        pub link: String,
    }
    /// The videos of one passed build: its commit, its number, the time that it ended (ISO 8601), and its
    /// videos. On a draft page it is the build of the head, or an older build when the build of the head did
    /// not pass.
    pub struct TabVideos {
        pub commit: String,
        pub n: i64,
        pub time: String,
        pub videos: Vec<TabVideo>,
    }

    // The cards of the videos in a chat.
    /// The `structuredContent` of the tool `show`: a card for each link.
    pub struct Shown {
        pub cards: Vec<Card>,
    }
    /// The card of a video: of a commit, or of the published video.
    #[serde(tag = "kind", rename_all_fields = "camelCase")]
    pub enum Card {
        Commit {
            link: String,
            title: String,
            /// The id of the repository.
            repository: String,
            /// The name of the repository: what people read.
            repository_name: String,
            /// The names of the drafts at the commit, each one time: two drafts can have one name.
            drafts: Vec<String>,
            /// The warning when the build used an older aula than the app.
            #[ts(optional = nullable)]
            behind: Option<String>,
        },
        Main {
            link: String,
            title: String,
            /// The id of the repository.
            repository: String,
            /// The name of the repository: what people read.
            repository_name: String,
        },
    }

    // The props of the pages.
    /// The page of the published videos of each repository.
    pub struct VideosProps {
        pub bar: TopBarData,
        /// The origin of the app, for the address of a new project.
        pub app: String,
        pub repositories: Vec<RepositoryRow>,
        pub errors: ProjectErrors,
    }
    /// Why the app refused the name or the id of a new project. Inertia reads each field that is
    /// there as an error.
    #[derive(Default)]
    pub struct ProjectErrors {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub name: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub id: Option<String>,
    }
    /// The page of a repository.
    pub struct RepositoryProps {
        pub bar: TopBarData,
        pub repository: String,
        /// The name of the repository: what people read.
        pub repository_name: String,
        /// The URL of the MCP server of the app, which a person gives to the agent.
        pub connector: String,
        /// Whether the project has a draft, open or not.
        pub has_draft: bool,
        pub kind: SiteRoot,
        pub series: Vec<Series>,
    }
    /// The Drafts tab of a repository: every draft, newest first.
    pub struct BranchesProps {
        pub bar: TopBarData,
        pub repository: String,
        pub branches: Vec<BranchRow>,
    }
    /// The page of a draft.
    pub struct BranchProps {
        pub bar: TopBarData,
        pub repository: String,
        /// The name of the draft: what people read, and the title that Publish gives the version.
        pub name: String,
        /// The branch of git: the id of the draft.
        pub branch: String,
        pub commit: String,
        /// The author of the head commit.
        pub author: String,
        /// The time of the head commit (ISO 8601).
        pub time: String,
        pub state: DraftState,
        /// The version that published the head, or null.
        pub version: Option<usize>,
        pub check: Check,
        /// The builds of the head commit, newest first.
        pub builds: Vec<BuildRow>,
        /// Whether the newest build of the commit is ended: Retry is enabled then.
        pub retryable: bool,
        /// The commits that Publish squashes, oldest first.
        pub commits: Vec<Squashed>,
        pub videos: Vec<BranchVideo>,
        /// The videos of the newest passed build of the draft, or null when no build of the draft passed.
        pub current: Option<TabVideos>,
        pub changes: Option<Changes>,
        /// The heading of Changes: "version 3", or "nothing".
        pub changes_from: String,
        /// Why Publish refused, or null.
        pub refused: Option<String>,
        /// The warning when the build used an older aula than the app.
        #[ts(optional = nullable)]
        pub behind: Option<String>,
        /// The tab that the page shows.
        pub view: PageView,
    }
    /// The history of a branch of a repository.
    pub struct CommitsProps {
        pub bar: TopBarData,
        pub repository: String,
        /// The name of the repository: what people read.
        pub repository_name: String,
        /// The name of the draft, or `main`.
        pub name: String,
        /// The branch of git: the id of the draft, or `main`.
        pub branch: String,
        pub commits: Vec<CommitRow>,
        /// How many commits of the history come before this page.
        pub offset: usize,
        /// Whether older commits follow this page.
        pub has_more: bool,
    }
    /// The page of one commit.
    pub struct CommitProps {
        pub bar: TopBarData,
        pub repository: String,
        /// The name of the draft of the newest build of the commit, or `main`; null when it has no build.
        pub name: Option<String>,
        /// The branch of the newest build of the commit; null when it has no build.
        pub branch: Option<String>,
        pub commit: CommitDetail,
        pub changes: Option<Changes>,
        /// The warning when the build used an older aula than the app.
        #[ts(optional = nullable)]
        pub behind: Option<String>,
        /// Whether the newest build of the commit is ended: Retry is enabled then.
        pub retryable: bool,
    }
    /// The History tab: the versions of main, newest first.
    pub struct HistoryProps {
        pub bar: TopBarData,
        pub repository: String,
        /// The name of the repository: what people read.
        pub repository_name: String,
        pub versions: Vec<VersionRow>,
    }
    /// The page of one version, and what it changed from the version before it.
    pub struct VersionProps {
        pub bar: TopBarData,
        pub repository: String,
        pub version: Version,
        /// The name of the draft that the version published.
        pub draft_name: String,
        pub check: Check,
        /// The videos of the version, or null until its build passes.
        pub current: Option<TabVideos>,
        pub changes: Option<Changes>,
        /// The tab that the page shows.
        pub view: PageView,
    }
    /// The page of the diff of one video of a draft or of a version.
    pub struct VideoDiffProps {
        pub bar: TopBarData,
        pub repository: String,
        pub video: VideoChange,
        pub changes: Changes,
        pub check: Check,
        pub from: DiffFrom,
        /// The heading of the Changes section: "version 3", or "nothing".
        pub base: String,
    }
    /// The draft or the version that a page of a diff belongs to.
    pub struct DiffFrom {
        pub label: &'static str,
        pub name: String,
        pub href: String,
    }
    /// The code browser of a repository.
    pub struct CodeProps {
        pub bar: TopBarData,
        pub repository: String,
        pub location: CodeLocation,
    }
    /// The page of all the builds.
    pub struct BuildsProps {
        pub bar: TopBarData,
        pub repository: Option<String>,
        pub builds: Vec<BuildRow>,
    }
    /// The page of the builds of one repository.
    pub struct RepositoryBuildsProps {
        pub bar: TopBarData,
        pub repository: String,
        /// The name of the repository: what people read.
        pub repository_name: String,
        pub builds: Vec<BuildRow>,
    }
    /// The page of all the deployments.
    pub struct DeploymentsProps {
        pub bar: TopBarData,
        pub repository: Option<String>,
        pub deployments: Vec<DeploymentRow>,
    }
    /// The page of the deployments of one repository.
    pub struct RepositoryDeploymentsProps {
        pub bar: TopBarData,
        pub repository: String,
        /// The name of the repository: what people read.
        pub repository_name: String,
        pub deployments: Vec<DeploymentRow>,
    }
    /// The page of one build.
    pub struct BuildProps {
        pub bar: TopBarData,
        pub build: BuildDetail,
        /// The name of the draft of the build, or `main`.
        pub name: String,
        /// Whether the newest build of the commit is ended: Retry is enabled then.
        pub retryable: bool,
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
    /// An error answer of the app: the HTTP status and the message.
    pub struct ErrorProps {
        pub bar: TopBarData,
        pub status: u16,
        pub message: String,
    }
    /// The page of a video link: the app's top bar and the video in a frame of the media origin.
    pub struct VideoProps {
        pub bar: TopBarData,
        pub repository: String,
        pub video: String,
        pub title: String,
        /// The URL of the frame, with a single-use grant when the install or the visitor needs one.
        pub frame: String,
    }
}
