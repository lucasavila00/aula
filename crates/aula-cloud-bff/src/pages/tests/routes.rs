//! Each row of the table of the routes (`aula-cloud-contract/src/routes.rs`), through the router: its link, and who can
//! ask, and who can keep the answer.

use aula_cloud_contract::*;
use aula_cloud_rules::Role;
use aula_contract::PLAYER_FOLDER;
use aula_inertia::{Cache, Route, RouteKind};
use axum::http::Method;
use serde::Serialize;
use serde::de::DeserializeOwned;

use super::strangers::{Answer, Finance};
use super::*;

/// A stranger, a member of `acme` with each role, and an install admin who is no member.
const PEOPLE_WHO_ASK: [&str; 6] = ["none", "rita", "bruno", "dora", "ana", "maria"];
/// The rows that a reader cannot use. A new row for a right is here, or the test fails.
const OF_WRITERS: [Name; 11] = [
    Name::PROJECT_SETTINGS,
    Name::CREATE_PROJECT,
    Name::RENAME_PROJECT,
    Name::RENAME_DRAFT,
    Name::PUBLISH_DRAFT,
    Name::CLOSE_DRAFT,
    Name::CLOSE_ISSUE,
    Name::CHANGE_COMMENT,
    Name::RETRY_RUN,
    Name::STOP_RUN,
    Name::MOVE_RUN_TO_TOP,
];
/// The rows that a writer cannot use.
const OF_ADMINS: [Name; 11] = [
    Name::ARCHIVE_PROJECT,
    Name::SET_VISIBILITY,
    Name::MAKE_COPY,
    Name::COPY_NOW,
    Name::REMOVE_COPY,
    Name::PEOPLE,
    Name::KNOWN_EMAILS,
    Name::SET_ROLE,
    Name::ADD_MEMBER,
    Name::REMOVE_MEMBER,
    Name::SET_AUTO_JOIN,
];
/// The rows that an admin cannot use.
const OF_OWNERS: [Name; 2] = [Name::RENAME_ORG, Name::TRANSFER_ORG];
/// The actions that each role can use.
const OF_READERS: [Name; 4] =
    [Name::WRITE_ISSUE, Name::WRITE_COMMENT, Name::ANSWER_COMMENT, Name::LEAVE_ORG];
/// The page of each action.
const FROM: &str = "http://app.test/acme/people";
const TO_SIGN_IN: &str = "/login?next=";
/// The rows whose files each cache can keep, the CDN too. A new row here is a file that anyone can read for one year.
const KEPT_BY_ANYONE: [Name; 4] =
    [Name::APP_FILE, Name::CDN_FILE, Name::PLAYER_FILE, Name::WATCH_FILE];
/// The rows whose files only the browser can keep.
const KEPT_BY_THE_BROWSER: [Name; 2] = [Name::SITE_FILE, Name::CARD_FILE];
const BY_ANYONE: &str = "public, max-age=31536000, immutable";
const BY_THE_BROWSER: &str = "private, max-age=31536000, immutable";
const BY_NOBODY: &str = "private, no-store";
/// A file of aula's CDN. Its key has no hash, and it never changes: no file of the CDN does.
const OF_CDN: &str = "aula-voice/models/aula-voice-george/NOTICE";
/// A file of a video. Its name has a hash.
const OF_VIDEO: &str = "a1-bell-01234567.wav";

/// A link of a row, and whether the row has a path.
type Example = (String, Box<dyn Fn(&str) -> bool>);

/// The link of the row for `params`. The row reads it back.
fn link<P: Serialize + DeserializeOwned>(
    href: impl Fn(&P) -> String,
    read: impl Fn(&str) -> Option<P> + 'static,
    params: P,
) -> Example {
    let link = href(&params);
    let back = read(&link).unwrap_or_else(|| panic!("the row does not read {link}"));
    assert_eq!(serde_json::to_value(back).unwrap(), serde_json::to_value(params).unwrap());
    (link, Box::new(move |path| read(path).is_some()))
}

/// Links of the project `address` of `Finance`.
pub struct Examples<'a> {
    pub finance: &'a Finance,
    pub org: &'a str,
    pub address: &'a str,
    pub link_id: &'a str,
    /// The number of a download.
    pub download: i64,
}

