//! The pages of the web app: the path, the component and the data of each. They are the types of
//! `packages/aula-cloud-core/src/pages.ts`, which says what each field means. A test compares the
//! names of the two.

use std::collections::BTreeMap;

use aula_inertia::{Page, Props};
use serde::{Deserialize, Serialize};

/// The types of the data, as the web app reads it.
macro_rules! data {
    ($($type:item)*) => {
        $(
            #[derive(Clone, Serialize)]
            #[cfg_attr(test, derive(schemars::JsonSchema))]
            #[serde(rename_all = "camelCase")]
            $type
        )*
    };
}

/// The page components, and the type of the props of each.
macro_rules! components {
    ($($component:literal: $props:ident,)*) => {
        $(impl Props for $props { const COMPONENT: &'static str = $component; })*

        /// The JSON schema of the props of each component.
        #[cfg(test)]
        pub fn schemas() -> BTreeMap<&'static str, schemars::Schema> {
            [$(($component, schemars::schema_for!($props)),)*].into()
        }
    };
}

pub const VIDEOS: Page<(), (), VideosProps> = Page::new("/");
pub const REPOSITORY: Page<RepositoryPath, (), RepositoryProps> =
    Page::new("/projects/{repository}");
pub const DRAFTS: Page<RepositoryPath, (), BranchesProps> =
    Page::new("/projects/{repository}/drafts");
pub const DRAFT: Page<BranchPath, ViewQuery, BranchProps> =
    Page::new("/projects/{repository}/drafts/{...branch}");
pub const DRAFT_VIDEO: Page<BranchVideoPath, (), VideoDiffProps> =
    Page::new("/projects/{repository}/changes/{video}/{...branch}");
pub const COMMITS: Page<BranchPath, CommitsQuery, CommitsProps> =
    Page::new("/projects/{repository}/commits/{...branch}");
pub const COMMIT: Page<CommitPath, (), CommitProps> =
    Page::new("/projects/{repository}/commit/{commit}");
pub const HISTORY: Page<RepositoryPath, (), HistoryProps> =
    Page::new("/projects/{repository}/history");
pub const VERSION: Page<VersionPath, ViewQuery, VersionProps> =
    Page::new("/projects/{repository}/history/{version}");
pub const VERSION_VIDEO: Page<VersionVideoPath, (), VideoDiffProps> =
    Page::new("/projects/{repository}/history/{version}/changes/{video}");
pub const TREE_ROOT: Page<RepositoryPath, CodeQuery, CodeProps> =
    Page::new("/projects/{repository}/tree");
pub const TREE: Page<CodePath, CodeQuery, CodeProps> =
    Page::new("/projects/{repository}/tree/{...path}");
pub const BLOB: Page<CodePath, (), CodeProps> = Page::new("/projects/{repository}/blob/{...path}");
pub const REPOSITORY_BUILDS: Page<RepositoryPath, BuildsQuery, RepositoryBuildsProps> =
    Page::new("/projects/{repository}/builds");
pub const REPOSITORY_DEPLOYMENTS: Page<RepositoryPath, BuildsQuery, RepositoryDeploymentsProps> =
    Page::new("/projects/{repository}/deployments");
pub const BUILDS: Page<(), BuildsQuery, BuildsProps> = Page::new("/builds");
pub const DEPLOYMENTS: Page<(), BuildsQuery, DeploymentsProps> = Page::new("/deployments");
pub const BUILD: Page<BuildPath, (), BuildProps> =
    Page::new("/projects/{repository}/builds/{commit}/{n}");
pub const VIDEO: Page<VideoPath, VideoQuery, VideoProps> = Page::new("/r/{...link}");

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

#[derive(Deserialize, Serialize)]
pub struct RepositoryPath {
    pub repository: String,
}

/// A draft, or `main`.
#[derive(Deserialize, Serialize)]
pub struct BranchPath {
    pub repository: String,
    pub branch: String,
}

#[derive(Deserialize, Serialize)]
pub struct BranchVideoPath {
    pub repository: String,
    pub video: String,
    pub branch: String,
}

#[derive(Deserialize, Serialize)]
pub struct CommitPath {
    pub repository: String,
    pub commit: String,
}

#[derive(Deserialize, Serialize)]
pub struct VersionPath {
    pub repository: String,
    pub version: f64,
}

#[derive(Deserialize, Serialize)]
pub struct VersionVideoPath {
    pub repository: String,
    pub version: f64,
    pub video: String,
}

/// A ref, then a path of the repository.
#[derive(Deserialize, Serialize)]
pub struct CodePath {
    pub repository: String,
    pub path: String,
}

#[derive(Deserialize, Serialize)]
pub struct BuildPath {
    pub repository: String,
    pub commit: String,
    pub n: f64,
}

/// `<repository>/[@<commit>/][<video>/]`.
#[derive(Deserialize, Serialize)]
pub struct VideoPath {
    pub link: String,
}

#[derive(Default, Deserialize, Serialize)]
pub struct ViewQuery {
    pub view: Option<PageView>,
}

#[derive(Deserialize, Serialize)]
pub struct CommitsQuery {
    /// How many commits come before the page.
    pub offset: Option<f64>,
}

#[derive(Default, Deserialize, Serialize)]
pub struct CodeQuery {
    pub tab: Option<CodeTab>,
    pub commit: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub struct BuildsQuery {
    /// Only the builds before this time.
    pub before: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub struct VideoQuery {
    /// The second where the video starts.
    pub t: Option<f64>,
}

data! {
    // The top bar (`packages/aula-ui/src/parsers.ts`).
    pub struct TopBarData {
        pub home: &'static str,
        pub path: Vec<TopBarLevel>,
        pub projects: Vec<TopBarProject>,
        pub user: Option<String>,
        pub email: Option<String>,
        pub code_mode: bool,
        pub about: TopBarAbout,
        /// The app has no page for a person with no session: it is always null.
        pub sign_in: (),
    }
    pub struct TopBarLevel {
        pub kind: TopBarKind,
        pub name: String,
        pub href: String,
    }
    pub enum TopBarKind { Projects, Project, Draft, Video }
    pub struct TopBarProject {
        pub name: String,
        pub href: String,
    }
    pub struct TopBarAbout {
        pub name: &'static str,
        pub version: String,
        pub commit: TopBarCommit,
    }
    pub struct TopBarCommit {
        pub hash: String,
        pub href: String,
    }

    #[serde(tag = "state")]
    pub enum Check {
        None,
        Building {
            #[serde(skip_serializing_if = "Option::is_none")]
            step: Option<String>,
        },
        Passed,
        Failed { errors: String },
        Refused { errors: String },
        Stopped { errors: String },
    }
    pub struct Video {
        pub video: String,
        pub title: String,
        pub description: Option<String>,
        pub chapters: u32,
        pub link: String,
        pub still: String,
    }
    pub struct Series {
        pub title: String,
        pub videos: Vec<Video>,
    }
    pub struct RepositoryRow {
        pub repository: String,
        pub name: String,
        #[serde(flatten)]
        pub published: Published,
    }
    pub struct Published {
        pub kind: SiteRoot,
        pub series: Vec<Series>,
    }
    #[derive(Copy, Deserialize, PartialEq)]
    pub enum SiteRoot { Video, Series, Library }
    pub struct VideoLink {
        pub video: String,
        pub title: String,
        pub link: String,
    }
    #[derive(Copy, Debug, PartialEq, sqlx::Type)]
    #[sqlx(rename_all = "lowercase")]
    pub enum BuildState { Accepted, Queued, Running, Passed, Failed, Refused, Stopped }
    #[derive(Deserialize)]
    pub struct BuildStep {
        pub step: String,
        pub ms: f64,
    }
    pub struct BuildRow {
        pub id: String,
        pub project: String,
        pub project_name: String,
        pub branch: String,
        pub commit: String,
        pub n: i64,
        pub state: BuildState,
        pub step: Option<String>,
        pub site: Option<String>,
        pub error: Option<String>,
        #[serde(rename = "created_at")]
        pub created_at: String,
        #[serde(rename = "queued_at")]
        pub queued_at: Option<String>,
        #[serde(rename = "ended_at")]
        pub ended_at: Option<String>,
        pub time: String,
        pub version: Option<usize>,
    }
    pub struct DeploymentRow {
        #[serde(flatten)]
        pub build: BuildRow,
        pub draft: String,
    }
    pub struct BuildDetail {
        #[serde(flatten)]
        pub build: BuildRow,
        pub picks: Option<BTreeMap<String, NarratorPick>>,
        pub ended_time: Option<String>,
        pub errors: Option<String>,
        pub videos: Vec<VideoLink>,
        pub steps: Option<Vec<BuildStep>>,
    }
    #[derive(Deserialize)]
    pub struct NarratorPick {
        pub narrator: String,
        pub pre_narrators: Vec<String>,
    }
    pub enum DraftState { Open, Published, Closed }

    // What a commit changes. `ChangeState` is that of a video, a chapter or a paragraph.
    #[derive(Copy, Deserialize, PartialEq)]
    pub enum ChangeState { Same, Changed, New, Removed }
    #[derive(Deserialize)]
    pub struct ChangeSpan {
        pub text: String,
        pub change: Option<SpanChange>,
    }
    #[derive(Deserialize)]
    pub enum SpanChange { Added, Removed }
    pub struct ParagraphChange {
        pub state: ChangeState,
        pub seconds: Option<f64>,
        pub text: Vec<ChangeSpan>,
        pub link: Option<String>,
    }
    pub struct ChapterChange {
        pub id: String,
        pub heading: String,
        pub state: ChangeState,
        pub seconds: Option<f64>,
        pub narration: bool,
        pub picture: bool,
        pub paragraphs: Vec<ParagraphChange>,
        pub fingerprint: BeforeAfter,
        pub link: Option<String>,
    }
    pub struct BeforeAfter {
        pub before: Option<String>,
        pub after: Option<String>,
    }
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
    pub struct HeadChange {
        pub changed: bool,
        #[serde(flatten)]
        pub sides: BeforeAfter,
    }
    pub struct Changes {
        pub base: Option<String>,
        pub aula: Option<AulaChange>,
        pub many: bool,
        pub videos: Vec<VideoChange>,
    }
    #[derive(Deserialize)]
    pub struct AulaChange {
        pub from: String,
        pub to: String,
    }

    pub struct BranchRow {
        pub name: String,
        pub branch: String,
        pub state: DraftState,
        pub check: Check,
        pub time: String,
        pub updated: String,
    }
    pub struct CommitRow {
        pub hash: String,
        pub message: String,
        pub author: String,
        pub time: String,
        pub check: Check,
    }
    pub struct CommitDetail {
        #[serde(flatten)]
        pub commit: CommitRow,
        pub videos: Vec<VideoLink>,
        pub builds: Vec<BuildRow>,
    }
    pub struct Squashed {
        pub commit: String,
        pub subject: String,
    }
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
    pub struct VersionRow {
        #[serde(flatten)]
        pub version: Version,
        pub summary: Option<String>,
    }
    pub struct BranchVideo {
        #[serde(flatten)]
        pub video: Video,
        pub main: Option<String>,
    }
    pub struct CodeLocation {
        pub repo: String,
        #[serde(rename = "ref")]
        pub at: String,
        pub tab: CodeTab,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub path: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub file: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub commit: Option<String>,
    }
    #[derive(Copy, Deserialize, PartialEq)]
    pub enum CodeTab { Files, Commits }
    #[derive(Copy, Default, Deserialize, PartialEq)]
    pub enum PageView {
        #[default]
        Changes,
        Videos,
    }
    pub struct TabVideo {
        pub id: String,
        pub title: String,
        pub link: String,
        pub still: String,
        pub seconds: Option<f64>,
        pub chapters: Vec<TabChapter>,
    }
    pub struct TabChapter {
        pub id: String,
        pub heading: String,
        pub start: Option<f64>,
        pub link: String,
    }
    pub struct TabVideos {
        pub commit: String,
        pub n: i64,
        pub time: String,
        pub videos: Vec<TabVideo>,
    }

    // The props of the pages.
    pub struct VideosProps {
        pub bar: TopBarData,
        pub app: String,
        pub repositories: Vec<RepositoryRow>,
        pub errors: ProjectErrors,
    }
    /// Why the app refused the name or the id of a new project. Inertia reads each field that is
    /// there as an error.
    #[derive(Default)]
    pub struct ProjectErrors {
        #[serde(skip_serializing_if = "Option::is_none")]
        pub name: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub id: Option<String>,
    }
    pub struct RepositoryProps {
        pub bar: TopBarData,
        pub repository: String,
        pub repository_name: String,
        pub connector: String,
        pub has_draft: bool,
        pub kind: SiteRoot,
        pub series: Vec<Series>,
    }
    pub struct BranchesProps {
        pub bar: TopBarData,
        pub repository: String,
        pub branches: Vec<BranchRow>,
    }
    pub struct BranchProps {
        pub bar: TopBarData,
        pub repository: String,
        pub name: String,
        pub branch: String,
        pub commit: String,
        pub author: String,
        pub time: String,
        pub state: DraftState,
        pub version: Option<usize>,
        pub check: Check,
        pub builds: Vec<BuildRow>,
        pub retryable: bool,
        pub commits: Vec<Squashed>,
        pub videos: Vec<BranchVideo>,
        pub current: Option<TabVideos>,
        pub changes: Option<Changes>,
        pub changes_from: String,
        pub refused: Option<String>,
        pub behind: Option<String>,
        pub view: PageView,
    }
    pub struct CommitsProps {
        pub bar: TopBarData,
        pub repository: String,
        pub repository_name: String,
        pub name: String,
        pub branch: String,
        pub commits: Vec<CommitRow>,
        pub offset: usize,
        pub has_more: bool,
    }
    pub struct CommitProps {
        pub bar: TopBarData,
        pub repository: String,
        pub name: Option<String>,
        pub branch: Option<String>,
        pub commit: CommitDetail,
        pub changes: Option<Changes>,
        pub behind: Option<String>,
        pub retryable: bool,
    }
    pub struct HistoryProps {
        pub bar: TopBarData,
        pub repository: String,
        pub repository_name: String,
        pub versions: Vec<VersionRow>,
    }
    pub struct VersionProps {
        pub bar: TopBarData,
        pub repository: String,
        pub version: Version,
        pub draft_name: String,
        pub check: Check,
        pub current: Option<TabVideos>,
        pub changes: Option<Changes>,
        pub view: PageView,
    }
    pub struct VideoDiffProps {
        pub bar: TopBarData,
        pub repository: String,
        pub video: VideoChange,
        pub changes: Changes,
        pub check: Check,
        pub from: DiffFrom,
        pub base: String,
    }
    pub struct DiffFrom {
        pub label: &'static str,
        pub name: String,
        pub href: String,
    }
    pub struct CodeProps {
        pub bar: TopBarData,
        pub repository: String,
        pub location: CodeLocation,
    }
    pub struct BuildsProps {
        pub bar: TopBarData,
        /// The list is of all the projects: it is always null.
        pub repository: (),
        pub builds: Vec<BuildRow>,
    }
    pub struct RepositoryBuildsProps {
        pub bar: TopBarData,
        pub repository: String,
        pub repository_name: String,
        pub builds: Vec<BuildRow>,
    }
    pub struct DeploymentsProps {
        pub bar: TopBarData,
        /// The list is of all the projects: it is always null.
        pub repository: (),
        pub deployments: Vec<DeploymentRow>,
    }
    pub struct RepositoryDeploymentsProps {
        pub bar: TopBarData,
        pub repository: String,
        pub repository_name: String,
        pub deployments: Vec<DeploymentRow>,
    }
    pub struct BuildProps {
        pub bar: TopBarData,
        pub build: BuildDetail,
        pub name: String,
        pub retryable: bool,
    }
    // The consent page of the sign-in of an MCP client (`oauth/authorize.rs`): it has no path here.
    pub struct AuthorizeProps {
        pub client: String,
        pub redirect_host: String,
        pub local: bool,
        pub handle: String,
    }
    pub struct ErrorProps {
        pub bar: TopBarData,
        pub status: u16,
        pub message: String,
    }
    pub struct VideoProps {
        pub bar: TopBarData,
        pub repository: String,
        pub video: String,
        pub title: String,
        pub frame: String,
    }
}
