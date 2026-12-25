//! Each row of the table of the routes (`aula-cloud-contract/src/routes.rs`), through the router: its link, and who can
//! ask.

use aula_cloud_contract::*;
use aula_contract::PLAYER_FOLDER;
use aula_git_server::remote;
use axum::http::Method;
use serde::Serialize;
use serde::de::DeserializeOwned;

use super::strangers::{Answer, Finance, PICTURE};
use super::*;

const PEOPLE_WHO_ASK: [&str; 3] = ["none", "bruno", "ana"];
/// The page of each action.
const FROM: &str = "http://app.test/people";
const TO_SIGN_IN: &str = "/login?next=";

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
struct Examples<'a> {
    finance: &'a Finance,
    address: &'a str,
    key: &'a str,
}

impl Examples<'_> {
    /// A new row does not compile with no example here.
    fn of(&self, name: Name) -> Example {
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
            ($row:ident) => {
                ($row.path().to_owned(), Box::new(|path| path == $row.path()))
            };
        }
        let address = self.address.to_owned();
        let commit = self.finance.main.clone();
        let branch = "ana/more-bonds".to_owned();
        let (video, playlist) = ("bonds".to_owned(), "money".to_owned());
        let (key, site) = (self.key.to_owned(), self.finance.main[..8].to_owned());
        let (path, token) = ("bonds/index.html".to_owned(), "none".to_owned());
        let file = |path: &str| FilePath { path: path.to_owned() };
        match name {
            Name::VIDEOS => page!(VIDEOS, ()),
            Name::PROJECT => page!(PROJECT, ProjectPath { address }),
            Name::DRAFTS => page!(DRAFTS, ProjectPath { address }),
            Name::DRAFT => page!(DRAFT, BranchPath { address, branch }),
            Name::DRAFT_VIDEO => page!(DRAFT_VIDEO, BranchVideoPath { address, video, branch }),
            Name::COMMITS => page!(COMMITS, BranchPath { address, branch }),
            Name::COMMIT => page!(COMMIT, CommitPath { address, commit }),
            Name::PLAYLIST => page!(PLAYLIST, PlaylistPath { address, playlist }),
            Name::COMMIT_PLAYLIST => {
                page!(COMMIT_PLAYLIST, CommitPlaylistPath { address, commit, playlist })
            }
            Name::HISTORY => page!(HISTORY, ProjectPath { address }),
            Name::VERSION => page!(VERSION, VersionPath { address, version: 1.0 }),
            Name::VERSION_VIDEO => {
                page!(VERSION_VIDEO, VersionVideoPath { address, version: 1.0, video })
            }
            Name::PROJECT_SETTINGS => page!(PROJECT_SETTINGS, ProjectPath { address }),
            Name::TREE_ROOT => page!(TREE_ROOT, ProjectPath { address }),
            Name::TREE => page!(TREE, CodePath { address, path: "main/videos".to_owned() }),
            Name::BLOB => {
                page!(BLOB, CodePath { address, path: "main/videos/index.ts".to_owned() })
            }
            Name::PROJECT_BUILDS => page!(PROJECT_BUILDS, ProjectPath { address }),
            Name::BUILD => page!(BUILD, BuildPath { address, commit, n: 1.0 }),
            Name::BUILDS => page!(BUILDS, ()),
            Name::ACTIVITY => page!(ACTIVITY, ()),
            Name::PEOPLE => page!(PEOPLE, ()),
            Name::VIDEO => page!(VIDEO, VideoPath { address, video }, VideoQuery { at: None }),
            Name::COMMIT_VIDEO => {
                let params = CommitVideoPath { address, commit, video };
                page!(COMMIT_VIDEO, params, VideoQuery { at: None })
            }
            Name::WATCH => page!(WATCH, WatchPath { key }),
            Name::CREATE_PROJECT => action!(CREATE_PROJECT),
            Name::RENAME_PROJECT => action!(RENAME_PROJECT),
            Name::ARCHIVE_PROJECT => action!(ARCHIVE_PROJECT),
            Name::SET_VISIBILITY => action!(SET_VISIBILITY),
            Name::RENAME_DRAFT => action!(RENAME_DRAFT),
            Name::PUBLISH_DRAFT => action!(PUBLISH_DRAFT),
            Name::CLOSE_DRAFT => action!(CLOSE_DRAFT),
            Name::WRITE_COMMENT => action!(WRITE_COMMENT),
            Name::CLOSE_COMMENT => action!(CLOSE_COMMENT),
            Name::START_THREAD => action!(START_THREAD),
            Name::WRITE_MESSAGE => action!(WRITE_MESSAGE),
            Name::SHOW_CLOSED_COMMENTS => action!(SHOW_CLOSED_COMMENTS),
            Name::SHOW_COMMITS => action!(SHOW_COMMITS),
            Name::SHOW_BUILDS => action!(SHOW_BUILDS),
            Name::SHOW_WARNINGS => action!(SHOW_WARNINGS),
            Name::SHOW_ACTIVITY => action!(SHOW_ACTIVITY),
            Name::SHOW_PEOPLE => action!(SHOW_PEOPLE),
            Name::SHOW_PROJECTS => action!(SHOW_PROJECTS),
            Name::SET_LEVEL => action!(SET_LEVEL),
            Name::RETRY_BUILD => action!(RETRY_BUILD),
            Name::STOP_BUILD => action!(STOP_BUILD),
            Name::RESTART_BUILD => action!(RESTART_BUILD),
            Name::MOVE_BUILD_TO_TOP => action!(MOVE_BUILD_TO_TOP),
            Name::PAUSE_QUEUE => action!(PAUSE_QUEUE),
            Name::SET_CODE_MODE => action!(SET_CODE_MODE),
            Name::SET_SHOW_ARCHIVED => action!(SET_SHOW_ARCHIVED),
            Name::SIGN_OUT => action!(SIGN_OUT),
            Name::HEALTH => endpoint!(HEALTH, ()),
            Name::APP_FILE => endpoint!(APP_FILE, file("none.js")),
            Name::CDN_FILE => endpoint!(CDN_FILE, file("none/none.bin")),
            Name::STILL => endpoint!(STILL, StillPath { address, hash: PICTURE.to_owned() }),
            Name::ARTIFACTS => {
                endpoint!(
                    ARTIFACTS,
                    FilePath { path: format!("namespaces/default/repos/{address}") }
                )
            }
            Name::BUILD_LOG => endpoint!(BUILD_LOG, BuildPath { address, commit, n: 1.0 }),
            Name::RAW_BUILD_LOG => {
                endpoint!(RAW_BUILD_LOG, BuildPath { address, commit, n: 1.0 })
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
                let service = format!("{}/info/refs", remote("", &address));
                let read = GIT.read(&service).unwrap();
                let (link, reads) = endpoint!(GIT, read);
                assert_eq!(link, service);
                (link, reads)
            }
            Name::EMBED => endpoint!(EMBED, WatchPath { key }),
            Name::WATCH_FILE => endpoint!(WATCH_FILE, KeyFilePath { key, site, path }),
            Name::PLAYER_FILE => {
                let version = "1.9.0".to_owned();
                let path = "index-01234567.js".to_owned();
                endpoint!(PLAYER_FILE, PlayerPath { version, path })
            }
            Name::SITE => endpoint!(SITE, SitePath { site }),
            Name::SITE_FILE => endpoint!(SITE_FILE, SiteFilePath { site, path }),
            Name::CARD => endpoint!(CARD, CardPath { token, site }),
            Name::CARD_FILE => endpoint!(CARD_FILE, CardFilePath { token, site, path }),
        }
    }
}