impl Examples<'_> {
    /// A new row does not compile with no example here.
    pub fn of(&self, name: Name) -> Example {
        macro_rules! page {
            ($row:ident, $params:expr) => {
                link(
                    |params| $row.href(params, &Default::default()),
                    |path| $row.read(path),
                    $params,
                )
            };
        }
        macro_rules! endpoint {
            ($row:ident, $params:expr) => {
                link(|params| $row.href(params), |path| $row.read(path), $params)
            };
        }
        macro_rules! action {
            ($row:ident) => {{
                let link = $row.href(&OrgPath { org: self.org.to_owned() });
                let same = link.clone();
                (link, Box::new(move |path| path == same))
            }};
        }
        macro_rules! action_of_app {
            ($row:ident) => {{
                let link = $row.href(&());
                let same = link.clone();
                (link, Box::new(move |path| path == same))
            }};
        }
        let of_org = || OrgPath { org: self.org.to_owned() };
        let (org, address) = (self.org.to_owned(), self.address.to_owned());
        let (commit, run) = (CommitId::parse(&self.finance.main).unwrap(), self.finance.run);
        let branch = "ana/more-bonds".to_owned();
        let video = "bonds".to_owned();
        let (link_id, site) = (self.link_id.to_owned(), self.finance.site.clone());
        let (path, token) = (format!("bonds/{OF_VIDEO}"), "none".to_owned());
        let file = |path: &str| FilePath { path: path.to_owned() };
        match name {
            Name::ORGS => page!(ORGS, ()),
            Name::VIDEOS => page!(VIDEOS, of_org()),
            Name::PROJECT => page!(PROJECT, ProjectPath { org, address }),
            Name::DRAFTS => page!(DRAFTS, ProjectPath { org, address }),
            Name::DRAFT => page!(DRAFT, BranchPath { org, address, branch }),
            Name::REVISION_VIDEO => {
                let params =
                    RevisionVideoPath { org, address, revision: 1, local_id: video, branch };
                page!(REVISION_VIDEO, params)
            }
            Name::DRAFT_VIDEO_CHANGES => {
                page!(DRAFT_VIDEO_CHANGES, BranchVideoPath { org, address, link_id, branch })
            }
            Name::COMMITS => page!(COMMITS, BranchPath { org, address, branch }),
            Name::COMMIT => {
                page!(COMMIT, CommitPath { org, address, branch: "main".to_owned(), commit })
            }
            Name::HISTORY => page!(HISTORY, ProjectPath { org, address }),
            Name::VERSION => page!(VERSION, VersionPath { org, address, version: 1 }),
            Name::VERSION_VIDEO => {
                let params = VersionVideoPath { org, address, version: 1, local_id: video };
                page!(VERSION_VIDEO, params)
            }
            Name::VERSION_VIDEO_CHANGES => {
                page!(
                    VERSION_VIDEO_CHANGES,
                    VersionChangesPath { org, address, version: 1, link_id }
                )
            }
            Name::ISSUES => page!(ISSUES, ProjectPath { org, address }),
            Name::DOWNLOADS => page!(DOWNLOADS, ProjectPath { org, address }),
            Name::PROJECT_SETTINGS => page!(PROJECT_SETTINGS, ProjectPath { org, address }),
            Name::TREE_ROOT => page!(TREE_ROOT, ProjectPath { org, address }),
            Name::TREE => page!(TREE, CodePath { org, address, path: "main/videos".to_owned() }),
            Name::BLOB => {
                page!(BLOB, CodePath { org, address, path: "main/videos/index.ts".to_owned() })
            }
            Name::PROJECT_RUNS => page!(PROJECT_RUNS, ProjectPath { org, address }),
            Name::RUN => page!(RUN, RunPath { org, address, run }),
            Name::RUNS => page!(RUNS, of_org()),
            Name::ACTIVITY => page!(ACTIVITY, of_org()),
            Name::ORG_DRAFTS => page!(ORG_DRAFTS, of_org()),
            Name::ORG_ISSUES => page!(ORG_ISSUES, of_org()),
            Name::NARRATION => page!(NARRATION, of_org()),
            Name::PEOPLE => page!(PEOPLE, of_org()),
            Name::ORG_SETTINGS => page!(ORG_SETTINGS, of_org()),
            Name::WATCH => page!(WATCH, WatchPath { org, link_id }),
            Name::INSTALL_SETTINGS => page!(INSTALL_SETTINGS, ()),
            Name::INSTALL_ORGS => page!(INSTALL_ORGS, ()),
            Name::INSTALL_PEOPLE => page!(INSTALL_PEOPLE, ()),
            Name::INSTALL_ACTIVITY => page!(INSTALL_ACTIVITY, ()),
            Name::SAVE_INSTALL_SETTINGS => action_of_app!(SAVE_INSTALL_SETTINGS),
            Name::SET_OWNER => action_of_app!(SET_OWNER),
            Name::PERSON_SETTINGS => page!(PERSON_SETTINGS, ()),
            Name::SET_LANGUAGE => action_of_app!(SET_LANGUAGE),
            Name::SET_CODE_MODE => action_of_app!(SET_CODE_MODE),
            Name::CREATE_ORG => action_of_app!(CREATE_ORG),
            Name::RENAME_ORG => action!(RENAME_ORG),
            Name::CREATE_PROJECT => action!(CREATE_PROJECT),
            Name::RENAME_PROJECT => action!(RENAME_PROJECT),
            Name::ARCHIVE_PROJECT => action!(ARCHIVE_PROJECT),
            Name::SET_VISIBILITY => action!(SET_VISIBILITY),
            Name::MAKE_COPY => action!(MAKE_COPY),
            Name::COPY_NOW => action!(COPY_NOW),
            Name::REMOVE_COPY => action!(REMOVE_COPY),
            Name::RENAME_DRAFT => action!(RENAME_DRAFT),
            Name::PUBLISH_DRAFT => action!(PUBLISH_DRAFT),
            Name::CLOSE_DRAFT => action!(CLOSE_DRAFT),
            Name::WRITE_ISSUE => action!(WRITE_ISSUE),
            Name::CLOSE_ISSUE => action!(CLOSE_ISSUE),
            Name::WRITE_COMMENT => action!(WRITE_COMMENT),
            Name::ANSWER_COMMENT => action!(ANSWER_COMMENT),
            Name::CHANGE_COMMENT => action!(CHANGE_COMMENT),
            Name::SET_ROLE => action!(SET_ROLE),
            Name::ADD_MEMBER => action!(ADD_MEMBER),
            Name::REMOVE_MEMBER => action!(REMOVE_MEMBER),
            Name::LEAVE_ORG => action!(LEAVE_ORG),
            Name::SET_AUTO_JOIN => action!(SET_AUTO_JOIN),
            Name::TRANSFER_ORG => action!(TRANSFER_ORG),
            Name::RETRY_RUN => action!(RETRY_RUN),
            Name::STOP_RUN => action!(STOP_RUN),
            Name::MOVE_RUN_TO_TOP => action!(MOVE_RUN_TO_TOP),
            Name::SIGN_OUT => action_of_app!(SIGN_OUT),
            Name::HEALTH => endpoint!(HEALTH, ()),
            Name::APP_FILE => endpoint!(APP_FILE, file(OF_APP)),
            Name::CDN_FILE => endpoint!(CDN_FILE, file(OF_CDN)),
            Name::RAW_CODE => {
                endpoint!(
                    RAW_CODE,
                    CodePath { org, address, path: "main/videos/index.ts".to_owned() }
                )
            }
            Name::DOWNLOAD => {
                endpoint!(DOWNLOAD, DownloadPath { org, address, download: self.download })
            }
            Name::DOWNLOAD_LINK => endpoint!(DOWNLOAD_LINK, DownloadLinkPath { org, token }),
            Name::KNOWN_EMAILS => endpoint!(KNOWN_EMAILS, of_org()),
            Name::CHANGED_LINES => endpoint!(CHANGED_LINES, ProjectPath { org, address }),
            Name::RUN_LOG => endpoint!(RUN_LOG, RunPath { org, address, run }),
            Name::RAW_RUN_LOG => endpoint!(RAW_RUN_LOG, RunPath { org, address, run }),
            Name::LOGIN => endpoint!(LOGIN, ()),
            Name::CALLBACK => endpoint!(CALLBACK, ()),
            Name::AUTHORIZE => endpoint!(AUTHORIZE, ()),
            Name::OAUTH_SERVER => endpoint!(OAUTH_SERVER, ()),
            Name::OAUTH_RESOURCE => endpoint!(OAUTH_RESOURCE, ()),
            Name::REGISTER => endpoint!(REGISTER, ()),
            Name::TOKEN => endpoint!(TOKEN, ()),
            Name::MCP => endpoint!(MCP, ()),
            Name::GIT => {
                // The link of the git server is one of the row.
                let service = format!("/{org}/git/{address}.git/info/refs");
                let read = GIT.read(&service).unwrap();
                let (link, reads) = endpoint!(GIT, read);
                assert_eq!(link, service);
                (link, reads)
            }
            Name::NARRATION_VOICES => {
                endpoint!(NARRATION_VOICES, NarrationPath { org, token })
            }
            Name::NARRATION_SPEECH => {
                endpoint!(NARRATION_SPEECH, NarrationPath { org, token })
            }
            Name::EMBED => endpoint!(EMBED, WatchPath { org, link_id }),
            Name::WATCH_FILE => {
                endpoint!(
                    WATCH_FILE,
                    LinkFilePath { org, link_id, site, path: OF_VIDEO.to_owned() }
                )
            }
            Name::PLAYER_FILE => {
                let version = "1.9.0".to_owned();
                let path = "index-01234567.js".to_owned();
                endpoint!(PLAYER_FILE, PlayerPath { version, path })
            }
            Name::SITE_FILE => endpoint!(SITE_FILE, SiteFilePath { org, site, path }),
            Name::CARD_FILE => endpoint!(CARD_FILE, CardFilePath { org, token, site, path }),
        }
    }
}

