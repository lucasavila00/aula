//! The table of the routes: one row for each path that the server answers. A row says the
//! path with the types of its parameters, the methods and who can ask. The row of an endpoint also says who can keep
//! its answer.
//!
//! From the table come the match of a request, the guard, the links of the server ([`Page::href`](aula_inertia::Page)),
//! and the declaration of the web app. So no other place has the text of a path.
//!
//! | What a path does | Its section | Its methods |
//! | --- | --- | --- |
//! | Shows a page of the web app | `pages` | GET and HEAD |
//! | Changes something from a page of the web app | `actions` | POST |
//! | Each other thing: a file, the OAuth server, the MCP server, git | `endpoints` | Those of its row |

use aula_inertia::{
    ANY, Action, ActionHandler, App, Endpoint, EndpointHandler, Inertia, Lets, Page, PageHandler,
    Props,
};
use axum::http::Method;
use serde::{Deserialize, Serialize};

#[allow(clippy::wildcard_imports, reason = "the rows name most of the types")]
use crate::*;

const GET: Method = Method::GET;
const HEAD: Method = Method::HEAD;
const POST: Method = Method::POST;
const OPTIONS: Method = Method::OPTIONS;

/// What not each person can do: `docs/adr/65-two-access-levels.md`.
#[derive(Clone, Copy, Debug)]
pub enum Right {
    ArchiveProject,
    ChangeVisibility,
    ChangeLevels,
    ShowArchived,
}

/// What gives access to an endpoint that checks it itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Credential {
    /// The cookie of a sign-in in the web app.
    Session,
    /// The link id of a published video, in the path.
    LinkId,
    /// The token of a card, in the path.
    CardToken,
    /// The access token of an MCP client.
    Bearer,
    /// The id and the secret of an MCP client.
    Client,
    /// The token of a clone.
    GitToken,
}

/// Who can ask for a path: a type for each case. The server has the guard of each one (`Lets`), and a handler
/// gets what the guard gives.
pub mod who {
    use super::{Credential, Right};

    /// Anyone. The handler does not learn who asks.
    pub struct Anyone;
    /// Anyone. The handler gets a person, or a stranger, and answers both.
    pub struct Visitor;
    /// A person, or anyone when the project of `{address}` is listed and not archived (ADR 25). The handler gets a
    /// person, or a stranger with the project. Each other request with no sign-in goes to the sign-in.
    pub struct Listed;
    /// A person. With no sign-in, the browser signs in and comes back.
    pub struct Person;
    /// A person with this right.
    pub struct Admin(pub Right);
    /// A person, or anyone when the `{linkId}` opens its video with no sign-in (ADR 25). The handler gets a person, or a
    /// stranger with the video. Each other request with no sign-in goes to the sign-in: the answer is the same for a
    /// private video and for a link id of no video.
    pub struct LinkId;
    /// The handler checks this credential, and gives the refusal of its protocol.
    pub struct Own(pub Credential);
}

/// Who can ask for a path, as data.
#[derive(Clone, Copy, Debug)]
pub enum Who {
    Anyone,
    Visitor,
    Listed,
    Person,
    Admin(Right),
    LinkId,
    Own(Credential),
}

impl Who {
    /// Whether the answer needs no sign-in, so it is the same for each person who has the URL.
    const fn needs_no_sign_in(self) -> bool {
        matches!(self, Self::Anyone | Self::Own(Credential::LinkId))
    }
}

/// Who can keep the answer of a path, and so its `Cache-Control` (ADR 44). It is only for a file whose name has a hash:
/// nobody keeps another answer. Nobody keeps a page or the answer of an action.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kept {
    /// Each cache, so the CDN too. It compiles only for a row that needs no sign-in.
    ByAnyone,
    /// Only the browser: another person needs their own sign-in or token.
    ByTheBrowser,
    ByNobody,
}

/// What a path does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Page,
    Action,
    Endpoint,
}

/// A row with no types.
pub struct Route {
    pub name: Name,
    pub kind: Kind,
    /// [`ANY`]: each method.
    pub methods: &'static [Method],
    pub path: &'static str,
    pub who: Who,
    pub kept: Kept,
}

/// The endpoint reads no body.
const NO_BODY: usize = 0;
/// The endpoint gives the body to a program that reads it as it comes.
const STREAM: usize = usize::MAX;

