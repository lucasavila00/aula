//! The routes of aula-cloud: each path that the server answers, who can ask for it, and who can keep its answer.
//!
//! [`routes!`](aula_inertia::routes!) says how to read a row. From the table come the match of a request, the guard,
//! the links of the server, and the declaration of the web app. So no other place has the text of a path.

use aula_inertia::UNLIMITED;

use crate::typescript::File as Declaration;
#[allow(clippy::wildcard_imports, reason = "the rows name most of the types")]
use crate::*;

const KIB: usize = 1 << 10;
const MIB: usize = 1 << 20;

aula_inertia::routes! {
    scope who: Anyone, cache: Nobody {
        get "/health" => HEALTH();

        // The sign-in of the web app.
        get "/login" => LOGIN();
        get "/callback" => CALLBACK();

        // The sign-in of an MCP client.
        get | options "/.well-known/oauth-authorization-server" => OAUTH_SERVER();
        get | options "/.well-known/oauth-protected-resource/mcp" => OAUTH_RESOURCE();
        get | post "/authorize" => AUTHORIZE(), max_body: MIB;
        // The refusal of a wrong method is an error of OAuth.
        any "/register" => REGISTER(), max_body: 16 * KIB;
    }

    // The files of the web app, of the CDN of aula and of the player.
    scope who: Anyone, cache: CdnAndBrowser {
        get "/app/{...path}" => APP_FILE(path: FilePath);
        get "/aula-cdn/{...path}" => CDN_FILE(path: FilePath);
        get "/aula-npm/{version}/{...path}" => PLAYER_FILE(path: PlayerPath);
    }

    // The home page.
    scope who: PersonOrStranger, cache: Nobody {
        page "/" => VIDEOS() -> VideosProps;
        action "/actions/projects/show" => SHOW_PROJECTS(body: ShowProjects);
    }

    // The pages of a public project.
    scope who: PersonOrStrangerIfListed, cache: Nobody {
        page "/projects/{address}" => PROJECT(path: ProjectPath) -> ProjectProps;
        page "/projects/{address}/playlists/{playlist}" => PLAYLIST(path: PlaylistPath) -> PlaylistProps;
    }

    // The link of a video.
    scope who: PersonOrStrangerIfPublic, cache: Nobody {
        page "/v/{linkId}" => WATCH(path: WatchPath, query: VideoQuery) -> VideoProps;
    }

    // The rest of the web app.
    scope who: Person, cache: Nobody {
        // The project.
        page "/projects/{address}/settings" => PROJECT_SETTINGS(path: ProjectPath) -> ProjectSettingsProps;
        action "/actions/project/create" => CREATE_PROJECT(body: CreateProject);
        action "/actions/project/rename" => RENAME_PROJECT(body: RenameProject);

        // The drafts.
        page "/projects/{address}/drafts" => DRAFTS(path: ProjectPath) -> BranchesProps;
        page "/projects/{address}/drafts/{...branch}" => DRAFT(path: BranchPath) -> BranchProps;
        page "/projects/{address}/changes/{video}/{...branch}" => DRAFT_VIDEO(path: BranchVideoPath) -> VideoDiffProps;
        action "/actions/draft/rename" => RENAME_DRAFT(body: RenameDraft);
        action "/actions/draft/publish" => PUBLISH_DRAFT(body: PublishDraft);
        action "/actions/draft/close" => CLOSE_DRAFT(body: CloseDraft);

        // The published versions.
        page "/projects/{address}/history" => HISTORY(path: ProjectPath) -> HistoryProps;
        page "/projects/{address}/history/{version}" => VERSION(path: VersionPath) -> VersionProps;
        page "/projects/{address}/history/{version}/changes/{video}"
            => VERSION_VIDEO(path: VersionVideoPath) -> VideoDiffProps;

        // The commits.
        page "/projects/{address}/commits/{...branch}" => COMMITS(path: BranchPath) -> CommitsProps;
        page "/projects/{address}/commit/{commit}" => COMMIT(path: CommitPath) -> CommitProps;
        page "/projects/{address}/commit/{commit}/playlists/{playlist}"
            => COMMIT_PLAYLIST(path: CommitPlaylistPath) -> PlaylistProps;
        page "/projects/{address}/commit/{commit}/videos/{video}"
            => COMMIT_VIDEO(path: CommitVideoPath, query: VideoQuery) -> VideoProps;
        action "/actions/commits/show" => SHOW_COMMITS(body: ShowCommits);

        // The code.
        page "/projects/{address}/tree" => TREE_ROOT(path: ProjectPath) -> CodeProps;
        page "/projects/{address}/tree/{...path}" => TREE(path: CodePath) -> CodeProps;
        page "/projects/{address}/blob/{...path}" => BLOB(path: CodePath) -> CodeProps;
        // The bytes of a file at a ref: a picture on the Code page, Download and View raw.
        get "/projects/{address}/raw/{...path}" => RAW_CODE(path: CodePath);
        action "/actions/code-mode" => SET_CODE_MODE(body: SetCodeMode);

        // The builds.
        page "/builds" => BUILDS() -> BuildsProps;
        page "/projects/{address}/builds" => PROJECT_BUILDS(path: ProjectPath) -> ProjectBuildsProps;
        page "/projects/{address}/builds/{commit}/{n}" => BUILD(path: BuildPath) -> BuildProps;
        // The lines that the page of the build asks for: after those that it has.
        get "/projects/{address}/builds/{commit}/{n}/log" => BUILD_LOG(path: BuildPath);
        get "/projects/{address}/builds/{commit}/{n}/log.txt" => RAW_BUILD_LOG(path: BuildPath);
        action "/actions/builds/show" => SHOW_BUILDS(body: ShowBuilds);
        action "/actions/build/warnings" => SHOW_WARNINGS(body: ShowWarnings);
        action "/actions/build/retry" => RETRY_BUILD(body: RetryBuild);
        action "/actions/build/stop" => STOP_BUILD(body: BuildAction);
        action "/actions/build/restart" => RESTART_BUILD(body: RestartBuild);
        action "/actions/build/move-to-top" => MOVE_BUILD_TO_TOP(body: BuildAction);

        // The MP4 files of the videos.
        page "/projects/{address}/downloads"
            => DOWNLOADS(path: ProjectPath, query: DownloadsQuery) -> DownloadsProps;
        get "/projects/{address}/downloads/{file}" => DOWNLOAD(path: DownloadPath);
        action "/actions/downloads/show" => SHOW_DOWNLOADS(body: ShowDownloads);
        action "/actions/download/stop" => STOP_DOWNLOAD(body: DownloadAction);
        action "/actions/download/move-to-top" => MOVE_DOWNLOAD_TO_TOP(body: DownloadAction);

        // The issues of the published videos, and the threads of the drafts.
        page "/projects/{address}/issues" => ISSUES(path: ProjectPath) -> IssuesProps;
        action "/actions/issue/write" => WRITE_ISSUE(body: WriteIssue);
        action "/actions/issue/close" => CLOSE_ISSUE(body: CloseIssue);
        action "/actions/issues/show" => SHOW_ISSUES(body: ShowIssues);
        action "/actions/issues/closed" => SHOW_CLOSED_ISSUES(body: ShowClosedIssues);
        action "/actions/thread/start" => START_THREAD(body: StartThread);
        action "/actions/thread/write" => WRITE_MESSAGE(body: WriteMessage);

        // The people.
        page "/activity" => ACTIVITY() -> ActivityProps;
        page "/people" => PEOPLE() -> PeopleProps;
        action "/actions/activity/show" => SHOW_ACTIVITY(body: ShowActivity);
        action "/actions/people/show" => SHOW_PEOPLE(body: ShowPeople);
        action "/actions/sign-out" => SIGN_OUT(body: SignOut);
    }

    // What only an admin can do.
    scope who: Admin, cache: Nobody {
        page "/narration-urls" => NARRATION_URLS() -> NarrationUrlsProps, needs: Right::NarrationUrls;
        action "/actions/narration-urls/show"
            => SHOW_NARRATION_URLS(body: ShowNarrationUrls), needs: Right::NarrationUrls;
        action "/actions/project/archive" => ARCHIVE_PROJECT(body: ArchiveProject), needs: Right::ArchiveProject;
        action "/actions/project/visibility" => SET_VISIBILITY(body: SetVisibility), needs: Right::ChangeVisibility;
        action "/actions/people/level" => SET_LEVEL(body: SetLevel), needs: Right::ChangeLevels;
        action "/actions/archived-projects" => SET_SHOW_ARCHIVED(body: SetShowArchived), needs: Right::ShowArchived;
    }

    // The servers for an agent, for git and for the voices, the download of an MP4 file, and the player in another site. The handler checks the credential.
    scope who: CredentialHolder, cache: Nobody {
        any "/token" => TOKEN(), needs: Credential::ClientSecret, max_body: MIB;
        any "/mcp" => MCP(), needs: Credential::Bearer, max_body: MIB;
        // The rest of the path is of git: `aula-git-server` reads it, and makes the link of a project.
        any "/git/{...path}" => GIT(path: FilePath), needs: Credential::GitToken, max_body: UNLIMITED;
        // The speech server of a narration URL (docs/contracts/speech-server.md).
        get "/speech/{secret}/voices" => NARRATION_VOICES(path: NarrationPath), needs: Credential::NarrationUrl;
        post "/speech/{secret}/speech"
            => NARRATION_SPEECH(path: NarrationPath), needs: Credential::NarrationUrl, max_body: 16 * KIB;
        // The MP4 file of a video, with the link that the tool `export` gives.
        get "/download/{token}" => DOWNLOAD_LINK(path: DownloadLinkPath), needs: Credential::DownloadToken;
        get "/embed/{linkId}" => EMBED(path: WatchPath), needs: Credential::LinkId;
    }

    // The page and the files of a video: for a person, in the card of a chat, and for anyone with its link.
    scope who: CredentialHolder, cache: BrowserOnly {
        get "/s/{site}/{...path}" => SITE_FILE(path: SiteFilePath), needs: Credential::Session;
        get | options "/card/{token}/s/{site}/{...path}" => CARD_FILE(path: CardFilePath), needs: Credential::CardToken;
    }

    scope who: CredentialHolder, cache: CdnAndBrowser {
        // The answer to OPTIONS is the same for each link id.
        get | options "/v/{linkId}/{site}/{...path}" => WATCH_FILE(path: LinkFilePath), needs: Credential::LinkId;
    }
}