impl Answer {
    /// Requires the one `Cache-Control` of an answer of the row `name`: only a file that the server gives is kept.
    fn requires_cache_control(&self, name: Name) {
        let given = self.status == StatusCode::OK;
        let expected = match name {
            _ if given && KEPT_BY_ANYONE.contains(&name) => BY_ANYONE,
            _ if given && KEPT_BY_THE_BROWSER.contains(&name) => BY_THE_BROWSER,
            _ => BY_NOBODY,
        };
        self.requires_kept(expected);
    }

    fn requires_kept(&self, expected: &str) {
        let all: Vec<_> = self.headers.get_all(header::CACHE_CONTROL).iter().collect();
        assert_eq!(all, [expected], "{self:?}");
    }
}

impl Install {
    /// Puts `OF_CDN` in the bucket.
    pub async fn has_cdn_file(&self) {
        let notice = b"the notice".to_vec().into();
        self.server.store.bucket.put(&format!("cdn/{OF_CDN}"), notice).await.unwrap();
    }

    async fn request_of(&self, method: &Method, path: &str, person: &str) -> Answer {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::REFERER, FROM)
            .header(header::COOKIE, format!("aula-session={person}"))
            .header(header::CONTENT_TYPE, "application/json")
            // It is not the body of an action, so an action that a person can send answers 400.
            .body(Body::from("0"));
        self.answered(request.unwrap()).await
    }
}

