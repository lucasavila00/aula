//! Each key of a sign-in, with each answer of the issuer. The refresh tokens of this issuer work one time.

use std::time::Duration;

use aula_cloud_store::activity::Actor;
use aula_cloud_store::projects::{Address, Owner};
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use serde_json::{Value, json};
use tokio::time::sleep;
use tower::ServiceExt as _;
use url::Url;

use super::*;
use crate::grants::card_url;
use crate::oauth::authorize::tests::{
    CALLBACK, Got, LATE, Provider, Says, VERIFIER, answer, callback_url, consent_page, count, form,
    give, install, new_key, open, register, send,
};
use crate::pages::tests::ana;
use crate::server::{Server, router};
use crate::session::parameter;
use crate::spaces::tests::{acme, space};

/// The commit of the build that `start` makes, and a file of its site.
const COMMIT: &str = "0123456701234567012345670123456701234567";
const PICTURE: &str = "bonds/a.svg";
const DAY: i64 = 24 * 3600;

/// The keys of the browser and of the MCP client of a person.
struct Keys {
    /// The ids of the two sign-ins.
    ids: [i64; 2],
    session: String,
    card: String,
    client: String,
    access: String,
    refresh: String,
    git: String,
    /// The hash of the site of the build.
    site: String,
}

/// The keys of the browser, then those of the MCP client.
const KEYS: [&str; 7] = ["page", "visit", "file", "mcp", "token", "git", "card"];

/// A page that needs a sign-in.
const PAGE: &str = "/acme/projects/finance";

/// The path of a URL of the app.
fn path_of(url: &str) -> String {
    let url = Url::parse(url).unwrap();
    url[url::Position::BeforePath..].to_owned()
}

/// Signs in to the web app: the cookie. `cookies` are those that the browser has.
async fn browser(server: &Arc<Server>, cookies: &str) -> String {
    let login = open(server, "/acme/login", "").await;
    let cookies = format!("{}; {cookies}", login.cookies);
    let done = open(server, &callback_url(&login, &random_code()), &cookies).await;
    assert_eq!(done.status, StatusCode::FOUND, "{}", done.body);
    done.cookies
}

/// Asks for **Sign out**.
async fn sign_out(server: &Arc<Server>, session: &str) -> Got {
    let request = Request::post("/acme/actions/sign-out")
        .header(header::HOST, "app.test")
        .header(header::ORIGIN, "http://app.test")
        .header(header::COOKIE, session)
        .header(header::CONTENT_TYPE, "application/json");
    send(server, request.body(Body::from("{}")).unwrap()).await
}

fn random_code() -> String {
    aula_cloud_store::random().unwrap()
}

/// The tokens of the MCP client `client` after its sign-in: the access token and the refresh token.
async fn chat(server: &Arc<Server>, client: &str) -> (String, String) {
    let (handle, cookies) = consent_page(server, client).await;
    let allowed = answer(server, &handle, &cookies, "allow").await;
    let done = open(server, &callback_url(&allowed, &random_code()), &allowed.cookies).await;
    assert!(done.location.as_ref().unwrap().as_str().starts_with(CALLBACK));
    let fields = [
        ("grant_type", "authorization_code"),
        ("client_id", client),
        ("code", &done.parameter("code").unwrap()),
        ("code_verifier", VERIFIER),
    ];
    tokens(&give(server, "/acme/token", "", form(&fields)).await)
}

fn tokens(got: &Got) -> (String, String) {
    assert_eq!(got.status, StatusCode::OK, "{}", got.body);
    let json: Value = serde_json::from_str(&got.body).unwrap();
    let field = |name: &str| json[name].as_str().unwrap().to_owned();
    (field("access_token"), field("refresh_token"))
}

async fn newest(server: &Server) -> i64 {
    sqlx::query_scalar("SELECT MAX(id) FROM sign_ins")
        .fetch_one(&server.store.database)
        .await
        .unwrap()
}

/// Makes the last yes of each sign-in `seconds` older.
async fn pass(server: &Server, seconds: i64) {
    sqlx::query(
        "UPDATE sign_ins SET confirmed_at = confirmed_at - make_interval(secs => $1::BIGINT)",
    )
    .bind(seconds)
    .execute(&server.store.database)
    .await
    .unwrap();
}