/// Makes, for each row:
///
/// - the constant with its types (`PROJECT`), which makes the links and reads them
/// - the name (`Name`) and the row with no types (`ROUTES`)
/// - the field of its handler (`Handlers`)
/// - for a page, its part of `is_page`
/// - for an endpoint, its part of `kept`
/// - for a page or an action, the line of the TypeScript `declaration`
macro_rules! routes {
    (
        pages { $(
            $page:ident: $page_path:literal ($params:ty, $query:ty) -> $props:ident,
                $page_who:ident $(($page_of:expr))?;
        )* }
        actions { $(
            $action:ident: $action_path:literal ($body:ident), $action_who:ident $(($action_of:expr))?;
        )* }
        endpoints { $(
            $endpoint:ident: $methods:expr, $path:literal ($path_params:ty),
                $who:ident $(($of:expr))?, $kept:ident, $most:expr;
        )* }
    ) => {
        $(pub const $page: Page<$params, $query, $props, who::$page_who> =
            Page::new($page_path, who::$page_who $(($page_of))?);)*
        $(pub const $action: Action<$body, who::$action_who> =
            Action::new($action_path, who::$action_who $(($action_of))?);)*
        $(pub const $endpoint: Endpoint<$path_params, who::$who> =
            Endpoint::new($methods, $path, who::$who $(($of))?, $most);)*
        $(const _: () = assert!(
            !matches!(Kept::$kept, Kept::ByAnyone) || Who::$who $(($of))?.needs_no_sign_in(),
            "anyone can keep only the answer of a row that needs no sign-in"
        );)*

        /// The name of a row.
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        #[expect(non_camel_case_types, reason = "a name is that of the constant of its row")]
        pub enum Name { $($page,)* $($action,)* $($endpoint,)* }

        /// Each row, in the order of the match.
        pub static ROUTES: &[Route] = &[
            $(Route {
                name: Name::$page, kind: Kind::Page, methods: &[GET, HEAD],
                path: $page_path, who: Who::$page_who $(($page_of))?, kept: Kept::ByNobody,
            },)*
            $(Route {
                name: Name::$action, kind: Kind::Action, methods: &[POST],
                path: $action_path, who: Who::$action_who $(($action_of))?, kept: Kept::ByNobody,
            },)*
            $(Route {
                name: Name::$endpoint, kind: Kind::Endpoint, methods: $methods,
                path: $path, who: Who::$who $(($of))?, kept: Kept::$kept,
            },)*
        ];

        /// The handler of each row. A row with no handler does not compile.
        #[expect(non_snake_case, reason = "a field has the name of its row")]
        pub struct Handlers<A: Guards> {
            $(pub $page: PageHandler<A, <A as Lets<who::$page_who>>::Asker, $params, $query, $props>,)*
            $(pub $action: ActionHandler<A, <A as Lets<who::$action_who>>::Asker, $body>,)*
            $(pub $endpoint: EndpointHandler<A, <A as Lets<who::$who>>::Asker, $path_params>,)*
        }

        impl<A: Guards> Handlers<A> {
            /// The table of the routes.
            #[must_use]
            pub fn table(self) -> Inertia<A> {
                Inertia::new()$(.page($page, self.$page))*$(.action($action, self.$action))*
                    $(.endpoint($endpoint, self.$endpoint))*
            }
        }

        /// Whether `path` is the path of a page.
        #[must_use]
        pub fn is_page(path: &str) -> bool {
            $($page.read(path).is_some())||*
        }

        /// Who can keep the file at `path`.
        #[must_use]
        pub fn kept(path: &str) -> Kept {
            $(if $endpoint.read(path).is_some() {
                return Kept::$kept;
            })*
            Kept::ByNobody
        }

        pub(crate) fn write_pages(file: &mut typescript::File) {
            $(file.page::<$params, $query>($page_path, $props::COMPONENT);)*
        }

        pub(crate) fn write_actions(file: &mut typescript::File) {
            $(file.line::<$body>($action_path);)*
        }
    };
}

/// A server that has the guard of each row.
pub trait Guards:
    App
    + Lets<who::Anyone>
    + Lets<who::Visitor>
    + Lets<who::Listed>
    + Lets<who::Person>
    + Lets<who::Admin>
    + Lets<who::LinkId>
    + Lets<who::Own>
{
}

