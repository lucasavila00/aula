//! Each row of the table of the routes (`aula-cloud-contract/src/routes.rs`), through the router: its link, and who can
//! ask, and who can keep the answer.

use aula_cloud_contract::*;
use aula_contract::PLAYER_FOLDER;
use aula_inertia::{Cache, Kind, Route};
use axum::http::Method;
use serde::Serialize;
use serde::de::DeserializeOwned;

use super::strangers::{Answer, Finance};
use super::*;

const PEOPLE_WHO_ASK: [&str; 3] = ["none", "bruno", "ana"];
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
/// A file of aula's CDN and one of a video. The name of each has a hash.
const OF_CDN: &str = "aula-models/g2p/NOTICE-ac8e5bb5";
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
    /// The id of an MP4 file.
    pub film: &'a str,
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
            ($row:ident, $params:expr, $query:expr) => {
                link(|params| $row.href(params, &$query), |path| $row.read(path), $params)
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
        let commit = self.finance.main.clone();
        let branch = "ana/more-bonds".to_owned();
        let (video, playlist) = ("bonds".to_owned(), "money".to_owned());
        let (link_id, site) = (self.link_id.to_owned(), self.finance.site.clone());
        let (path, token) = (format!("bonds/{OF_VIDEO}"), "none".to_owned());
        let file = |path: &str| FilePath { path: path.to_owned() };
        match name {
            Name::ORGS => page!(ORGS, ()),
            Name::VIDEOS => page!(VIDEOS, of_org()),
            Name::PROJECT => page!(PROJECT, ProjectPath { org, address }),
            Name::DRAFTS => page!(DRAFTS, ProjectPath { org, address }),
            Name::DRAFT => page!(DRAFT, BranchPath { org, address, branch }),
            Name::DRAFT_VIDEO => {
                page!(DRAFT_VIDEO, BranchVideoPath { org, address, video, branch })
            }
            Name::COMMITS => page!(COMMITS, BranchPath { org, address, branch }),
            Name::COMMIT => page!(COMMIT, CommitPath { org, address, commit }),
            Name::PLAYLIST => page!(PLAYLIST, PlaylistPath { org, address, playlist }),
            Name::COMMIT_PLAYLIST => {
                page!(COMMIT_PLAYLIST, CommitPlaylistPath { org, address, commit, playlist })
            }
            Name::HISTORY => page!(HISTORY, ProjectPath { org, address }),
            Name::VERSION => page!(VERSION, VersionPath { org, address, version: 1 }),
            Name::VERSION_VIDEO => {
                page!(VERSION_VIDEO, VersionVideoPath { org, address, version: 1, video })
            }
            Name::ISSUES => page!(ISSUES, ProjectPath { org, address }),
            Name::DOWNLOADS => page!(DOWNLOADS, ProjectPath { org, address }),
            Name::PROJECT_SETTINGS => page!(PROJECT_SETTINGS, ProjectPath { org, address }),
            Name::TREE_ROOT => page!(TREE_ROOT, ProjectPath { org, address }),
            Name::TREE => page!(TREE, CodePath { org, address, path: "main/videos".to_owned() }),
            Name::BLOB => {
                page!(BLOB, CodePath { org, address, path: "main/videos/index.ts".to_owned() })
            }
            Name::PROJECT_BUILDS => page!(PROJECT_BUILDS, ProjectPath { org, address }),
            Name::BUILD => page!(BUILD, BuildPath { org, address, commit, n: 1 }),
            Name::BUILDS => page!(BUILDS, of_org()),
            Name::ACTIVITY => page!(ACTIVITY, of_org()),
            Name::PEOPLE => page!(PEOPLE, of_org()),
            Name::NARRATION_URLS => page!(NARRATION_URLS, of_org()),
            Name::COMMIT_VIDEO => {
                let params = CommitVideoPath { org, address, commit, video };
                page!(COMMIT_VIDEO, params, VideoQuery { at: None })
            }
            Name::WATCH => page!(WATCH, WatchPath { org, link_id }, VideoQuery { at: None }),
            Name::CREATE_ORG => action_of_app!(CREATE_ORG),
            Name::RENAME_ORG => action!(RENAME_ORG),
            Name::CREATE_PROJECT => action!(CREATE_PROJECT),
            Name::RENAME_PROJECT => action!(RENAME_PROJECT),
            Name::ARCHIVE_PROJECT => action!(ARCHIVE_PROJECT),
            Name::SET_VISIBILITY => action!(SET_VISIBILITY),
            Name::RENAME_DRAFT => action!(RENAME_DRAFT),
            Name::PUBLISH_DRAFT => action!(PUBLISH_DRAFT),
            Name::CLOSE_DRAFT => action!(CLOSE_DRAFT),
            Name::WRITE_ISSUE => action!(WRITE_ISSUE),
            Name::CLOSE_ISSUE => action!(CLOSE_ISSUE),
            Name::START_THREAD => action!(START_THREAD),
            Name::WRITE_MESSAGE => action!(WRITE_MESSAGE),
            Name::SHOW_CLOSED_ISSUES => action!(SHOW_CLOSED_ISSUES),
            Name::SHOW_COMMITS => action!(SHOW_COMMITS),
            Name::SHOW_BUILDS => action!(SHOW_BUILDS),
            Name::SHOW_WARNINGS => action!(SHOW_WARNINGS),
            Name::SHOW_ACTIVITY => action!(SHOW_ACTIVITY),
            Name::SHOW_PEOPLE => action!(SHOW_PEOPLE),
            Name::SHOW_NARRATION_URLS => action!(SHOW_NARRATION_URLS),
            Name::SHOW_PROJECTS => action!(SHOW_PROJECTS),
            Name::SET_LEVEL => action!(SET_LEVEL),
            Name::RETRY_BUILD => action!(RETRY_BUILD),
            Name::STOP_BUILD => action!(STOP_BUILD),
            Name::RESTART_BUILD => action!(RESTART_BUILD),
            Name::MOVE_BUILD_TO_TOP => action!(MOVE_BUILD_TO_TOP),
            Name::SHOW_ISSUES => action!(SHOW_ISSUES),
            Name::SHOW_DOWNLOADS => action!(SHOW_DOWNLOADS),
            Name::STOP_DOWNLOAD => action!(STOP_DOWNLOAD),
            Name::MOVE_DOWNLOAD_TO_TOP => action!(MOVE_DOWNLOAD_TO_TOP),
            Name::SET_CODE_MODE => action!(SET_CODE_MODE),
            Name::SET_SHOW_ARCHIVED => action!(SET_SHOW_ARCHIVED),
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
                endpoint!(DOWNLOAD, DownloadPath { org, address, file: self.film.to_owned() })
            }
            Name::DOWNLOAD_LINK => endpoint!(DOWNLOAD_LINK, DownloadLinkPath { org, token }),
            Name::BUILD_LOG => endpoint!(BUILD_LOG, BuildPath { org, address, commit, n: 1 }),
            Name::RAW_BUILD_LOG => {
                endpoint!(RAW_BUILD_LOG, BuildPath { org, address, commit, n: 1 })
            }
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
                endpoint!(NARRATION_VOICES, NarrationPath { org, secret: token })
            }
            Name::NARRATION_SPEECH => {
                endpoint!(NARRATION_SPEECH, NarrationPath { org, secret: token })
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

/// The answers to a stranger, to a person and to an admin. `public`: the project is listed.
fn expected(route: &Route<Name, Who>, public: bool) -> [StatusCode; 3] {
    const SIGN_IN: StatusCode = StatusCode::FOUND;
    const NO: StatusCode = StatusCode::FORBIDDEN;
    let passed = match route.kind {
        // The source of the version has no build here, so the version has no changes to show.
        _ if route.name == Name::VERSION_VIDEO => StatusCode::NOT_FOUND,
        Kind::Page | Kind::Endpoint => StatusCode::OK,
        Kind::Action => StatusCode::BAD_REQUEST,
    };
    let open = |open: bool| if open { passed } else { StatusCode::NOT_FOUND };
    match route.who {
        Who::Anyone => match route.name {
            // The install of the test has no issuer.
            Name::LOGIN => [StatusCode::SERVICE_UNAVAILABLE; 3],
            Name::AUTHORIZE | Name::REGISTER | Name::CALLBACK => [StatusCode::BAD_REQUEST; 3],
            _ => [passed; 3],
        },
        // A person who cannot make an organization, and has one, goes to it.
        Who::SignedInOrStranger => [StatusCode::OK, StatusCode::SEE_OTHER, StatusCode::SEE_OTHER],
        Who::SignedIn => [SIGN_IN, passed, passed],
        Who::PersonOrStranger => [passed; 3],
        Who::PersonOrStrangerIfListed | Who::PersonOrStrangerIfPublic => {
            [if public { passed } else { SIGN_IN }, passed, passed]
        }
        Who::Person => [SIGN_IN, passed, passed],
        Who::Admin(_) => [SIGN_IN, NO, passed],
        Who::CredentialHolder(Credential::LinkId)
        | Who::CredentialHolderInOrg(Credential::LinkId) => [open(public); 3],
        Who::CredentialHolder(Credential::Session)
        | Who::CredentialHolderInOrg(Credential::Session) => [NO, passed, passed],
        Who::CredentialHolder(Credential::CardToken)
        | Who::CredentialHolderInOrg(Credential::CardToken) => [NO; 3],
        Who::CredentialHolder(Credential::NarrationUrl | Credential::DownloadToken)
        | Who::CredentialHolderInOrg(Credential::NarrationUrl | Credential::DownloadToken) => {
            [StatusCode::NOT_FOUND; 3]
        }
        Who::CredentialHolder(Credential::Bearer)
        | Who::CredentialHolderInOrg(Credential::Bearer) => [StatusCode::UNAUTHORIZED; 3],
        // Git reads the refusal in the body.
        Who::CredentialHolder(Credential::GitToken)
        | Who::CredentialHolderInOrg(Credential::GitToken) => [StatusCode::OK; 3],
        Who::CredentialHolder(Credential::ClientSecret)
        | Who::CredentialHolderInOrg(Credential::ClientSecret) => [StatusCode::BAD_REQUEST; 3],
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn each_row_says_who_can_ask_and_who_can_keep_the_answer() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.has_cdn_file().await;
    install.agent().await;
    let film = finance.film().await;
    let of = |cache| ROUTES.iter().filter(move |row| row.cache == cache).map(|row| row.name);
    assert_eq!(of(Cache::CdnAndBrowser).collect::<Vec<_>>(), KEPT_BY_ANYONE);
    assert_eq!(of(Cache::BrowserOnly).collect::<Vec<_>>(), KEPT_BY_THE_BROWSER);
    install.sign_in("bruno").await;
    finance.set("public-listed").await;
    let link_id = finance.link_id("bonds").await;
    let examples = Examples {
        finance: &finance,
        org: "acme",
        address: "finance",
        link_id: &link_id,
        film: &film,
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
    let film = finance.film().await;
    finance.set("public-unlisted").await;
    let link_id = finance.link_id("bonds").await;
    let examples = Examples {
        finance: &finance,
        org: "acme",
        address: "finance",
        link_id: &link_id,
        film: &film,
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
    install.server.rename_project(&project, "finance", &money, &ana()).await.unwrap();
    finance.set("public-listed").await;
    let link_id = finance.link_id("bonds").await;
    let old = Examples {
        finance: &finance,
        org: "acme",
        address: "finance",
        link_id: &link_id,
        film: "none",
    };
    let main = Examples {
        finance: &finance,
        org: "acme",
        address: "money",
        link_id: &link_id,
        film: "none",
    };
    let mut pages = 0;
    for (visibility, public) in [("public-listed", true), ("public-unlisted", false)] {
        finance.set(visibility).await;
        for route in ROUTES {
            if route.kind != Kind::Page || !route.path.contains("{address}") {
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
            // The playlist of the path has the name `money` too.
            let said = format!("{stranger:?}").replace("playlists%2Fmoney", "");
            assert!(!said.contains("money"), "{path}: {stranger:?}");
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
        film: "none",
    };
    for route in ROUTES {
        let (link, _) = examples.of(route.name);
        let mut rows = ROUTES.iter().filter(|other| examples.of(other.name).1(&link));
        // The first row counts: `/health` also has the form of the home page of an organization.
        assert_eq!(rows.next().map(|row| row.name), Some(route.name), "{link}");
        let more: Vec<_> = rows.map(|row| row.name).collect();
        assert!(more.is_empty() || more == [Name::VIDEOS], "{link}: {more:?}");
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