/// The server asks again after an answer that is no yes and no no.
async fn ask_again(server: &Server) {
    sqlx::query("UPDATE sign_ins SET unknown_at = NULL, unknown_down = NULL")
        .execute(&server.store.database)
        .await
        .unwrap();
}

impl Keys {
    async fn new(server: &Arc<Server>) -> Self {
        let session = browser(server, "").await;
        let web = newest(server).await;
        let client = register(server).await;
        let (access, refresh) = chat(server, &client).await;
        let mcp = newest(server).await;
        let finance = server
            .store
            .owner(&server.acme().await, "finance")
            .await
            .unwrap()
            .and_then(Owner::open)
            .unwrap();
        let site = sqlx::query_scalar("SELECT site FROM builds");
        let site: String = site.fetch_one(&server.store.database).await.unwrap();
        Self {
            ids: [web, mcp],
            session,
            card: path_of(&card_url(server, &*server.member(mcp).await, &site, PICTURE).unwrap()),
            client,
            access,
            refresh,
            git: server.git_token(&finance, mcp).await.unwrap(),
            site,
        }
    }

    /// The answer to a request with a key.
    async fn send(&self, server: &Arc<Server>, key: &str) -> Got {
        let on_app = |path: &str| Request::get(path).header(header::HOST, "app.test");
        let request = match key {
            "page" => on_app(PAGE).header(header::COOKIE, &self.session).body(Body::empty()),
            "visit" => on_app(PAGE)
                .header(header::COOKIE, &self.session)
                .header("x-inertia", "true")
                .header("x-inertia-version", "1.10.0")
                .body(Body::empty()),
            "file" => on_app(&format!("/acme/s/{}/{PICTURE}", self.site))
                .header(header::COOKIE, &self.session)
                .body(Body::empty()),
            "card" => on_app(&self.card).body(Body::empty()),
            "mcp" => {
                let body =
                    json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {} });
                Request::post("/acme/mcp")
                    .header(header::HOST, "app.test")
                    .header(header::AUTHORIZATION, format!("Bearer {}", self.access))
                    .header(header::ACCEPT, "application/json, text/event-stream")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(body.to_string()))
            }
            "token" => {
                let fields = [
                    ("grant_type", "refresh_token"),
                    ("client_id", &*self.client),
                    ("refresh_token", &self.refresh),
                ];
                return give(server, "/acme/token", "", form(&fields)).await;
            }
            "git" => on_app("/acme/git/finance.git/info/refs?service=git-upload-pack")
                .header(header::AUTHORIZATION, format!("Bearer {}", self.git))
                .body(Body::empty()),
            other => panic!("no key {other}"),
        };
        send(server, request.unwrap()).await
    }

    /// Checks the answers of a key whose sign-in ended.
    async fn ended(&self, server: &Arc<Server>, key: &str) {
        let got = self.send(server, key).await;
        let (status, body) = match key {
            "page" => (302, ""),
            "visit" => (409, ""),
            "file" => (403, "sign in to watch this video\n"),
            "card" => (403, "this card link is not valid or has expired\n"),
            "mcp" => (401, "invalid_token"),
            "token" => (400, "invalid_grant"),
            _ => {
                (200, "ERR the aula-cloud token of this clone expired or is not for this address.")
            }
        };
        assert_eq!(got.status, status, "{key}: {}", got.body);
        assert!(got.body.contains(body), "{key}: {}", got.body);
        if key == "page" {
            assert_eq!(got.location.unwrap().query(), Some("next=%2Facme%2Fprojects%2Ffinance"));
        }
    }

    /// Checks the answers of a key whose sign-in is good.
    async fn works(&self, server: &Arc<Server>, key: &str) {
        let got = self.send(server, key).await;
        let (status, body) = match key {
            "file" | "card" => (200, "the picture of bonds"),
            "mcp" => (200, "tools"),
            "token" => (200, "access_token"),
            "git" => (200, "# service=git-upload-pack"),
            _ => (200, "finance"),
        };
        assert_eq!(got.status, status, "{key}: {}", got.body);
        assert!(got.body.contains(body), "{key}: {}", got.body);
    }

    fn id_of(&self, key: &str) -> i64 {
        self.ids[usize::from(["mcp", "token", "git", "card"].contains(&key))]
    }
}