/// The answers to `PEOPLE_WHO_ASK`. `public`: the project is listed.
fn expected(route: &Route<Name, Who>, public: bool) -> [StatusCode; 6] {
    const SIGN_IN: StatusCode = StatusCode::FOUND;
    const NO: StatusCode = StatusCode::FORBIDDEN;
    const NONE: StatusCode = StatusCode::NOT_FOUND;
    let passed = match route.kind {
        RouteKind::Page | RouteKind::Endpoint => StatusCode::OK,
        RouteKind::Action => StatusCode::BAD_REQUEST,
    };
    let open = |open: bool| if open { passed } else { StatusCode::NOT_FOUND };
    match route.who {
        Who::Anyone => match route.name {
            // The install of the test has no issuer.
            Name::LOGIN => [StatusCode::SERVICE_UNAVAILABLE; 6],
            Name::AUTHORIZE | Name::REGISTER | Name::CALLBACK => [StatusCode::BAD_REQUEST; 6],
            _ => [passed; 6],
        },
        Who::SignedInOrStranger => [passed; 6],
        Who::SignedIn => [SIGN_IN, passed, passed, passed, passed, passed],
        Who::InstallAdmin => [SIGN_IN, NO, NO, NO, NO, passed],
        Who::PersonOrStranger => [passed, passed, passed, passed, passed, open(public)],
        Who::PersonOrStrangerIfListed | Who::PersonOrStrangerIfPublic => {
            let stranger = if public { passed } else { SIGN_IN };
            [stranger, passed, passed, passed, passed, open(public)]
        }
        Who::Person => {
            assert_ne!(route.kind, RouteKind::Action, "{:?}", route.name);
            [SIGN_IN, passed, passed, passed, passed, NONE]
        }
        Who::EachRole => {
            assert!(OF_READERS.contains(&route.name), "{:?}", route.name);
            [SIGN_IN, passed, passed, passed, passed, NONE]
        }
        Who::With(_) if OF_WRITERS.contains(&route.name) => {
            [SIGN_IN, NO, passed, passed, passed, NONE]
        }
        Who::With(_) if OF_ADMINS.contains(&route.name) => [SIGN_IN, NO, NO, passed, passed, NONE],
        Who::With(_) if OF_OWNERS.contains(&route.name) => [SIGN_IN, NO, NO, NO, passed, NONE],
        Who::With(_) => panic!("write which role can use {:?}", route.name),
        Who::CredentialHolder(Credential::LinkId)
        | Who::CredentialHolderInOrg(Credential::LinkId) => [open(public); 6],
        Who::CredentialHolder(Credential::Session)
        | Who::CredentialHolderInOrg(Credential::Session) => {
            [NO, passed, passed, passed, passed, NONE]
        }
        Who::CredentialHolder(Credential::CardToken)
        | Who::CredentialHolderInOrg(Credential::CardToken) => [NO; 6],
        Who::CredentialHolder(Credential::NarrationUrl | Credential::DownloadToken)
        | Who::CredentialHolderInOrg(Credential::NarrationUrl | Credential::DownloadToken) => {
            [StatusCode::NOT_FOUND; 6]
        }
        Who::CredentialHolder(Credential::Bearer)
        | Who::CredentialHolderInOrg(Credential::Bearer) => [StatusCode::UNAUTHORIZED; 6],
        // Git reads the refusal in the body.
        Who::CredentialHolder(Credential::GitToken)
        | Who::CredentialHolderInOrg(Credential::GitToken) => [StatusCode::OK; 6],
        Who::CredentialHolder(Credential::ClientSecret)
        | Who::CredentialHolderInOrg(Credential::ClientSecret) => [StatusCode::BAD_REQUEST; 6],
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn each_row_says_who_can_ask_and_who_can_keep_the_answer() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.has_cdn_file().await;
    install.agent().await;
    let download = finance.film().await.id;
    let of = |cache| ROUTES.iter().filter(move |row| row.cache == cache).map(|row| row.name);
    assert_eq!(of(Cache::CdnAndBrowser).collect::<Vec<_>>(), KEPT_BY_ANYONE);
    assert_eq!(of(Cache::BrowserOnly).collect::<Vec<_>>(), KEPT_BY_THE_BROWSER);
    for (person, role) in [
        ("rita", Role::Reader),
        ("bruno", Role::Writer),
        ("dora", Role::Admin),
        ("maria", Role::Admin),
    ] {
        install.sign_in(person).await;
        install.server.gives(person, role).await;
    }
    install.sql("DELETE FROM members WHERE person = 'maria'").await;
    finance.set("public-listed").await;
    let link_id = finance.link_id("bonds").await;
    let examples = Examples {
        finance: &finance,
        org: "acme",
        address: "finance",
        link_id: &link_id,
        download,
    };
    for (visibility, public) in [("public-listed", true), ("private", false)] {
        finance.set(visibility).await;
        for route in ROUTES {
            let (mut path, _) = examples.of(route.name);
            if route.name == Name::GIT {
                path += "?service=git-upload-pack";
            }
            let get = route.methods.contains(&Method::GET) || route.name == Name::GIT;
            let method = if get { Method::GET } else { Method::POST };
            for (person, status) in PEOPLE_WHO_ASK.into_iter().zip(expected(route, public)) {
                let answer = install.request_of(&method, &path, person).await;
                let row = format!("{:?} for {person}, {visibility}: {answer:?}", route.name);
                assert_eq!(answer.status, status, "{row}");
                answer.requires_cache_control(route.name);
                if route.name == Name::GIT {
                    assert!(answer.body.contains("ERR the aula-cloud token"), "{row}");
                }
                let to = answer.header("location");
                let signs_in = to.is_some_and(|to| to.starts_with(TO_SIGN_IN));
                assert_eq!(signs_in, status == StatusCode::FOUND, "{row}");
            }
            if route.methods.is_empty() {
                continue;
            }
            for person in PEOPLE_WHO_ASK {
                let answer = install.request_of(&Method::DELETE, &path, person).await;
                let methods: Vec<_> = route.methods.iter().map(Method::as_str).collect();
                let allowed = (answer.status, answer.header("allow"));
                let expected = (StatusCode::METHOD_NOT_ALLOWED, Some(&*methods.join(",")));
                assert_eq!(allowed, expected, "{:?}", route.name);
                answer.requires_cache_control(route.name);
                if route.methods.contains(&Method::OPTIONS) {
                    let answer = install.request_of(&Method::OPTIONS, &path, person).await;
                    answer.requires_kept(BY_NOBODY);
                }
            }
        }
    }
}

/// A CDN gives the file that it got for one person to each other person. So the answer is the same for each of them.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_that_anyone_can_keep_is_the_same_for_each_person() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.has_cdn_file().await;
    install.agent().await;
    let download = finance.film().await.id;
    finance.set("public-unlisted").await;
    let link_id = finance.link_id("bonds").await;
    let examples = Examples {
        finance: &finance,
        org: "acme",
        address: "finance",
        link_id: &link_id,
        download,
    };
    let asks = async |path: &str, asked: &[(&str, &str)]| {
        let mut request = Request::builder().uri(path).header(header::HOST, "app.test");
        for (name, value) in asked {
            request = request.header(*name, *value);
        }
        install.answered(request.body(Body::empty()).unwrap()).await
    };
    for name in KEPT_BY_ANYONE {
        let (path, _) = examples.of(name);
        let answer = asks(&path, &[]).await;
        assert_eq!(answer.status, StatusCode::OK, "{answer:?}");
        answer.requires_kept(BY_ANYONE);
        assert_eq!((answer.header("set-cookie"), answer.header("vary")), (None, None), "{path}");
        for asked in [
            ("cookie", "aula-session=ana"),
            ("authorization", "Bearer ana"),
            ("origin", "http://other.test"),
        ] {
            assert_eq!(asks(&path, &[asked]).await, answer, "{path}: {asked:?}");
        }
    }

    // A part of a file, and a file that the browser has.
    let site = &finance.site;
    let card = install.card("ana").await;
    let card = card.strip_prefix("http://app.test").unwrap();
    let cookie = ("cookie", "aula-session=ana");
    let folders = [
        (format!("/acme/v/{link_id}/{site}/"), BY_ANYONE),
        (format!("/acme/s/{site}/bonds/"), BY_THE_BROWSER),
        (card.to_owned(), BY_THE_BROWSER),
    ];
    for (folder, kept) in folders {
        let path = format!("{folder}{OF_VIDEO}");
        for (asked, status, kept) in [
            (("range", "bytes=0-"), StatusCode::PARTIAL_CONTENT, kept),
            (("if-none-match", "*"), StatusCode::NOT_MODIFIED, kept),
            (("range", "bytes=999-"), StatusCode::RANGE_NOT_SATISFIABLE, BY_NOBODY),
        ] {
            let answer = asks(&path, &[cookie, asked]).await;
            assert_eq!(answer.status, status, "{path}: {answer:?}");
            answer.requires_kept(kept);
        }
        // The picture of the video.
        let answer = asks(&format!("{folder}{PICTURE}"), &[cookie]).await;
        assert_eq!(answer.status, StatusCode::OK, "{answer:?}");
        answer.requires_kept(kept);
        // A name with no hash.
        let answer = asks(&format!("{folder}a1-sound"), &[cookie]).await;
        assert_eq!(answer.status, StatusCode::OK, "{answer:?}");
        answer.requires_kept(BY_NOBODY);
    }

    // The page of a video has the row of its files.
    for folder in [format!("/acme/v/{link_id}/{site}"), format!("/acme/s/{site}")] {
        for page in ["bonds/", "bonds/article/", "bonds%2F"] {
            let answer = asks(&format!("{folder}/{page}"), &[cookie]).await;
            assert_eq!(answer.status, StatusCode::OK, "{page}: {answer:?}");
            answer.requires_kept(BY_NOBODY);
        }
    }
}

