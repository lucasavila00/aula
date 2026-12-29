//! The routes of aula-cloud: each path that the server answers, who can ask for it, and who can keep its answer.
//!
//! [`routes!`](aula_inertia::routes!) says how to read a row. From the table come the match of a request, the guard,
//! the links of the server, and the declaration of the web app. So no other place has the text of a path.
//!
//! Each path with data of an organization starts with its address. The rows of no organization come first: an organization
//! cannot have an address that is the first part of one of them ([`is_reserved`]).

use aula_inertia::UNLIMITED;

use crate::typescript::Declaration;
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

    // The server for an agent. The handler checks the credential, which is of a person: each call names an organization.
    scope who: CredentialHolder, cache: Nobody {
        any "/token" => TOKEN(), needs: Credential::ClientSecret, max_body: MIB;
        any "/mcp" => MCP(), needs: Credential::Bearer, max_body: MIB;
    }

    // The organizations of a person.
    scope who: SignedInOrStranger, cache: Nobody {
        page "/" => ORGS() -> OrgsProps;
    }

    scope who: SignedIn, cache: Nobody {
        action "/actions/org/create" => CREATE_ORG(body: CreateOrg);
        action "/actions/sign-out" => SIGN_OUT(body: SignOut);
    }

    // The home page of an organization.
    scope who: PersonOrStranger, cache: Nobody {
        page "/{org}" => VIDEOS(path: OrgPath, query: SearchQuery) -> VideosProps;
        action "/{org}/actions/projects/show" => SHOW_PROJECTS(path: OrgPath, body: ShowProjects);
    }

    // The page of a public project.
    scope who: PersonOrStrangerIfListed, cache: Nobody {
        page "/{org}/projects/{address}" => PROJECT(path: ProjectPath) -> ProjectProps;
    }

    // The link of a video.
    scope who: PersonOrStrangerIfPublic, cache: Nobody {
        page "/{org}/v/{linkId}" => WATCH(path: WatchPath, query: VideoQuery) -> VideoProps;
    }

    // The rest of the web app.
    scope who: Person, cache: Nobody {
        // The project.
        page "/{org}/projects/{address}/settings" => PROJECT_SETTINGS(path: ProjectPath) -> ProjectSettingsProps;
        action "/{org}/actions/project/create" => CREATE_PROJECT(path: OrgPath, body: CreateProject);
        action "/{org}/actions/project/rename" => RENAME_PROJECT(path: OrgPath, body: RenameProject);

        // The drafts.
        page "/{org}/drafts" => ORG_DRAFTS(path: OrgPath, query: SearchQuery) -> OrgDraftsProps;
        page "/{org}/projects/{address}/drafts" => DRAFTS(path: ProjectPath, query: SearchQuery) -> BranchesProps;
        page "/{org}/projects/{address}/drafts/{...branch}" => DRAFT(path: BranchPath) -> BranchProps;
        page "/{org}/projects/{address}/revisions/{revision}/videos/{video}/{...branch}"
            => REVISION_VIDEO(path: RevisionVideoPath, query: VideoQuery) -> VideoProps;
        page "/{org}/projects/{address}/changes/{video}/{...branch}"
            => DRAFT_VIDEO_CHANGES(path: BranchVideoPath) -> VideoDiffProps;
        action "/{org}/actions/draft/rename" => RENAME_DRAFT(path: OrgPath, body: RenameDraft);
        action "/{org}/actions/draft/publish" => PUBLISH_DRAFT(path: OrgPath, body: PublishDraft);
        action "/{org}/actions/draft/close" => CLOSE_DRAFT(path: OrgPath, body: CloseDraft);

        // The published versions.
        page "/{org}/projects/{address}/history" => HISTORY(path: ProjectPath, query: SearchQuery) -> HistoryProps;
        page "/{org}/projects/{address}/history/{version}" => VERSION(path: VersionPath) -> VersionProps;
        page "/{org}/projects/{address}/history/{version}/videos/{video}"
            => VERSION_VIDEO(path: VersionVideoPath, query: VideoQuery) -> VideoProps;
        page "/{org}/projects/{address}/history/{version}/changes/{video}"
            => VERSION_VIDEO_CHANGES(path: VersionVideoPath) -> VideoDiffProps;

        // The commits.
        page "/{org}/projects/{address}/commits/{...branch}" => COMMITS(path: BranchPath) -> CommitsProps;
        page "/{org}/projects/{address}/commit/{commit}" => COMMIT(path: CommitPath) -> CommitProps;
        action "/{org}/actions/commits/show" => SHOW_COMMITS(path: OrgPath, body: ShowCommits);

        // The code.
        page "/{org}/projects/{address}/tree" => TREE_ROOT(path: ProjectPath) -> CodeProps;
        page "/{org}/projects/{address}/tree/{...path}" => TREE(path: CodePath) -> CodeProps;
        page "/{org}/projects/{address}/blob/{...path}" => BLOB(path: CodePath) -> CodeProps;
        // The bytes of a file at a ref: a picture on the Code page, Download and View raw.
        get "/{org}/projects/{address}/raw/{...path}" => RAW_CODE(path: CodePath);
        action "/{org}/actions/code-mode" => SET_CODE_MODE(path: OrgPath, body: SetCodeMode);

        // The runs of the builds and of the downloads.
        page "/{org}/runs" => RUNS(path: OrgPath, query: SearchQuery) -> RunsProps;
        page "/{org}/projects/{address}/runs" => PROJECT_RUNS(path: ProjectPath, query: SearchQuery) -> ProjectRunsProps;
        page "/{org}/projects/{address}/runs/{run}" => RUN(path: RunPath) -> RunProps;
        // The lines that the page of the run asks for: after those that it has.
        get "/{org}/projects/{address}/runs/{run}/log" => RUN_LOG(path: RunPath);
        get "/{org}/projects/{address}/runs/{run}/log.txt" => RAW_RUN_LOG(path: RunPath);
        action "/{org}/actions/runs/show" => SHOW_RUNS(path: OrgPath, body: ShowRuns);
        action "/{org}/actions/run/warnings" => SHOW_WARNINGS(path: OrgPath, body: ShowWarnings);
        action "/{org}/actions/run/stop" => STOP_RUN(path: OrgPath, body: RunAction);
        action "/{org}/actions/run/move-to-top" => MOVE_RUN_TO_TOP(path: OrgPath, body: RunAction);
        action "/{org}/actions/run/retry" => RETRY_RUN(path: OrgPath, body: Retry);

        // The MP4 files of the videos.
        page "/{org}/projects/{address}/downloads"
            => DOWNLOADS(path: ProjectPath, query: DownloadsQuery) -> DownloadsProps;
        get "/{org}/projects/{address}/downloads/{download}" => DOWNLOAD(path: DownloadPath);
        action "/{org}/actions/downloads/show" => SHOW_DOWNLOADS(path: OrgPath, body: ShowDownloads);

        // The issues of the published videos, and the threads of the drafts.
        page "/{org}/issues" => ORG_ISSUES(path: OrgPath, query: SearchQuery) -> OrgIssuesProps;
        page "/{org}/projects/{address}/issues" => ISSUES(path: ProjectPath, query: SearchQuery) -> IssuesProps;
        action "/{org}/actions/issue/write" => WRITE_ISSUE(path: OrgPath, body: WriteIssue);
        action "/{org}/actions/issue/close" => CLOSE_ISSUE(path: OrgPath, body: CloseIssue);
        action "/{org}/actions/issues/show" => SHOW_ISSUES(path: OrgPath, body: ShowIssues);
        action "/{org}/actions/issues/of-video" => SHOW_VIDEO_ISSUES(path: OrgPath, body: ShowVideoIssues);
        action "/{org}/actions/thread/start" => START_THREAD(path: OrgPath, body: StartThread);
        action "/{org}/actions/thread/write" => WRITE_MESSAGE(path: OrgPath, body: WriteMessage);

        // The activity.
        page "/{org}/activity" => ACTIVITY(path: OrgPath, query: SearchQuery) -> ActivityProps;
        action "/{org}/actions/activity/show" => SHOW_ACTIVITY(path: OrgPath, body: ShowActivity);
    }

    // What only an admin can do.
    scope who: Admin, cache: Nobody {
        page "/{org}/narration-urls" => NARRATION_URLS(path: OrgPath, query: SearchQuery) -> NarrationUrlsProps, needs: Right::NarrationUrls;
        action "/{org}/actions/narration-urls/show"
            => SHOW_NARRATION_URLS(path: OrgPath, body: ShowNarrationUrls), needs: Right::NarrationUrls;
        action "/{org}/actions/org/rename" => RENAME_ORG(path: OrgPath, body: RenameOrg), needs: Right::RenameOrg;
        action "/{org}/actions/project/archive" => ARCHIVE_PROJECT(path: OrgPath, body: ArchiveProject), needs: Right::ArchiveProject;
        action "/{org}/actions/project/visibility" => SET_VISIBILITY(path: OrgPath, body: SetVisibility), needs: Right::ChangeVisibility;
        page "/{org}/people" => PEOPLE(path: OrgPath, query: SearchQuery) -> PeopleProps, needs: Right::ChangeLevels;
        action "/{org}/actions/people/show" => SHOW_PEOPLE(path: OrgPath, body: ShowPeople), needs: Right::ChangeLevels;
        action "/{org}/actions/people/level" => SET_LEVEL(path: OrgPath, body: SetLevel), needs: Right::ChangeLevels;
    }

    // The servers for git and for the voices, the download of an MP4 file, and the player in another site. The handler
    // checks the credential.
    scope who: CredentialHolderInOrg, cache: Nobody {
        // The rest of the path is of git: `aula-git-server` reads it, and makes the link of a project.
        any "/{org}/git/{...path}" => GIT(path: GitPath), needs: Credential::GitToken, max_body: UNLIMITED;
        // The speech server of a narration URL (docs/contracts/speech-server.md).
        get "/{org}/speech/{secret}/voices" => NARRATION_VOICES(path: NarrationPath), needs: Credential::NarrationUrl;
        post "/{org}/speech/{secret}/speech"
            => NARRATION_SPEECH(path: NarrationPath), needs: Credential::NarrationUrl, max_body: 16 * KIB;
        // The MP4 file of a video, with the link that the tool `export` gives.
        get "/{org}/download/{token}" => DOWNLOAD_LINK(path: DownloadLinkPath), needs: Credential::DownloadToken;
        get "/{org}/embed/{linkId}" => EMBED(path: WatchPath), needs: Credential::LinkId;
    }

    // The page and the files of a video: for a person, in the card of a chat, and for anyone with its link.
    scope who: CredentialHolderInOrg, cache: BrowserOnly {
        get "/{org}/s/{site}/{...path}" => SITE_FILE(path: SiteFilePath), needs: Credential::Session;
        get | options "/{org}/card/{token}/s/{site}/{...path}" => CARD_FILE(path: CardFilePath), needs: Credential::CardToken;
    }

    scope who: CredentialHolderInOrg, cache: CdnAndBrowser {
        // The answer to OPTIONS is the same for each link id.
        get | options "/{org}/v/{linkId}/{site}/{...path}" => WATCH_FILE(path: LinkFilePath), needs: Credential::LinkId;
    }
}

/// Whether `address` cannot be the address of an organization: it is the first part of a path of no organization.
#[must_use]
pub fn is_reserved(address: &str) -> bool {
    ROUTES.iter().any(|row| row.path.split('/').nth(1) == Some(address))
}