async fn row(server: &Server, id: i64) -> Option<i64> {
    let row = sqlx::query_scalar(
        "SELECT EXTRACT(EPOCH FROM confirmed_at)::BIGINT FROM sign_ins WHERE id = $1",
    )
    .bind(id);
    row.fetch_optional(&server.store.database).await.unwrap()
}

/// An install with the project `finance`, and a build of it.
async fn start(issuer: &Provider) -> crate::pages::tests::Install {
    let install = install(issuer).await;
    let finance = aula_cloud_store::projects::Address::parse("finance").unwrap();
    assert!(
        install
            .server
            .create_project(&install.server.acme().await, &finance, "finance", Actor::web(&ana()))
            .await
            .unwrap()
    );
    install.passed("ana/bonds", COMMIT, "2026-12-01T10:00:00.000Z", json!([])).await;
    let text = "the picture of bonds";
    install.stores_file("a.svg", text).await;
    let file = json!({ "size": text.len(), "type": "image/svg+xml" });
    let play = install.plays_with("bonds", &json!({}), &json!({ "a.svg": file })).await;
    install.edits_site(COMMIT, |site| site.videos[0].play = play).await;
    install
}

#[tokio::test(flavor = "multi_thread")]
async fn each_key_gets_each_answer_of_the_issuer() {
    let issuer = Provider::start().await;
    let install = start(&issuer).await;
    let server = &install.server;
    let down = format!("{} is down: try again", server.settings.spaces[0].provider.issuer);
    let log = "aula-cloud failed: its log has the error";

    for key in KEYS {
        let keys = Keys::new(server).await;
        let other = Keys::new(server).await;
        let id = keys.id_of(key);
        for (says, status, text) in [
            (Says::This(429, ""), StatusCode::SERVICE_UNAVAILABLE, &*down),
            (
                Says::This(401, r#"{"error":"invalid_client"}"#),
                StatusCode::INTERNAL_SERVER_ERROR,
                log,
            ),
        ] {
            pass(server, 3600).await;
            ask_again(server).await;
            *issuer.says.lock().unwrap() = says;
            let got = keys.send(server, key).await;
            let status = if key == "git" { StatusCode::OK } else { status };
            assert_eq!(got.status, status, "{key}: {}", got.body);
            assert!(got.body.contains(text), "{key}: {}", got.body);
            if key == "git" {
                assert!(got.body.contains(&format!("ERR {text}")), "{}", got.body);
            }
            assert!(row(server, id).await.is_some(), "{key}");
        }
        // The issuer says yes: the key works, and the next request asks nothing.
        *issuer.says.lock().unwrap() = Says::Yes;
        ask_again(server).await;
        let asked = issuer.refreshes();
        keys.works(server, key).await;
        assert_eq!(issuer.refreshes(), asked + 1, "{key}");
        assert!(row(server, id).await.unwrap() > crate::session::now().unwrap() - 60);
        let next = if key == "token" { "mcp" } else { key };
        keys.works(server, next).await;
        assert_eq!(issuer.refreshes(), asked + 1, "{key}");

        // The issuer refuses the person: no key of the sign-in works again. The other sign-ins stay.
        let keys = Keys::new(server).await;
        pass(server, 3600).await;
        *issuer.says.lock().unwrap() = Says::This(400, r#"{"error":"invalid_grant"}"#);
        keys.ended(server, key).await;
        *issuer.says.lock().unwrap() = Says::Yes;
        assert!(row(server, keys.id_of(key)).await.is_none());
        for same in KEYS.iter().filter(|same| keys.id_of(same) == keys.id_of(key)) {
            keys.ended(server, same).await;
        }
        for key in KEYS {
            other.works(server, key).await;
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_refusal_of_the_person_ends_a_sign_in() {
    const YES: u16 = 200;
    const DOWN: u16 = 503;
    const FAILED: u16 = 500;
    let issuer = Provider::start().await;
    let install = start(&issuer).await;
    let server = &install.server;
    let mut session = browser(server, "").await;
    for (says, status) in [
        // A yes needs no new ID token.
        (Says::NoIdToken, YES),
        (Says::This(400, r#"{"error":"invalid_grant"}"#), 302),
        (Says::This(400, r#"{"error":"interaction_required"}"#), 302),
        (Says::This(400, r#"{"error":"login_required"}"#), 302),
        (Says::This(400, r#"{"error":"consent_required"}"#), 302),
        (Says::Nothing, DOWN),
        (Says::This(500, r#"{"error":"invalid_grant"}"#), DOWN),
        (Says::This(429, r#"{"error":"invalid_grant"}"#), DOWN),
        (Says::This(400, r#"{"error":"temporarily_unavailable"}"#), DOWN),
        // Another server than the issuer: a proxy.
        (Says::This(400, ""), DOWN),
        (Says::This(403, "<h1>Forbidden</h1>"), DOWN),
        (Says::This(404, "{}"), DOWN),
        (Says::This(200, "<h1>Sign in to the network</h1>"), DOWN),
        // An ID token of another client.
        (Says::Other, FAILED),
        (Says::This(403, r#"{"error":"invalid_grant"}"#), FAILED),
        (Says::This(401, r#"{"error":"invalid_client"}"#), FAILED),
        (Says::This(400, r#"{"error":"unauthorized_client"}"#), FAILED),
        (Says::This(400, r#"{"error":"invalid_request"}"#), FAILED),
    ] {
        pass(server, 3600).await;
        ask_again(server).await;
        *issuer.says.lock().unwrap() = says;
        let got = open(server, PAGE, &session).await;
        assert_eq!(got.status, status, "{}", got.body);
        // The home page has an answer for a person whose sign-in ended.
        let home = open(server, "/acme", &session).await;
        assert_eq!(home.status, if status == 302 { 200 } else { status }, "{}", home.body);
        assert_eq!(home.body.contains(r#""component":"Welcome""#), status == 302, "{}", home.body);
        *issuer.says.lock().unwrap() = Says::Yes;
        ask_again(server).await;
        // The person signs in again only after a refusal.
        let after = open(server, PAGE, &session).await.status;
        if status == 302 {
            assert_eq!(after, StatusCode::FOUND);
            session = browser(server, "").await;
        } else {
            assert_eq!(after, StatusCode::OK);
        }
    }

    // The issuer gave a new refresh token, and then not the key that signed the ID token.
    pass(server, 3600).await;
    *issuer.key.lock().unwrap() = new_key("next");
    *issuer.down.lock().unwrap() = true;
    server.authentication.discoveries.pass(Duration::from_secs(5)).await;
    assert_eq!(open(server, PAGE, &session).await.status, DOWN);
    *issuer.down.lock().unwrap() = false;
    server.authentication.discoveries.pass(Duration::from_secs(5)).await;
    ask_again(server).await;
    assert_eq!(open(server, PAGE, &session).await.status, StatusCode::OK);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_requests_of_a_sign_in_ask_the_issuer_one_time() {
    let issuer = Provider::start().await;
    let install = start(&issuer).await;
    let server = &install.server;
    let keys = Keys::new(server).await;
    let five = async || {
        let send = |key| keys.send(server, key);
        let all =
            tokio::join!(send("page"), send("page"), send("visit"), send("file"), send("file"));
        [all.0, all.1, all.2, all.3, all.4].map(|got| got.status.as_u16())
    };

    // A refresh token that works one time.
    pass(server, 3600).await;
    assert_eq!(five().await, [200; 5]);
    assert_eq!(issuer.refreshes(), 1);

    // An issuer that is down. The visit has the page of an error.
    pass(server, 3600).await;
    *issuer.says.lock().unwrap() = Says::This(503, "");
    assert_eq!(five().await, [503; 5]);
    assert_eq!(issuer.refreshes(), 2);
    let visit: Value = serde_json::from_str(&keys.send(server, "visit").await.body).unwrap();
    assert_eq!((&visit["component"], &visit["props"]["status"]), (&json!("Error"), &json!(503)));
    *issuer.says.lock().unwrap() = Says::Yes;
    keys.works(server, "mcp").await;
    assert_eq!(keys.send(server, "page").await.status, StatusCode::SERVICE_UNAVAILABLE);
    sqlx::query("UPDATE sign_ins SET unknown_at = unknown_at - interval '5 seconds'")
        .execute(&server.store.database)
        .await
        .unwrap();
    assert_eq!(five().await, [200; 5]);

    // The browser goes away while the issuer answers. The new refresh token is not lost, and another person
    // signs in at that time: only the row of the sign-in waits.
    pass(server, 3600).await;
    let asked = issuer.refreshes();
    let gone = {
        let (server, session) = (server.clone(), keys.session.clone());
        tokio::spawn(async move { open(&server, PAGE, &session).await })
    };
    while issuer.refreshes() == asked {
        sleep(Duration::from_millis(1)).await;
    }
    gone.abort();
    browser(server, "").await;
    assert_eq!(five().await, [200; 5]);
    assert_eq!(issuer.refreshes(), asked + 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sign_in_ends_when_the_person_ends_it_or_does_not_use_it() {
    let issuer = Provider::start().await;
    let install = start(&issuer).await;
    let server = &install.server;
    let keys = Keys::new(server).await;

    pass(server, 89 * DAY).await;
    for key in KEYS {
        keys.works(server, key).await;
    }
    let keys = Keys::new(server).await;
    pass(server, 90 * DAY).await;
    let asked = issuer.refreshes();
    for key in KEYS {
        keys.ended(server, key).await;
    }
    assert_eq!(issuer.refreshes(), asked);
    // The next sign-in deletes the rows. No sign-in gets an old id: a signed link has it.
    let last = newest(server).await;
    let session = browser(server, "").await;
    // The person of `install`, and the new sign-in.
    assert_eq!(count(server, "sign_ins").await, 2);
    assert_eq!(count(server, "git_tokens").await, 0);
    server.authentication.end(newest(server).await).await.unwrap();
    assert_eq!(open(server, PAGE, &session).await.status, StatusCode::FOUND);
    browser(server, "").await;
    assert!(newest(server).await > last + 1);

    // A new sign-in of the browser, and of the client, ends the one before it.
    let keys = Keys::new(server).await;
    let session = browser(server, &keys.session).await;
    chat(server, &keys.client).await;
    for key in KEYS {
        keys.ended(server, key).await;
    }
    assert_eq!(open(server, PAGE, &session).await.status, StatusCode::OK);

    // Sign out ends the sign-in of the browser. The client stays.
    let keys = Keys::new(server).await;
    let out = sign_out(server, &keys.session).await;
    assert_eq!(out.location.unwrap().path(), "/");
    for key in ["page", "visit", "file"] {
        keys.ended(server, key).await;
    }
    keys.works(server, "mcp").await;

    // A client that does not use its code leaves no sign-in.
    let (handle, cookies) = consent_page(server, &register(server).await).await;
    let allowed = answer(server, &handle, &cookies, "allow").await;
    open(server, &callback_url(&allowed, &random_code()), &allowed.cookies).await;
    let unused = newest(server).await;
    sqlx::query("UPDATE oauth_grants SET code_ends = 'epoch'")
        .execute(&server.store.database)
        .await
        .unwrap();
    browser(server, "").await;
    assert!(row(server, unused).await.is_none());
    keys.works(server, "mcp").await;

    // The refresh token of another person does not open in this row.
    pass(server, 3600).await;
    server.add_person("acme", "bob", "bob@example.com").await;
    sqlx::query("UPDATE sign_ins SET subject = 'bob' WHERE id = $1")
        .bind(keys.ids[1])
        .execute(&server.store.database)
        .await
        .unwrap();
    keys.ended(server, "token").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_sign_in_that_the_server_started_asks_the_issuer() {
    let issuer = Provider::start().await;
    let install = start(&issuer).await;
    let server = &install.server;
    let secret = &server.settings.token_signing_secret;
    let login =
        open(server, "/acme/login?next=%2Facme%2Fv%2F3q2-7wAAECk0NTY3ODkxMg%3Fat%3Dloans.2", "")
            .await;
    let url = callback_url(&login, "a");
    let state = login.parameter("state").unwrap();
    let (name, sealed) = login.cookies.split_once('=').unwrap();
    let value: Value = sealed::open_value(secret, Use::Login, &state, sealed).unwrap();
    let mut late = value.clone();
    late["expires_at"] = json!(crate::session::now().unwrap());
    for cookie in [
        format!("{state}.verifier./"),
        open(server, "/acme/login", "").await.cookies.split_once('=').unwrap().1.to_owned(),
        sealed::seal_value("another secret", Use::Login, &state, &value).unwrap(),
        sealed::seal_value(secret, Use::SignIn, &state, &value).unwrap(),
        sealed::seal_value(secret, Use::Login, &state, &late).unwrap(),
    ] {
        let got = open(server, &url, &format!("{name}={cookie}")).await;
        assert_eq!((got.status, &*got.body), (StatusCode::BAD_REQUEST, LATE), "{cookie}");
    }
    assert_eq!(*issuer.asked.lock().unwrap(), 0);

    let done = open(server, &url, &login.cookies).await;
    let link = done.location.unwrap();
    assert_eq!((link.path(), link.query()), ("/acme/v/3q2-7wAAECk0NTY3ODkxMg", Some("at=loans.2")));
    assert_eq!(*issuer.asked.lock().unwrap(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn each_step_says_to_try_again_when_the_issuer_is_down() {
    let issuer = Provider::start().await;
    let install = start(&issuer).await;
    let server = &install.server;
    let again = format!("{} is down: try again", server.settings.spaces[0].provider.issuer);
    let session = browser(server, "").await;
    let login = open(server, "/acme/login", "").await;
    let client = register(server).await;
    let (handle, cookies) = consent_page(server, &client).await;
    let allowed = answer(server, &handle, &cookies, "allow").await;
    let down = |got: Got| {
        assert_eq!(got.status, StatusCode::SERVICE_UNAVAILABLE, "{}", got.body);
        assert!(got.body.contains(&again), "{}", got.body);
    };

    // Only the token endpoint is down.
    *issuer.says.lock().unwrap() = Says::This(503, "");
    down(open(server, &callback_url(&login, "a"), &login.cookies).await);
    down(open(server, &callback_url(&allowed, "b"), &allowed.cookies).await);
    *issuer.says.lock().unwrap() = Says::Yes;

    *issuer.down.lock().unwrap() = true;
    server.authentication.discoveries.pass(Duration::from_secs(5 * 60)).await;
    down(open(server, "/acme/login", "").await);
    down(open(server, &callback_url(&login, "a"), &login.cookies).await);
    down(answer(server, &handle, &cookies, "allow").await);
    down(open(server, &callback_url(&allowed, "b"), &allowed.cookies).await);
    down(sign_out(server, &session).await);
    // The sign-in here ended.
    assert_eq!(open(server, PAGE, &session).await.status, StatusCode::FOUND);

    // The same sign-ins work when the issuer is up again.
    *issuer.down.lock().unwrap() = false;
    server.authentication.discoveries.pass(Duration::from_secs(5)).await;
    for (sign_in, code) in [(&login, "a"), (&allowed, "b")] {
        let done = open(server, &callback_url(sign_in, code), &sign_in.cookies).await;
        assert_eq!(done.status, StatusCode::FOUND, "{}", done.body);
    }

    // A wrong issuer in the settings is not down.
    let wrong = format!("{}/wrong", server.settings.spaces[0].provider.issuer);
    let install =
        crate::pages::tests::Install::with(|settings| settings.spaces = vec![acme(&wrong)]).await;
    let failed = open(&install.server, "/acme/login", "").await;
    assert_eq!(failed.status, StatusCode::INTERNAL_SERVER_ERROR);
}

#[tokio::test(flavor = "multi_thread")]
async fn two_tabs_sign_in_at_the_same_time_and_an_action_goes_back_to_its_page() {
    let issuer = Provider::start().await;
    let install = start(&issuer).await;
    let server = &install.server;

    // The browser has the cookies of the two sign-ins. Each tab comes back to its page.
    let first = open(server, "/acme/login?next=%2Facme%2Ffinance", "").await;
    let second = open(server, "/acme/login?next=%2Facme%2Factivity", "").await;
    let cookies = format!("{}; {}", first.cookies, second.cookies);
    for (login, page) in [(&first, "/finance"), (&second, "/acme/activity")] {
        let done = open(server, &callback_url(login, &random_code()), &cookies).await;
        assert_eq!(done.status, StatusCode::FOUND, "{}", done.body);
        assert_eq!(done.location.unwrap().path(), page);
        assert_eq!(open(server, PAGE, &done.cookies).await.status, StatusCode::OK);
    }

    // The sign-in ended, and the person presses a button of a page. No page is at the path of an action: the
    // browser comes back to the page of the button.
    let action = |page: Option<&str>| {
        let request = Request::post("/acme/actions/code-mode")
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header("x-inertia", "true")
            .header(header::CONTENT_TYPE, "application/json");
        let request = match page {
            Some(page) => request.header(header::REFERER, page),
            None => request,
        };
        router(server).oneshot(request.body(Body::from(r#"{"codeMode":true}"#)).unwrap())
    };
    for (page, next) in [
        (
            Some("http://app.test/acme/projects/finance/drafts?page=2"),
            "/acme/projects/finance/drafts?page=2",
        ),
        (Some("http://other.test/acme/projects/finance"), "/acme"),
        (None, "/acme"),
    ] {
        let answer = action(page).await.unwrap();
        assert_eq!(answer.status(), StatusCode::CONFLICT);
        let login = answer.headers()["x-inertia-location"].to_str().unwrap();
        assert_eq!(parameter(login.split_once('?').map(|(_, query)| query), "next").unwrap(), next);
        let login = open(server, login, "").await;
        let done = open(server, &callback_url(&login, &random_code()), &login.cookies).await;
        let back = done.location.unwrap();
        assert_eq!(&back[url::Position::BeforePath..], next);
    }
}

/// The email of Ana changes at the issuer: her level, her actions and her code mode stay.
#[tokio::test(flavor = "multi_thread")]
async fn a_person_is_the_same_with_another_email_and_needs_one() {
    let issuer = Provider::start().await;
    let install = start(&issuer).await;
    let server = &install.server;
    let bar = async |session: &str| {
        let keys = Request::get("/acme/activity")
            .header(header::HOST, "app.test")
            .header(header::COOKIE, session)
            .header("x-inertia", "true")
            .header("x-inertia-version", "1.10.0");
        let page = send(server, keys.body(Body::empty()).unwrap()).await;
        let mut page: Value = serde_json::from_str(&page.body).unwrap();
        let person = page["props"]["activity"]["items"][0]["person"].take();
        (person, page["props"]["bar"].take())
    };
    // The setting has the email in lower case, and the issuer does not.
    *issuer.email.lock().unwrap() = Some("Ana@Example.com");
    let session = browser(server, "").await;
    let (person, one) = bar(&session).await;
    assert_eq!((&person, &one["user"]), (&json!("ana@example.com"), &json!("ana@example.com")));
    assert_eq!(one["level"], "admin");
    server.set_code_mode(&ana(), true).await.unwrap();

    // The forced admin is an email, and not a person: Ana now has the level of her row.
    *issuer.email.lock().unwrap() = Some("ana.maria@example.com");
    let session = browser(server, "").await;
    let (person, two) = bar(&session).await;
    let new = json!("ana.maria@example.com");
    assert_eq!((&person, &two["user"]), (&new, &new));
    assert_eq!((&two["level"], &two["codeMode"]), (&json!("write"), &json!(true)));
    assert_eq!(count(server, "people").await, 1);

    // The question of each hour brings the new email too. With none, the old one stays.
    for (email, now) in
        [(Some("Ana.Souza@example.com"), "ana.souza@example.com"), (None, "ana.souza@example.com")]
    {
        *issuer.email.lock().unwrap() = email;
        pass(server, 3600).await;
        assert_eq!(bar(&session).await.1["user"], json!(now));
    }

    // With no email, there is no sign-in: not of a browser, and not of a client.
    *issuer.email.lock().unwrap() = None;
    let sign_ins = count(server, "sign_ins").await;
    let login = open(server, "/acme/login", "").await;
    let (handle, cookies) = consent_page(server, &register(server).await).await;
    let allowed = answer(server, &handle, &cookies, "allow").await;
    for step in [login, allowed] {
        let got = open(server, &callback_url(&step, &random_code()), &step.cookies).await;
        assert_eq!(got.status, StatusCode::FORBIDDEN);
        assert!(got.body.contains("gave no email for this person"), "{}", got.body);
    }
    assert_eq!(count(server, "sign_ins").await, sign_ins);
}

/// Two spaces with two issuers, which give the same subject and the same email.
#[tokio::test(flavor = "multi_thread")]
async fn a_sign_in_opens_only_the_spaces_of_its_provider() {
    let (of_acme, of_beta) = (Provider::start().await, Provider::start().await);
    let install = crate::pages::tests::Install::with(|settings| {
        let mut beta = space("beta", &of_beta.url, "aula");
        beta.forced_admin = "boss@example.com".to_owned();
        settings.spaces = vec![acme(&of_acme.url), beta];
    })
    .await;
    let server = &install.server;
    let project = Address::parse("finance").unwrap();
    let id = server.acme().await;
    assert!(server.create_project(&id, &project, "Finance", Actor::web(&ana())).await.unwrap());
    let status = async |path: &str, cookies: &str| open(server, path, cookies).await.status;

    let client = register(server).await;
    let (access, refresh) = chat(server, &client).await;
    let acme = browser(server, "").await;
    assert_eq!(status("/acme/builds", &acme).await, StatusCode::OK);
    assert_eq!(open(server, "/beta/builds", &acme).await.location.unwrap().path(), "/beta/login");
    let login = open(server, "/beta/login", &acme).await;
    assert!(login.location.as_ref().unwrap().as_str().starts_with(&of_beta.url));
    let done = open(server, &callback_url(&login, &random_code()), &login.cookies).await;
    assert_eq!(done.location.as_ref().unwrap().path(), "/beta");
    // The browser has the two sign-ins, and there are two accounts.
    let both = format!("{acme}; {}", done.cookies);
    for space in ["/acme/builds", "/beta/builds"] {
        assert_eq!(status(space, &both).await, StatusCode::OK, "{space}");
    }
    assert_eq!(count(server, "people").await, 2);
    let admins = async |space: &str| {
        let page = open(server, &format!("/{space}/narration-urls"), &both).await;
        page.status
    };
    assert_eq!(admins("acme").await, StatusCode::OK);
    assert_eq!(admins("beta").await, StatusCode::FORBIDDEN);

    // The agent of the one space is no agent of the other.
    let initialize = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {} });
    for (space, expected) in [("acme", StatusCode::OK), ("beta", StatusCode::UNAUTHORIZED)] {
        let request = Request::post(format!("/{space}/mcp"))
            .header(header::HOST, "app.test")
            .header(header::AUTHORIZATION, format!("Bearer {access}"))
            .header(header::ACCEPT, "application/json, text/event-stream")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(initialize.to_string()));
        let answer = router(server).oneshot(request.unwrap()).await.unwrap();
        assert_eq!(answer.status(), expected, "{space}");
        let app = format!("http://app.test/{space}");
        if expected == StatusCode::UNAUTHORIZED {
            let asks = answer.headers()[header::WWW_AUTHENTICATE].to_str().unwrap();
            let resource = "http://app.test/.well-known/oauth-protected-resource/beta/mcp";
            assert!(asks.contains(resource), "{asks}");
        }
        let document = async |path: String| {
            let document = open(server, &format!("/.well-known/{path}"), "").await;
            serde_json::from_str::<Value>(&document.body).unwrap()
        };
        let resource = document(format!("oauth-protected-resource/{space}/mcp")).await;
        let expected = json!([format!("{app}/mcp"), [app]]);
        assert_eq!(json!([resource["resource"], resource["authorization_servers"]]), expected);
        let issuer = document(format!("oauth-authorization-server/{space}")).await;
        let links = ["issuer", "authorization_endpoint", "token_endpoint", "registration_endpoint"];
        let of_space = ["", "/authorize", "/token", "/register"].map(|end| format!("{app}{end}"));
        assert_eq!(json!(links.map(|link| &issuer[link])), json!(of_space));
    }
    let renew = form(&[
        ("grant_type", "refresh_token"),
        ("client_id", &client),
        ("refresh_token", &refresh),
    ]);
    let refused = give(server, "/beta/token", "", renew.clone()).await;
    assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{}", refused.body);
    assert_eq!(give(server, "/acme/token", "", renew).await.status, StatusCode::OK);

    // A provider that is down, or says no, closes only its space.
    pass(server, DAY).await;
    *of_beta.says.lock().unwrap() = Says::This(503, "");
    assert_eq!(status("/beta/builds", &both).await, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(status("/acme/builds", &both).await, StatusCode::OK);
    ask_again(server).await;
    *of_beta.says.lock().unwrap() = Says::This(400, r#"{"error":"invalid_grant"}"#);
    assert_eq!(status("/beta/builds", &both).await, StatusCode::FOUND);
    assert_eq!(status("/acme/builds", &both).await, StatusCode::OK);
}