/// `Routes::answer` replaces the header of a handler, so a handler that gives one is wrong: it has no effect.
#[test]
fn only_the_router_writes_cache_control() {
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let (mut folders, mut writers) = (vec![source.clone()], Vec::new());
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            let name = path.strip_prefix(&source).unwrap().to_str().unwrap().to_owned();
            if name.starts_with("pages/tests") {
                continue;
            }
            if path.is_dir() {
                folders.push(path);
                continue;
            }
            let text = fs::read_to_string(&path).unwrap().to_lowercase();
            if text.contains("cache_control") || text.contains("\"cache-control\"") {
                writers.push(name);
            }
        }
    }
    assert_eq!(writers, ["routes.rs"]);
}

/// Nothing tells a person who must not know it what is there, also not the main address of the project.
#[tokio::test(flavor = "multi_thread")]
async fn an_old_address_goes_to_the_main_one_after_the_guard() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let project = install.project("finance").await;
    let money = Address::parse("money").unwrap();
    let by = install.server.allowed(1, Right::RenameProject).await;
    install.server.rename_project(&project, "finance", &money, &by).await.unwrap();
    finance.set("public-listed").await;
    let link_id = finance.link_id("bonds").await;
    let old = Examples {
        finance: &finance,
        org: "acme",
        address: "finance",
        link_id: &link_id,
        download: 7000,
    };
    let main = Examples {
        finance: &finance,
        org: "acme",
        address: "money",
        link_id: &link_id,
        download: 7000,
    };
    let mut pages = 0;
    for (visibility, public) in [("public-listed", true), ("public-unlisted", false)] {
        finance.set(visibility).await;
        for route in ROUTES {
            if route.kind != RouteKind::Page || !route.path.contains("{address}") {
                continue;
            }
            pages += 1;
            let path = format!("{}?a=b%20c", old.of(route.name).0);
            let to = format!("{}?a=b%20c", main.of(route.name).0);
            let person = install.request_of(&Method::GET, &path, "ana").await;
            let moved = (StatusCode::SEE_OTHER, Some(&*to));
            assert_eq!((person.status, person.header("location")), moved, "{path}");
            let stranger = install.request_of(&Method::GET, &path, "none").await;
            if public && matches!(route.who, Who::PersonOrStrangerIfListed) {
                assert_eq!((stranger.status, stranger.header("location")), moved, "{path}");
                continue;
            }
            assert_eq!(stranger.status, StatusCode::FOUND, "{path}: {stranger:?}");
            let link = stranger.header("location").unwrap();
            assert!(link.starts_with(TO_SIGN_IN) && link.contains("finance"), "{link}");
            assert!(!format!("{stranger:?}").contains("money"), "{path}: {stranger:?}");
        }
    }
    assert!(pages > 30, "{pages}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_is_of_one_row() {
    let finance = Finance::new().await;
    let examples = Examples {
        finance: &finance,
        org: "acme",
        address: "finance",
        link_id: "none",
        download: 7000,
    };
    for route in ROUTES {
        let (link, _) = examples.of(route.name);
        let mut rows = ROUTES.iter().filter(|other| examples.of(other.name).1(&link));
        // The first row counts: `/health` also has the form of the home page of an organization, a commit that of a branch, and
        // the settings of a person those of an organization.
        assert_eq!(rows.next().map(|row| row.name), Some(route.name), "{link}");
        let more: Vec<_> = rows.map(|row| row.name).collect();
        let known = [Name::VIDEOS, Name::COMMITS, Name::ORG_SETTINGS];
        assert!(more.is_empty() || known.iter().any(|one| more == [*one]), "{link}: {more:?}");
    }
    let (version, path) = ("1.9.0".to_owned(), "a.js".to_owned());
    let player = PLAYER_FILE.href(&PlayerPath { version, path });
    assert_eq!(player, format!("/{PLAYER_FOLDER}1.9.0/a.js"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_path_of_no_row_is_not_found_for_each_person() {
    let install = Install::new().await;
    install.create("finance").await;
    let app = ["/none/none", "/acme/projects", "/acme/projects/finance/none"];
    let more = ["/acme/actions/none", "/acme/v/", "/acme/v/none/none", "/acme/s/none", "//s/none/"];
    for path in app.into_iter().chain(more) {
        for person in ["none", "ana"] {
            for method in [Method::GET, Method::POST] {
                let answer = install.request_of(&method, path, person).await;
                let said = (answer.status, answer.body.trim_end());
                assert_eq!(said, (StatusCode::NOT_FOUND, "not found"), "{path}: {answer:?}");
                answer.requires_kept(BY_NOBODY);
            }
        }
    }
}