const fn host_of(route: &Route) -> &'static str {
    match route.host {
        Host::App | Host::Both => "app.test",
        Host::Media => "media.test",
    }
}

impl Install {
    async fn request_of(&self, method: &Method, host: &str, path: &str, person: &str) -> Answer {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, host)
            .header(header::ORIGIN, "http://app.test")
            .header(header::REFERER, FROM)
            .header(header::COOKIE, format!("aula-session={person}"))
            .header(header::CONTENT_TYPE, "application/json")
            // It has none of the fields of an action, so an action that a person can send answers 400.
            .body(Body::from("[]"));
        self.answered(request.unwrap()).await
    }
}

/// The answers to a stranger, to a person and to an admin. `public`: the project is listed.
fn expected(route: &Route, public: bool) -> [StatusCode; 3] {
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
            Name::APP_FILE | Name::CDN_FILE => [StatusCode::NOT_FOUND; 3],
            // The install of the test has no issuer.
            Name::LOGIN => [StatusCode::SERVICE_UNAVAILABLE; 3],
            Name::CALLBACK | Name::AUTHORIZE | Name::REGISTER => [StatusCode::BAD_REQUEST; 3],
            _ => [passed; 3],
        },
        Who::Visitor => [passed; 3],
        Who::Listed => [if public { passed } else { SIGN_IN }, passed, passed],
        Who::Person => [SIGN_IN, passed, passed],
        Who::Admin(_) => [SIGN_IN, NO, passed],
        Who::Key | Who::Own(Credential::Key) => [open(public); 3],
        Who::Own(Credential::Session) => [StatusCode::UNAUTHORIZED, passed, passed],
        Who::Own(Credential::Grant | Credential::CardToken) => [NO; 3],
        Who::Own(Credential::Bearer) => [StatusCode::UNAUTHORIZED; 3],
        // Git reads the refusal in the body.
        Who::Own(Credential::GitToken) => [StatusCode::OK; 3],
        Who::Own(Credential::Client) => [StatusCode::BAD_REQUEST; 3],
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn each_row_says_who_can_ask() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.sign_in("bruno").await;
    finance.set("public-listed").await;
    let key = finance.key("bonds").await;
    let examples = Examples { finance: &finance, address: "finance", key: &key };
    for (visibility, public) in [("public-listed", true), ("private", false)] {
        finance.set(visibility).await;
        for route in ROUTES {
            let (mut path, _) = examples.of(route.name);
            if route.name == Name::GIT {
                path += "?service=git-upload-pack";
            }
            let get = route.methods.contains(&Method::GET);
            let get = get || matches!(route.name, Name::ARTIFACTS | Name::GIT);
            let method = if get { Method::GET } else { Method::POST };
            for (person, status) in PEOPLE_WHO_ASK.into_iter().zip(expected(route, public)) {
                let answer = install.request_of(&method, host_of(route), &path, person).await;
                let row = format!("{:?} for {person}, {visibility}: {answer:?}", route.name);
                assert_eq!(answer.status, status, "{row}");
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
                let answer =
                    install.request_of(&Method::DELETE, host_of(route), &path, person).await;
                let methods: Vec<_> = route.methods.iter().map(Method::as_str).collect();
                let allowed = (answer.status, answer.header("allow"));
                let expected = (StatusCode::METHOD_NOT_ALLOWED, Some(&*methods.join(",")));
                assert_eq!(allowed, expected, "{:?}", route.name);
            }
        }
    }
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
    let key = finance.key("bonds").await;
    let old = Examples { finance: &finance, address: "finance", key: &key };
    let main = Examples { finance: &finance, address: "money", key: &key };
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
            let person = install.request_of(&Method::GET, "app.test", &path, "ana").await;
            let moved = (StatusCode::SEE_OTHER, Some(&*to));
            assert_eq!((person.status, person.header("location")), moved, "{path}");
            let stranger = install.request_of(&Method::GET, "app.test", &path, "none").await;
            if public && matches!(route.who, Who::Listed) {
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
    let examples = Examples { finance: &finance, address: "finance", key: "none" };
    for route in ROUTES {
        let (link, _) = examples.of(route.name);
        let same_host = |other: &&Route| {
            route.host == other.host || route.host == Host::Both || other.host == Host::Both
        };
        let rows = ROUTES.iter().filter(same_host).filter(|other| examples.of(other.name).1(&link));
        assert_eq!(rows.map(|row| row.name).collect::<Vec<_>>(), [route.name], "{link}");
    }
    let (version, path) = ("1.9.0".to_owned(), "a.js".to_owned());
    let player = PLAYER_FILE.href(&PlayerPath { version, path });
    assert_eq!(player, format!("/{PLAYER_FOLDER}1.9.0/a.js"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_path_of_no_row_is_not_found_for_each_person() {
    let install = Install::new().await;
    install.create("finance").await;
    let app = ["/none", "/projects", "/projects/finance/none", "/r/finance/", "/r/finance/bonds"];
    let app = app.into_iter().chain(["/stills/finance", "/actions/none", "/v/", "/s/none/"]);
    let media = ["/none", "/projects/finance", "/login", "/v/none", "/s/none", "//s/none/"];
    let paths = app.map(|path| ("app.test", path)).chain(media.map(|path| ("media.test", path)));
    for (host, path) in paths {
        for person in ["none", "ana"] {
            for method in [Method::GET, Method::POST] {
                let answer = install.request_of(&method, host, path, person).await;
                let said = (answer.status, answer.body.trim_end());
                assert_eq!(said, (StatusCode::NOT_FOUND, "not found"), "{host}{path}: {answer:?}");
            }
        }
    }
}
