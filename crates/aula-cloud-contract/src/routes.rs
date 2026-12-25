//! The table of the routes: one row for each path that the server answers, on its two origins. A row says the
//! path with the types of its parameters, the methods and who can ask.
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

/// The origin that answers a path. The media origin runs the code of the videos.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Host {
    App,
    Media,
    Both,
}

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
    /// The key of a published video, in the path.
    Key,
    /// The grant or the cookie of one site.
    Grant,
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
    /// Anyone with the `{key}` of a video that is open (ADR 25). The handler gets the video. Each other key gets 404.
    pub struct Key;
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
    Key,
    Own(Credential),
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
    pub host: Host,
    pub kind: Kind,
    /// [`ANY`]: each method.
    pub methods: &'static [Method],
    pub path: &'static str,
    pub who: Who,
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
            $endpoint:ident: $host:ident, $methods:expr, $path:literal ($path_params:ty),
                $who:ident $(($of:expr))?, $most:expr;
        )* }
    ) => {
        $(pub const $page: Page<$params, $query, $props, who::$page_who> =
            Page::new($page_path, who::$page_who $(($page_of))?);)*
        $(pub const $action: Action<$body, who::$action_who> =
            Action::new($action_path, who::$action_who $(($action_of))?);)*
        $(pub const $endpoint: Endpoint<$path_params, who::$who> =
            Endpoint::new($methods, $path, who::$who $(($of))?, $most);)*

        /// The name of a row.
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        #[expect(non_camel_case_types, reason = "a name is that of the constant of its row")]
        pub enum Name { $($page,)* $($action,)* $($endpoint,)* }

        /// Each row, in the order of the match.
        pub static ROUTES: &[Route] = &[
            $(Route {
                name: Name::$page, host: Host::App, kind: Kind::Page, methods: &[GET, HEAD],
                path: $page_path, who: Who::$page_who $(($page_of))?,
            },)*
            $(Route {
                name: Name::$action, host: Host::App, kind: Kind::Action, methods: &[POST],
                path: $action_path, who: Who::$action_who $(($action_of))?,
            },)*
            $(Route {
                name: Name::$endpoint, host: Host::$host, kind: Kind::Endpoint, methods: $methods,
                path: $path, who: Who::$who $(($of))?,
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
            /// The table of the app origin and that of the media origin.
            #[must_use]
            pub fn origins(self) -> (Inertia<A>, Inertia<A>) {
                let app = Inertia::new()$(.page($page, self.$page))*$(.action($action, self.$action))*;
                let (mut app, mut media) = (app, Inertia::new());
                $(
                    if Host::$host != Host::Media {
                        app = app.endpoint($endpoint, self.$endpoint.clone());
                    }
                    if Host::$host != Host::App {
                        media = media.endpoint($endpoint, self.$endpoint);
                    }
                )*
                (app, media)
            }
        }

        /// Whether `path` is the path of a page.
        #[must_use]
        pub fn is_page(path: &str) -> bool {
            $($page.read(path).is_some())||*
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
    + Lets<who::Key>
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
        VIDEO: "/r/{address}/{video}/" (VideoPath, VideoQuery) -> VideoProps, Person;
        COMMIT_VIDEO: "/r/{address}/@{commit}/{video}/" (CommitVideoPath, VideoQuery) -> VideoProps, Person;
        WATCH: "/v/{key}" (WatchPath, ()) -> WatchProps, Key;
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
        STOP_BUILD: "/actions/build/stop" (StopBuild), Person;
        RESTART_BUILD: "/actions/build/restart" (RestartBuild), Person;
        MOVE_BUILD_TO_TOP: "/actions/build/move-to-top" (MoveBuildToTop), Person;
        PAUSE_QUEUE: "/actions/queue/pause" (PauseQueue), Person;
        SET_CODE_MODE: "/actions/code-mode" (SetCodeMode), Person;
        SET_SHOW_ARCHIVED: "/actions/archived-projects" (SetShowArchived), Admin(Right::ShowArchived);
        SIGN_OUT: "/actions/sign-out" (SignOut), Person;
    }

    // The last value of an endpoint is the most bytes of the body that its handler reads.
    endpoints {
        HEALTH: Both, &[GET, HEAD], "/health" (()), Anyone, NO_BODY;
        APP_FILE: Both, &[GET, HEAD], "/app/{...path}" (FilePath), Anyone, NO_BODY;
        CDN_FILE: Both, &[GET, HEAD], "/aula-cdn/{...path}" (FilePath), Anyone, NO_BODY;
        STILL: App, &[GET, HEAD], "/stills/{address}/{hash}" (StillPath), Listed, NO_BODY;
        ARTIFACTS: App, ANY, "/api/artifacts/{...path}" (FilePath), Own(Credential::Session), NO_BODY;
        // The lines that the page of the build asks for: after those that it has.
        BUILD_LOG: App, &[GET, HEAD], "/projects/{address}/builds/{commit}/{n}/log" (BuildPath), Person, NO_BODY;
        RAW_BUILD_LOG: App, &[GET, HEAD], "/projects/{address}/builds/{commit}/{n}/log.txt" (BuildPath), Person, NO_BODY;
        LOGIN: App, &[GET, HEAD], "/login" (()), Anyone, NO_BODY;
        CALLBACK: App, &[GET, HEAD], "/callback" (()), Anyone, NO_BODY;
        AUTHORIZE: App, &[GET, HEAD, POST], "/authorize" (()), Anyone, 1 << 20;
        OAUTH_SERVER: App, &[GET, HEAD, OPTIONS], "/.well-known/oauth-authorization-server" (()), Anyone, NO_BODY;
        OAUTH_RESOURCE: App, &[GET, HEAD, OPTIONS], "/.well-known/oauth-protected-resource/mcp" (()), Anyone, NO_BODY;
        // The refusal of a wrong method is an error of OAuth.
        REGISTER: App, ANY, "/register" (()), Anyone, 16 << 10;
        TOKEN: App, ANY, "/token" (()), Own(Credential::Client), 1 << 20;
        MCP: App, ANY, "/mcp" (()), Own(Credential::Bearer), 1 << 20;
        // The rest of the path is of git: `aula-git-server` reads it, and makes the link of a project.
        GIT: App, ANY, "/git/{...path}" (FilePath), Own(Credential::GitToken), STREAM;
        EMBED: Media, &[GET, HEAD], "/embed/{key}" (WatchPath), Own(Credential::Key), NO_BODY;
        // The answer to OPTIONS is the same for each key.
        WATCH_FILE: Media, &[GET, HEAD, OPTIONS], "/v/{key}/{site}/{...path}" (KeyFilePath), Own(Credential::Key), NO_BODY;
        PLAYER_FILE: Media, &[GET, HEAD], "/aula-npm/{version}/{...path}" (PlayerPath), Anyone, NO_BODY;
        SITE: Media, &[GET, HEAD], "/s/{site}/" (SitePath), Own(Credential::Grant), NO_BODY;
        SITE_FILE: Media, &[GET, HEAD], "/s/{site}/{...path}" (SiteFilePath), Own(Credential::Grant), NO_BODY;
        CARD: Media, &[GET, HEAD, OPTIONS], "/card/{token}/s/{site}/" (CardPath), Own(Credential::CardToken), NO_BODY;
        CARD_FILE: Media, &[GET, HEAD, OPTIONS], "/card/{token}/s/{site}/{...path}" (CardFilePath), Own(Credential::CardToken), NO_BODY;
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
    /// The SHA-256 of the picture.
    pub hash: String,
}

/// The path of a file of a site, for anyone with the key of one of its videos.
#[derive(Deserialize, Serialize)]
pub struct KeyFilePath {
    pub key: String,
    /// The id of the site.
    pub site: String,
    pub path: String,
}

/// The path of a file of the player of an aula version.
#[derive(Deserialize, Serialize)]
pub struct PlayerPath {
    pub version: String,
    pub path: String,
}

/// The path of the first page of a site.
#[derive(Deserialize, Serialize)]
pub struct SitePath {
    pub site: String,
}

/// The path of a file of a site.
#[derive(Deserialize, Serialize)]
pub struct SiteFilePath {
    pub site: String,
    pub path: String,
}

/// The path of the first page of a site, in the card of a chat.
#[derive(Deserialize, Serialize)]
pub struct CardPath {
    pub token: String,
    pub site: String,
}

/// The path of a file of a site, in the card of a chat.
#[derive(Deserialize, Serialize)]
pub struct CardFilePath {
    pub token: String,
    pub site: String,
    pub path: String,
}
