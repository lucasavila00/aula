//! The routes of aula-cloud: each path that the server answers, who can ask for it, and who can keep its answer.
//!
//! [`routes!`](aula_inertia::routes!) says how to read a row. From the table come the match of a request, the guard,
//! the links of the server, and the declaration of the web app. So no other place has the text of a path.
//!
//! Each path with data of an organization starts with its address. The rows of no organization come first: an organization
//! cannot have an address that is the first part of one of them ([`is_reserved`]).

use aula_cloud_rules::Right;
use aula_diagnostic::{KILOBYTE, MEGABYTE};

#[allow(clippy::wildcard_imports, reason = "the rows name most of the types")]
use crate::*;
use aula_inertia::{RouteKind, UNLIMITED};

const KB: usize = KILOBYTE as usize;
const MB: usize = MEGABYTE as usize;

aula_inertia::routes! {
    scope who: Anyone, cache: Nobody {
        get "/health" => HEALTH();

        // The sign-in of the web app.
        get "/login" => LOGIN();
        get "/callback" => CALLBACK();

        // The sign-in of an MCP client.
        get | options "/.well-known/oauth-authorization-server" => OAUTH_SERVER();
        get | options "/.well-known/oauth-protected-resource/mcp" => OAUTH_RESOURCE();
        get | post "/authorize" => AUTHORIZE(), max_body: MB;
        // The refusal of a wrong method is an error of OAuth.
        any "/register" => REGISTER(), max_body: 16 * KB;
    }

    // The files of the web app, of the CDN of aula and of the player.
    scope who: Anyone, cache: CdnAndBrowser {
        get "/app/{...path}" => APP_FILE(path: FilePath);
        get "/aula-cdn/{...path}" => CDN_FILE(path: FilePath);
        get "/aula-npm/{version}/{...path}" => PLAYER_FILE(path: PlayerPath);
    }

    // The server for an agent. The handler checks the credential, which is of a person: each call names an organization.
    scope who: CredentialHolder, cache: Nobody {
        any "/token" => TOKEN(), needs: Credential::ClientSecret, max_body: MB;
        any "/mcp" => MCP(), needs: Credential::Bearer, max_body: MB;
    }

    // The organizations of a person.
    scope who: SignedInOrStranger, cache: Nobody {
        page "/" => ORGS() -> OrgsProps;
    }

    scope who: SignedIn, cache: Nobody {
        // The settings of the person who asks. No path names another person.
        page "/-/settings" => PERSON_SETTINGS() -> PersonSettingsProps;
        action "/-/settings/actions/language" => SET_LANGUAGE(body: SetLanguage);
        action "/-/settings/actions/code-mode" => SET_CODE_MODE(body: SetCodeMode);
        action "/actions/org/create" => CREATE_ORG(body: CreateOrg);
        action "/actions/sign-out" => SIGN_OUT(body: SignOut);
    }

    // The Install Admin Panel: the settings of the install, its organizations, its people, and what the install admins did.
    scope who: InstallAdmin, cache: Nobody {
        page "/-/install-admin-panel" => INSTALL_SETTINGS() -> InstallSettingsProps;
        page "/-/install-admin-panel/organizations" => INSTALL_ORGS(query: ListQuery) -> InstallOrgsProps;
        page "/-/install-admin-panel/people" => INSTALL_PEOPLE(query: ListQuery) -> InstallPeopleProps;
        page "/-/install-admin-panel/activity" => INSTALL_ACTIVITY(query: CursorQuery) -> InstallActivityProps;
        action "/-/install-admin-panel/actions/settings/save" => SAVE_INSTALL_SETTINGS(body: InstallSettingsForm);
        action "/-/install-admin-panel/actions/organizations/owner" => SET_OWNER(body: SetOwner);
    }

    // The home page of an organization.
    scope who: PersonOrStranger, cache: Nobody {
        page "/{org}" => VIDEOS(path: OrgPath, query: ProjectsQuery) -> VideosProps;
    }

    // The page of a public project.
    scope who: PersonOrStrangerIfListed, cache: Nobody {
        page "/{org}/projects/{address}" => PROJECT(path: ProjectPath) -> ProjectProps;
    }

    // The link of a video.
    scope who: PersonOrStrangerIfPublic, cache: Nobody {
        page "/{org}/v/{linkId}" => WATCH(path: WatchPath, query: VideoQuery) -> VideoProps;
    }

    // The pages of the web app.
    scope who: Person, cache: Nobody {
        // The drafts.
        page "/{org}/drafts" => ORG_DRAFTS(path: OrgPath, query: SearchQuery) -> OrgDraftsProps;
        page "/{org}/projects/{address}/drafts" => DRAFTS(path: ProjectPath, query: DraftsQuery) -> BranchesProps;
        page "/{org}/projects/{address}/drafts/{...branch}" => DRAFT(path: BranchPath, query: DraftQuery) -> BranchProps;
        page "/{org}/projects/{address}/revisions/{revision}/videos/{localId}/{...branch}"
            => REVISION_VIDEO(path: RevisionVideoPath, query: RevisionVideoQuery) -> VideoProps;
        page "/{org}/projects/{address}/changes/{linkId}/{...branch}"
            => DRAFT_VIDEO_CHANGES(path: BranchVideoPath) -> VideoDiffProps;

        // The published versions.
        page "/{org}/projects/{address}/history" => HISTORY(path: ProjectPath, query: SearchQuery) -> HistoryProps;
        page "/{org}/projects/{address}/history/{version}" => VERSION(path: VersionPath, query: VersionQuery) -> VersionProps;
        page "/{org}/projects/{address}/history/{version}/videos/{localId}"
            => VERSION_VIDEO(path: VersionVideoPath, query: VideoQuery) -> VideoProps;
        page "/{org}/projects/{address}/history/{version}/changes/{linkId}"
            => VERSION_VIDEO_CHANGES(path: VersionChangesPath) -> VideoDiffProps;

        // The commits.
        page "/{org}/projects/{address}/commits/{...branch}/{commit}" => COMMIT(path: CommitPath) -> CommitProps;
        page "/{org}/projects/{address}/commits/{...branch}" => COMMITS(path: BranchPath, query: CursorQuery) -> CommitsProps;

        // The code.
        page "/{org}/projects/{address}/tree" => TREE_ROOT(path: ProjectPath) -> CodeProps;
        page "/{org}/projects/{address}/tree/{...path}" => TREE(path: CodePath) -> CodeProps;
        page "/{org}/projects/{address}/blob/{...path}" => BLOB(path: CodePath) -> CodeProps;
        // The bytes of a file at a ref: a picture on the Code page, Download and View raw.
        get "/{org}/projects/{address}/raw/{...path}" => RAW_CODE(path: CodePath);

        // The changed lines of one file: `FileLines`. `?old=<id>` is the file before the change and `?new=<id>` the file after
        // it. A new file has no `old`, and a deleted file has no `new`.
        get "/{org}/projects/{address}/lines" => CHANGED_LINES(path: ProjectPath);

        // The runs of the builds and of the downloads.
        page "/{org}/runs" => RUNS(path: OrgPath, query: ListQuery) -> RunsProps;
        page "/{org}/projects/{address}/runs" => PROJECT_RUNS(path: ProjectPath, query: ListQuery) -> ProjectRunsProps;
        page "/{org}/projects/{address}/runs/{run}" => RUN(path: RunPath, query: RunQuery) -> RunProps;
        // The lines that the page of the run asks for: after those that it has.
        get "/{org}/projects/{address}/runs/{run}/log" => RUN_LOG(path: RunPath);
        get "/{org}/projects/{address}/runs/{run}/log.txt" => RAW_RUN_LOG(path: RunPath);

        // The MP4 files of the videos.
        page "/{org}/projects/{address}/downloads"
            => DOWNLOADS(path: ProjectPath, query: DownloadsQuery) -> DownloadsProps;
        get "/{org}/projects/{address}/downloads/{download}" => DOWNLOAD(path: DownloadPath);

        // The issues of the published videos, and the comments on the drafts.
        page "/{org}/issues" => ORG_ISSUES(path: OrgPath, query: ListQuery) -> OrgIssuesProps;
        page "/{org}/projects/{address}/issues" => ISSUES(path: ProjectPath, query: IssuesQuery) -> IssuesProps;

        // The activity.
        page "/{org}/activity" => ACTIVITY(path: OrgPath, query: ActivityQuery) -> ActivityProps;

        // The use of the voices that cost money.
        page "/{org}/narration" => NARRATION(path: OrgPath, query: NarrationQuery) -> NarrationProps;

        page "/{org}/settings" => ORG_SETTINGS(path: OrgPath) -> OrgSettingsProps;
    }

    // What each role can do, a reader too.
    scope who: EachRole, cache: Nobody {
        action "/{org}/actions/issue/write" => WRITE_ISSUE(path: OrgPath, body: WriteIssue);
        action "/{org}/actions/comment/write" => WRITE_COMMENT(path: OrgPath, body: WriteComment);
        action "/{org}/actions/comment/answer" => ANSWER_COMMENT(path: OrgPath, body: AnswerComment);
        action "/{org}/actions/org/leave" => LEAVE_ORG(path: OrgPath, body: LeaveOrg);
    }

    // What needs a right.
    scope who: With, cache: Nobody {
        // The projects.
        page "/{org}/projects/{address}/settings"
            => PROJECT_SETTINGS(path: ProjectPath) -> ProjectSettingsProps, needs: Right::RenameProject;
        action "/{org}/actions/project/create" => CREATE_PROJECT(path: OrgPath, body: CreateProject), needs: Right::MakeProject;
        action "/{org}/actions/project/rename" => RENAME_PROJECT(path: OrgPath, body: RenameProject), needs: Right::RenameProject;
        action "/{org}/actions/project/archive" => ARCHIVE_PROJECT(path: OrgPath, body: ArchiveProject), needs: Right::ArchiveProject;
        action "/{org}/actions/project/visibility" => SET_VISIBILITY(path: OrgPath, body: SetVisibility), needs: Right::ChangeVisibility;
        // The copies of the repository on GitHub and GitLab.
        action "/{org}/actions/copy/make" => MAKE_COPY(path: OrgPath, body: MakeCopy), needs: Right::ChangeCopies;
        action "/{org}/actions/copy/now" => COPY_NOW(path: OrgPath, body: CopyAction), needs: Right::ChangeCopies;
        action "/{org}/actions/copy/remove" => REMOVE_COPY(path: OrgPath, body: CopyAction), needs: Right::ChangeCopies;

        // The drafts, the issues and the comments.
        action "/{org}/actions/draft/rename" => RENAME_DRAFT(path: OrgPath, body: RenameDraft), needs: Right::RenameDraft;
        action "/{org}/actions/draft/publish" => PUBLISH_DRAFT(path: OrgPath, body: PublishDraft), needs: Right::PublishDraft;
        action "/{org}/actions/draft/close" => CLOSE_DRAFT(path: OrgPath, body: CloseDraft), needs: Right::CloseDraft;
        action "/{org}/actions/issue/close" => CLOSE_ISSUE(path: OrgPath, body: CloseIssue), needs: Right::CloseIssue;
        action "/{org}/actions/comment/change" => CHANGE_COMMENT(path: OrgPath, body: ChangeComment), needs: Right::CloseComment;

        // The runs.
        action "/{org}/actions/run/stop" => STOP_RUN(path: OrgPath, body: RunAction), needs: Right::StopRun;
        action "/{org}/actions/run/move-to-top" => MOVE_RUN_TO_TOP(path: OrgPath, body: RunAction), needs: Right::MoveRun;
        action "/{org}/actions/run/retry" => RETRY_RUN(path: OrgPath, body: Retry), needs: Right::RetryRun;

        // The people and the settings of the organization.
        page "/{org}/people" => PEOPLE(path: OrgPath, query: ListQuery) -> PeopleProps, needs: Right::ChangeRoles;
        // The emails that the dialog **Add person** suggests.
        get "/{org}/people/known-emails" => KNOWN_EMAILS(path: OrgPath), needs: Right::AddMember;
        action "/{org}/actions/people/role" => SET_ROLE(path: OrgPath, body: SetRole), needs: Right::ChangeRoles;
        action "/{org}/actions/people/add" => ADD_MEMBER(path: OrgPath, body: AddMember), needs: Right::AddMember;
        action "/{org}/actions/people/remove" => REMOVE_MEMBER(path: OrgPath, body: RemoveMember), needs: Right::RemoveMember;
        action "/{org}/actions/org/auto-join" => SET_AUTO_JOIN(path: OrgPath, body: SetAutoJoin), needs: Right::ChangeOrgSettings;
        action "/{org}/actions/org/rename" => RENAME_ORG(path: OrgPath, body: RenameOrg), needs: Right::RenameOrg;
        action "/{org}/actions/org/transfer" => TRANSFER_ORG(path: OrgPath, body: TransferOrg), needs: Right::TransferOrg;
    }

    // The servers for git and for the voices, the download of an MP4 file, and the player in another site. The handler
    // checks the credential.
    scope who: CredentialHolderInOrg, cache: Nobody {
        // The rest of the path is of git: `aula-cloud-git` reads it, and makes the link of a project.
        any "/{org}/git/{...path}" => GIT(path: GitPath), needs: Credential::GitToken, max_body: UNLIMITED;
        // The speech server of a narration URL (docs/contracts/speech-server.md).
        get "/{org}/speech/{token}/voices" => NARRATION_VOICES(path: NarrationPath), needs: Credential::NarrationUrl;
        post "/{org}/speech/{token}/speech"
            => NARRATION_SPEECH(path: NarrationPath), needs: Credential::NarrationUrl, max_body: 16 * KB;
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

/// An action says which right it needs, or that each role can do it.
const _: () = {
    let mut at = 0;
    while at < ROUTES.len() {
        let row = &ROUTES[at];
        assert!(
            !matches!((row.kind, &row.who), (RouteKind::Action, Who::Person)),
            "an action is a row of `EachRole` or of `With`"
        );
        at += 1;
    }
};

/// Whether `address` cannot be the address of an organization: it is the first part of a path of no organization.
#[must_use]
pub fn is_reserved(address: &str) -> bool {
    ROUTES.iter().any(|row| row.path.split('/').nth(1) == Some(address))
}
