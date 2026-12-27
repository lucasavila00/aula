//! The routes of aula-cloud: each path that the server answers, who can ask for it, and who can keep its answer.
//!
//! [`routes!`](aula_inertia::routes!) says how to read a row. From the table come the match of a request, the guard,
//! the links of the server, and the declaration of the web app. So no other place has the text of a path.
//!
//! Each path with data of a space starts with the address of the space. The rows of no space come first: a space cannot
//! have an address that is the first part of one of them ([`is_reserved`]).

use aula_inertia::UNLIMITED;

use crate::typescript::Declaration;
#[allow(clippy::wildcard_imports, reason = "the rows name most of the types")]
use crate::*;

const KIB: usize = 1 << 10;
const MIB: usize = 1 << 20;

aula_inertia::routes! {
    // The paths of no space. A new one starts with `/-/`: the address of a space starts with a letter or a digit.
    scope who: Anyone, cache: Nobody {
        page "/" => SPACES() -> SpacesProps;
        get "/health" => HEALTH();
        // The end of each sign-in at a provider.
        get "/callback" => CALLBACK();
    }

    // The files of the web app, of the CDN of aula and of the player.
    scope who: Anyone, cache: CdnAndBrowser {
        get "/app/{...path}" => APP_FILE(path: FilePath);
        get "/aula-cdn/{...path}" => CDN_FILE(path: FilePath);
        get "/aula-npm/{version}/{...path}" => PLAYER_FILE(path: PlayerPath);
    }

    scope who: AnyoneInSpace, cache: Nobody {
        // The sign-in of the web app.
        get "/{space}/login" => LOGIN(path: SpacePath);

        // The sign-in of an MCP client.
        get | options "/.well-known/oauth-authorization-server/{space}" => OAUTH_SERVER(path: SpacePath);
        get | options "/.well-known/oauth-protected-resource/{space}/mcp" => OAUTH_RESOURCE(path: SpacePath);
        get | post "/{space}/authorize" => AUTHORIZE(path: SpacePath), max_body: MIB;
        // The refusal of a wrong method is an error of OAuth.
        any "/{space}/register" => REGISTER(path: SpacePath), max_body: 16 * KIB;
    }

    // The home page of a space.
    scope who: PersonOrStranger, cache: Nobody {
        page "/{space}" => VIDEOS(path: SpacePath) -> VideosProps;
        action "/{space}/actions/projects/show" => SHOW_PROJECTS(path: SpacePath, body: ShowProjects);
    }

    // The pages of a public project.
    scope who: PersonOrStrangerIfListed, cache: Nobody {
        page "/{space}/projects/{address}" => PROJECT(path: ProjectPath) -> ProjectProps;
        page "/{space}/projects/{address}/playlists/{playlist}" => PLAYLIST(path: PlaylistPath) -> PlaylistProps;
    }

    // The link of a video.
    scope who: PersonOrStrangerIfPublic, cache: Nobody {
        page "/{space}/v/{linkId}" => WATCH(path: WatchPath, query: VideoQuery) -> VideoProps;
    }

    // The rest of the web app.
    scope who: Person, cache: Nobody {
        // The project.
        page "/{space}/projects/{address}/settings" => PROJECT_SETTINGS(path: ProjectPath) -> ProjectSettingsProps;
        action "/{space}/actions/project/create" => CREATE_PROJECT(path: SpacePath, body: CreateProject);
        action "/{space}/actions/project/rename" => RENAME_PROJECT(path: SpacePath, body: RenameProject);

        // The drafts.
        page "/{space}/projects/{address}/drafts" => DRAFTS(path: ProjectPath) -> BranchesProps;
        page "/{space}/projects/{address}/drafts/{...branch}" => DRAFT(path: BranchPath) -> BranchProps;
        page "/{space}/projects/{address}/changes/{video}/{...branch}" => DRAFT_VIDEO(path: BranchVideoPath) -> VideoDiffProps;
        action "/{space}/actions/draft/rename" => RENAME_DRAFT(path: SpacePath, body: RenameDraft);
        action "/{space}/actions/draft/publish" => PUBLISH_DRAFT(path: SpacePath, body: PublishDraft);
        action "/{space}/actions/draft/close" => CLOSE_DRAFT(path: SpacePath, body: CloseDraft);

        // The published versions.
        page "/{space}/projects/{address}/history" => HISTORY(path: ProjectPath) -> HistoryProps;
        page "/{space}/projects/{address}/history/{version}" => VERSION(path: VersionPath) -> VersionProps;
        page "/{space}/projects/{address}/history/{version}/changes/{video}"
            => VERSION_VIDEO(path: VersionVideoPath) -> VideoDiffProps;

        // The commits.
        page "/{space}/projects/{address}/commits/{...branch}" => COMMITS(path: BranchPath) -> CommitsProps;
        page "/{space}/projects/{address}/commit/{commit}" => COMMIT(path: CommitPath) -> CommitProps;
        page "/{space}/projects/{address}/commit/{commit}/playlists/{playlist}"
            => COMMIT_PLAYLIST(path: CommitPlaylistPath) -> PlaylistProps;
        page "/{space}/projects/{address}/commit/{commit}/videos/{video}"
            => COMMIT_VIDEO(path: CommitVideoPath, query: VideoQuery) -> VideoProps;
        action "/{space}/actions/commits/show" => SHOW_COMMITS(path: SpacePath, body: ShowCommits);

        // The code.
        page "/{space}/projects/{address}/tree" => TREE_ROOT(path: ProjectPath) -> CodeProps;
        page "/{space}/projects/{address}/tree/{...path}" => TREE(path: CodePath) -> CodeProps;
        page "/{space}/projects/{address}/blob/{...path}" => BLOB(path: CodePath) -> CodeProps;
        // The bytes of a file at a ref: a picture on the Code page, Download and View raw.
        get "/{space}/projects/{address}/raw/{...path}" => RAW_CODE(path: CodePath);
        action "/{space}/actions/code-mode" => SET_CODE_MODE(path: SpacePath, body: SetCodeMode);

        // The builds.
        page "/{space}/builds" => BUILDS(path: SpacePath) -> BuildsProps;
        page "/{space}/projects/{address}/builds" => PROJECT_BUILDS(path: ProjectPath) -> ProjectBuildsProps;
        page "/{space}/projects/{address}/builds/{commit}/{n}" => BUILD(path: BuildPath) -> BuildProps;
        // The lines that the page of the build asks for: after those that it has.
        get "/{space}/projects/{address}/builds/{commit}/{n}/log" => BUILD_LOG(path: BuildPath);
        get "/{space}/projects/{address}/builds/{commit}/{n}/log.txt" => RAW_BUILD_LOG(path: BuildPath);
        action "/{space}/actions/builds/show" => SHOW_BUILDS(path: SpacePath, body: ShowBuilds);
        action "/{space}/actions/build/warnings" => SHOW_WARNINGS(path: SpacePath, body: ShowWarnings);
        action "/{space}/actions/build/retry" => RETRY_BUILD(path: SpacePath, body: RetryBuild);
        action "/{space}/actions/build/stop" => STOP_BUILD(path: SpacePath, body: BuildAction);
        action "/{space}/actions/build/restart" => RESTART_BUILD(path: SpacePath, body: RestartBuild);
        action "/{space}/actions/build/move-to-top" => MOVE_BUILD_TO_TOP(path: SpacePath, body: BuildAction);

        // The MP4 files of the videos.
        page "/{space}/projects/{address}/downloads"
            => DOWNLOADS(path: ProjectPath, query: DownloadsQuery) -> DownloadsProps;
        get "/{space}/projects/{address}/downloads/{file}" => DOWNLOAD(path: DownloadPath);
        action "/{space}/actions/downloads/show" => SHOW_DOWNLOADS(path: SpacePath, body: ShowDownloads);
        action "/{space}/actions/download/stop" => STOP_DOWNLOAD(path: SpacePath, body: DownloadAction);
        action "/{space}/actions/download/move-to-top" => MOVE_DOWNLOAD_TO_TOP(path: SpacePath, body: DownloadAction);

        // The issues of the published videos, and the threads of the drafts.
        page "/{space}/projects/{address}/issues" => ISSUES(path: ProjectPath) -> IssuesProps;
        action "/{space}/actions/issue/write" => WRITE_ISSUE(path: SpacePath, body: WriteIssue);
        action "/{space}/actions/issue/close" => CLOSE_ISSUE(path: SpacePath, body: CloseIssue);
        action "/{space}/actions/issues/show" => SHOW_ISSUES(path: SpacePath, body: ShowIssues);
        action "/{space}/actions/issues/closed" => SHOW_CLOSED_ISSUES(path: SpacePath, body: ShowClosedIssues);
        action "/{space}/actions/thread/start" => START_THREAD(path: SpacePath, body: StartThread);
        action "/{space}/actions/thread/write" => WRITE_MESSAGE(path: SpacePath, body: WriteMessage);

        // The people.
        page "/{space}/activity" => ACTIVITY(path: SpacePath) -> ActivityProps;
        page "/{space}/people" => PEOPLE(path: SpacePath) -> PeopleProps;
        action "/{space}/actions/activity/show" => SHOW_ACTIVITY(path: SpacePath, body: ShowActivity);
        action "/{space}/actions/people/show" => SHOW_PEOPLE(path: SpacePath, body: ShowPeople);
        action "/{space}/actions/sign-out" => SIGN_OUT(path: SpacePath, body: SignOut);
    }

    // What only an admin can do.
    scope who: Admin, cache: Nobody {
        page "/{space}/narration-urls" => NARRATION_URLS(path: SpacePath) -> NarrationUrlsProps, needs: Right::NarrationUrls;
        action "/{space}/actions/narration-urls/show"
            => SHOW_NARRATION_URLS(path: SpacePath, body: ShowNarrationUrls), needs: Right::NarrationUrls;
        action "/{space}/actions/project/archive" => ARCHIVE_PROJECT(path: SpacePath, body: ArchiveProject), needs: Right::ArchiveProject;
        action "/{space}/actions/project/visibility" => SET_VISIBILITY(path: SpacePath, body: SetVisibility), needs: Right::ChangeVisibility;
        action "/{space}/actions/people/level" => SET_LEVEL(path: SpacePath, body: SetLevel), needs: Right::ChangeLevels;
        action "/{space}/actions/archived-projects" => SET_SHOW_ARCHIVED(path: SpacePath, body: SetShowArchived), needs: Right::ShowArchived;
    }

    // The servers for an agent, for git and for the voices, the download of an MP4 file, and the player in another site. The handler checks the credential.
    scope who: CredentialHolder, cache: Nobody {
        any "/{space}/token" => TOKEN(path: SpacePath), needs: Credential::ClientSecret, max_body: MIB;
        any "/{space}/mcp" => MCP(path: SpacePath), needs: Credential::Bearer, max_body: MIB;
        // The rest of the path is of git: `aula-git-server` reads it, and makes the link of a project.
        any "/{space}/git/{...path}" => GIT(path: GitPath), needs: Credential::GitToken, max_body: UNLIMITED;
        // The speech server of a narration URL (docs/contracts/speech-server.md).
        get "/{space}/speech/{secret}/voices" => NARRATION_VOICES(path: NarrationPath), needs: Credential::NarrationUrl;
        post "/{space}/speech/{secret}/speech"
            => NARRATION_SPEECH(path: NarrationPath), needs: Credential::NarrationUrl, max_body: 16 * KIB;
        // The MP4 file of a video, with the link that the tool `export` gives.
        get "/{space}/download/{token}" => DOWNLOAD_LINK(path: DownloadLinkPath), needs: Credential::DownloadToken;
        get "/{space}/embed/{linkId}" => EMBED(path: WatchPath), needs: Credential::LinkId;
    }

    // The page and the files of a video: for a person, in the card of a chat, and for anyone with its link.
    scope who: CredentialHolder, cache: BrowserOnly {
        get "/{space}/s/{site}/{...path}" => SITE_FILE(path: SiteFilePath), needs: Credential::Session;
        get | options "/{space}/card/{token}/s/{site}/{...path}" => CARD_FILE(path: CardFilePath), needs: Credential::CardToken;
    }

    scope who: CredentialHolder, cache: CdnAndBrowser {
        // The answer to OPTIONS is the same for each link id.
        get | options "/{space}/v/{linkId}/{site}/{...path}" => WATCH_FILE(path: LinkFilePath), needs: Credential::LinkId;
    }
}

/// Whether `address` cannot be the address of a space: it is the first part of a path of no space.
#[must_use]
pub fn is_reserved(address: &str) -> bool {
    ROUTES.iter().any(|row| row.path.split('/').nth(1) == Some(address))
}