routes! {
    // The first load of a page is its HTML, and a visit gets the props of its component.
    pages {
        VIDEOS: "/" ((), ()) -> VideosProps, Visitor;
        PROJECT: "/projects/{address}" (ProjectPath, ()) -> ProjectProps, Listed;
        DRAFTS: "/projects/{address}/drafts" (ProjectPath, ()) -> BranchesProps, Person;
        DRAFT: "/projects/{address}/drafts/{...branch}" (BranchPath, ()) -> BranchProps, Person;
        DRAFT_VIDEO: "/projects/{address}/changes/{video}/{...branch}" (BranchVideoPath, ()) -> VideoDiffProps, Person;
        COMMITS: "/projects/{address}/commits/{...branch}" (BranchPath, ()) -> CommitsProps, Person;
        COMMIT: "/projects/{address}/commit/{commit}" (CommitPath, ()) -> CommitProps, Person;
        PLAYLIST: "/projects/{address}/playlists/{playlist}" (PlaylistPath, ()) -> PlaylistProps, Listed;
        COMMIT_PLAYLIST: "/projects/{address}/commit/{commit}/playlists/{playlist}" (CommitPlaylistPath, ()) -> PlaylistProps, Person;
        HISTORY: "/projects/{address}/history" (ProjectPath, ()) -> HistoryProps, Person;
        VERSION: "/projects/{address}/history/{version}" (VersionPath, ()) -> VersionProps, Person;
        VERSION_VIDEO: "/projects/{address}/history/{version}/changes/{video}" (VersionVideoPath, ()) -> VideoDiffProps, Person;
        PROJECT_SETTINGS: "/projects/{address}/settings" (ProjectPath, ()) -> ProjectSettingsProps, Person;
        TREE_ROOT: "/projects/{address}/tree" (ProjectPath, ()) -> CodeProps, Person;
        TREE: "/projects/{address}/tree/{...path}" (CodePath, ()) -> CodeProps, Person;
        BLOB: "/projects/{address}/blob/{...path}" (CodePath, ()) -> CodeProps, Person;
        PROJECT_BUILDS: "/projects/{address}/builds" (ProjectPath, ()) -> ProjectBuildsProps, Person;
        BUILD: "/projects/{address}/builds/{commit}/{n}" (BuildPath, ()) -> BuildProps, Person;
        BUILDS: "/builds" ((), ()) -> BuildsProps, Person;
        ACTIVITY: "/activity" ((), ()) -> ActivityProps, Person;
        PEOPLE: "/people" ((), ()) -> PeopleProps, Person;
        COMMIT_VIDEO: "/projects/{address}/commit/{commit}/videos/{video}" (CommitVideoPath, VideoQuery) -> VideoProps, Person;
        WATCH: "/v/{linkId}" (WatchPath, VideoQuery) -> VideoProps, LinkId;
    }

    // An action takes only a request of a page of the app origin, with a JSON body.
    actions {
        CREATE_PROJECT: "/actions/project/create" (CreateProject), Person;
        RENAME_PROJECT: "/actions/project/rename" (RenameProject), Person;
        ARCHIVE_PROJECT: "/actions/project/archive" (ArchiveProject), Admin(Right::ArchiveProject);
        SET_VISIBILITY: "/actions/project/visibility" (SetVisibility), Admin(Right::ChangeVisibility);
        RENAME_DRAFT: "/actions/draft/rename" (RenameDraft), Person;
        PUBLISH_DRAFT: "/actions/draft/publish" (PublishDraft), Person;
        CLOSE_DRAFT: "/actions/draft/close" (CloseDraft), Person;
        WRITE_COMMENT: "/actions/comment/write" (WriteComment), Person;
        CLOSE_COMMENT: "/actions/comment/close" (CloseComment), Person;
        START_THREAD: "/actions/thread/start" (StartThread), Person;
        WRITE_MESSAGE: "/actions/thread/write" (WriteMessage), Person;
        SHOW_CLOSED_COMMENTS: "/actions/comments/closed" (ShowClosedComments), Person;
        SHOW_COMMITS: "/actions/commits/show" (ShowCommits), Person;
        SHOW_BUILDS: "/actions/builds/show" (ShowBuilds), Person;
        SHOW_WARNINGS: "/actions/build/warnings" (ShowWarnings), Person;
        SHOW_ACTIVITY: "/actions/activity/show" (ShowActivity), Person;
        SHOW_PEOPLE: "/actions/people/show" (ShowPeople), Person;
        SHOW_PROJECTS: "/actions/projects/show" (ShowProjects), Visitor;
        SET_LEVEL: "/actions/people/level" (SetLevel), Admin(Right::ChangeLevels);
        RETRY_BUILD: "/actions/build/retry" (RetryBuild), Person;
        STOP_BUILD: "/actions/build/stop" (BuildAction), Person;
        RESTART_BUILD: "/actions/build/restart" (RestartBuild), Person;
        MOVE_BUILD_TO_TOP: "/actions/build/move-to-top" (BuildAction), Person;
        SET_CODE_MODE: "/actions/code-mode" (SetCodeMode), Person;
        SET_SHOW_ARCHIVED: "/actions/archived-projects" (SetShowArchived), Admin(Right::ShowArchived);
        SIGN_OUT: "/actions/sign-out" (SignOut), Person;
    }

    // The last values of an endpoint are who can keep its answer, and the most bytes of the body that its handler reads.
    endpoints {
        HEALTH: &[GET, HEAD], "/health" (()), Anyone, ByNobody, NO_BODY;
        APP_FILE: &[GET, HEAD], "/app/{...path}" (FilePath), Anyone, ByAnyone, NO_BODY;
        CDN_FILE: &[GET, HEAD], "/aula-cdn/{...path}" (FilePath), Anyone, ByAnyone, NO_BODY;
        STILL: &[GET, HEAD], "/stills/{address}/{name}" (StillPath), Listed, ByTheBrowser, NO_BODY;
        // The bytes of a file at a ref: a picture on the Code page, Download and View raw.
        RAW_CODE: &[GET, HEAD], "/projects/{address}/raw/{...path}" (CodePath), Person, ByNobody, NO_BODY;
        // The lines that the page of the build asks for: after those that it has.
        BUILD_LOG: &[GET, HEAD], "/projects/{address}/builds/{commit}/{n}/log" (BuildPath), Person, ByNobody, NO_BODY;
        RAW_BUILD_LOG: &[GET, HEAD], "/projects/{address}/builds/{commit}/{n}/log.txt" (BuildPath), Person, ByNobody, NO_BODY;
        LOGIN: &[GET, HEAD], "/login" (()), Anyone, ByNobody, NO_BODY;
        CALLBACK: &[GET, HEAD], "/callback" (()), Anyone, ByNobody, NO_BODY;
        AUTHORIZE: &[GET, HEAD, POST], "/authorize" (()), Anyone, ByNobody, 1 << 20;
        OAUTH_SERVER: &[GET, HEAD, OPTIONS], "/.well-known/oauth-authorization-server" (()), Anyone, ByNobody, NO_BODY;
        OAUTH_RESOURCE: &[GET, HEAD, OPTIONS], "/.well-known/oauth-protected-resource/mcp" (()), Anyone, ByNobody, NO_BODY;
        // The refusal of a wrong method is an error of OAuth.
        REGISTER: ANY, "/register" (()), Anyone, ByNobody, 16 << 10;
        TOKEN: ANY, "/token" (()), Own(Credential::Client), ByNobody, 1 << 20;
        MCP: ANY, "/mcp" (()), Own(Credential::Bearer), ByNobody, 1 << 20;
        // The rest of the path is of git: `aula-git-server` reads it, and makes the link of a project.
        GIT: ANY, "/git/{...path}" (FilePath), Own(Credential::GitToken), ByNobody, STREAM;
        EMBED: &[GET, HEAD], "/embed/{linkId}" (WatchPath), Own(Credential::LinkId), ByNobody, NO_BODY;
        // The answer to OPTIONS is the same for each link id.
        WATCH_FILE: &[GET, HEAD, OPTIONS], "/v/{linkId}/{site}/{...path}" (LinkFilePath), Own(Credential::LinkId), ByAnyone, NO_BODY;
        PLAYER_FILE: &[GET, HEAD], "/aula-npm/{version}/{...path}" (PlayerPath), Anyone, ByAnyone, NO_BODY;
        SITE_FILE: &[GET, HEAD], "/s/{site}/{...path}" (SiteFilePath), Own(Credential::Session), ByTheBrowser, NO_BODY;
        CARD_FILE: &[GET, HEAD, OPTIONS], "/card/{token}/s/{site}/{...path}" (CardFilePath), Own(Credential::CardToken), ByTheBrowser, NO_BODY;
    }
}

/// The path of a file below a route.
#[derive(Deserialize, Serialize)]
pub struct FilePath {
    pub path: String,
}

/// The path of the picture of a video.
#[derive(Deserialize, Serialize)]
pub struct StillPath {
    pub address: String,
    /// The name of the picture in the bucket.
    pub name: String,
}

/// The path of the page or of a file of a video, for anyone with its link id.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkFilePath {
    pub link_id: String,
    /// The id of the site.
    pub site: String,
    /// `<video>/<view>` for the page of the video, or the name of a file.
    pub path: String,
}

/// The path of a file of the player of an aula version.
#[derive(Deserialize, Serialize)]
pub struct PlayerPath {
    pub version: String,
    pub path: String,
}

/// The path of the page or of a file of a video.
#[derive(Deserialize, Serialize)]
pub struct SiteFilePath {
    pub site: String,
    /// `<video>/<view>` for the page of the video, or `<video>/<name of a file>`.
    pub path: String,
}

/// The path of a file of a video, in the card of a chat.
#[derive(Deserialize, Serialize)]
pub struct CardFilePath {
    pub token: String,
    pub site: String,
    /// `<video>/<name of the file>`.
    pub path: String,
}
