//! The sign-ins of the MCP clients and of the web app, over HTTP, with an issuer that counts its requests.

use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use aws_lc_rs::rand::SystemRandom;
use aws_lc_rs::signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair, KeyPair as _};
use axum::body::Body;
use axum::extract::State;
use axum::http::Request;
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::sleep;
use tower::ServiceExt as _;

use super::*;
use crate::pages::tests::Install;
use crate::server::router;

pub const CALLBACK: &str = "http://127.0.0.1:4321/callback";
pub const VERIFIER: &str = "0123456789012345678901234567890123456789abc";

/// What `/callback` says when the browser has no sign-in.
pub const LATE: &str =
    "The sign-in took more than 10 minutes, or it started in another browser. Start it again.";

/// An issuer. Its code is `<any text>.<the code challenge of the sign-in>.<its nonce>`, and works one time. Its
/// access tokens are no JWT.
pub struct Provider {
    url: String,
    pub key: Mutex<(String, EcdsaKeyPair)>,
    /// The requests for the discovery.
    reads: Mutex<usize>,
    pub down: Mutex<bool>,
    codes: Mutex<HashSet<String>>,
    /// The requests with a code.
    pub asked: Mutex<usize>,
    /// The refresh tokens that it gave. Each one works one time.
    live: Mutex<HashSet<String>>,
    /// The requests with a refresh token.
    pub refreshes: Mutex<usize>,
    pub says: Mutex<Says>,
    /// The claim `email` of its ID tokens.
    pub email: Mutex<Option<&'static str>>,
}

pub fn new_key(id: &str) -> (String, EcdsaKeyPair) {
    (id.to_owned(), EcdsaKeyPair::generate(&ECDSA_P256_SHA256_FIXED_SIGNING).unwrap())
}

/// The answer of an issuer to a refresh token.
#[derive(Clone, Copy, Default)]
pub enum Says {
    #[default]
    Yes,
    /// New tokens with no ID token.
    NoIdToken,
    /// An ID token of another client.
    Other,
    /// This status and this body.
    This(u16, &'static str),
    /// The connection ends before the end of the body.
    Nothing,
}

fn encoded(bytes: impl AsRef<[u8]>) -> String {
    BASE64_URL_SAFE_NO_PAD.encode(bytes)
}

fn challenge(verifier: &str) -> String {
    encoded(Sha256::digest(verifier))
}

impl Provider {
    pub async fn start() -> Arc<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let provider = Arc::new(Self {
            url: format!("http://{}", listener.local_addr().unwrap()),
            key: Mutex::new(new_key("first")),
            reads: Mutex::default(),
            down: Mutex::default(),
            codes: Mutex::default(),
            asked: Mutex::default(),
            live: Mutex::default(),
            refreshes: Mutex::default(),
            says: Mutex::default(),
            email: Mutex::new(Some("ana@example.com")),
        });
        let app = Router::new()
            .route("/.well-known/openid-configuration", get(Self::discovery))
            .route("/jwks", get(Self::keys))
            .route("/token", post(Self::token))
            .with_state(provider.clone());
        tokio::spawn(async move { axum::serve(listener, app).await });
        provider
    }

    async fn discovery(State(issuer): State<Arc<Self>>) -> Response {
        *issuer.reads.lock().unwrap() += 1;
        // The requests that come at the same time are all here before the answer.
        sleep(Duration::from_millis(100)).await;
        if *issuer.down.lock().unwrap() {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        }
        let url = &issuer.url;
        Json(json!({
            "issuer": url,
            "authorization_endpoint": format!("{url}/authorization"),
            "token_endpoint": format!("{url}/token"),
            "jwks_uri": format!("{url}/jwks"),
            "response_types_supported": ["code"],
            "subject_types_supported": ["public"],
            "id_token_signing_alg_values_supported": ["ES256"],
        }))
        .into_response()
    }

    async fn keys(State(issuer): State<Arc<Self>>) -> Json<Value> {
        let key = issuer.key.lock().unwrap();
        // The first byte says that the point is not compressed.
        let (x, y) = key.1.public_key().as_ref()[1..].split_at(32);
        Json(json!({ "keys": [{
            "kty": "EC", "crv": "P-256", "use": "sig", "alg": "ES256", "kid": key.0,
            "x": encoded(x), "y": encoded(y),
        }] }))
    }

    async fn token(State(issuer): State<Arc<Self>>, form: String) -> Response {
        let field = |name| parameter(Some(&form), name).unwrap();
        let (mut client, mut nonce, mut has_id) = ("aula", None, true);
        if field("grant_type") == "refresh_token" {
            *issuer.refreshes.lock().unwrap() += 1;
            sleep(Duration::from_millis(100)).await;
            let says = *issuer.says.lock().unwrap();
            match says {
                Says::Yes => {}
                Says::NoIdToken => has_id = false,
                Says::Other => client = "another",
                Says::This(status, body) => {
                    return (StatusCode::from_u16(status).unwrap(), body).into_response();
                }
                Says::Nothing => {
                    let lost = std::io::Error::other("lost");
                    let lost = futures_util::stream::once(async { Err::<Vec<u8>, _>(lost) });
                    return Body::from_stream(lost).into_response();
                }
            }
            if !issuer.live.lock().unwrap().remove(&field("refresh_token")) {
                let refused = r#"{"error":"invalid_grant"}"#;
                return (StatusCode::BAD_REQUEST, refused).into_response();
            }
        } else {
            *issuer.asked.lock().unwrap() += 1;
            if let Says::This(status, body) = *issuer.says.lock().unwrap() {
                return (StatusCode::from_u16(status).unwrap(), body).into_response();
            }
            let code = field("code");
            let mut parts = code.split('.').skip(1).map(str::to_owned);
            let bound = parts.next().unwrap() == challenge(&field("code_verifier"));
            nonce = parts.next();
            if !bound || !issuer.codes.lock().unwrap().insert(code) {
                return StatusCode::BAD_REQUEST.into_response();
            }
        }
        let refresh = random().unwrap();
        issuer.live.lock().unwrap().insert(refresh.clone());
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
        let claims = json!({
            "iss": issuer.url, "sub": "ana", "aud": [client], "iat": now, "exp": now + 900,
            "nonce": nonce, "email": *issuer.email.lock().unwrap(),
        });
        let key = issuer.key.lock().unwrap();
        let header = json!({ "alg": "ES256", "kid": key.0 });
        let text = format!("{}.{}", encoded(header.to_string()), encoded(claims.to_string()));
        let signature = key.1.sign(&SystemRandom::new(), text.as_bytes()).unwrap();
        let id = has_id.then(|| format!("{text}.{}", encoded(signature)));
        let tokens = json!({
            "access_token": "opaque", "token_type": "Bearer", "refresh_token": refresh, "id_token": id,
        });
        Json(tokens).into_response()
    }

    fn reads(&self) -> usize {
        *self.reads.lock().unwrap()
    }

    pub fn refreshes(&self) -> usize {
        *self.refreshes.lock().unwrap()
    }
}

/// An answer, for a test.
pub struct Got {
    pub status: StatusCode,
    pub location: Option<Url>,
    /// The cookies that it sets, as a browser sends them back.
    pub cookies: String,
    pub body: String,
}

impl Got {
    pub fn parameter(&self, name: &str) -> Option<String> {
        parameter(self.location.as_ref()?.query(), name)
    }
}

pub async fn send(server: &Arc<Server>, request: Request<Body>) -> Got {
    let answer = router(server).oneshot(request).await.unwrap();
    let (parts, body) = answer.into_parts();
    let set = parts.headers.get_all(header::SET_COOKIE).iter().map(|one| one.to_str().unwrap());
    let cookies: Vec<_> = set
        .filter(|one| !one.contains("Max-Age=0"))
        .map(|one| {
            let pair = one.split(';').next().unwrap();
            assert!(pair.len() <= 4096, "a browser does not keep a cookie of {}", pair.len());
            pair
        })
        .collect();
    Got {
        status: parts.status,
        location: parts.headers.get(header::LOCATION).map(|to| {
            let app = &server.config.app_url.root;
            app.join(to.to_str().unwrap()).unwrap()
        }),
        cookies: cookies.join("; "),
        body: String::from_utf8(to_bytes(body, usize::MAX).await.unwrap().into()).unwrap(),
    }
}

pub async fn open(server: &Arc<Server>, path: &str, cookies: &str) -> Got {
    let request = Request::get(path).header(header::HOST, "app.test");
    send(server, request.header(header::COOKIE, cookies).body(Body::empty()).unwrap()).await
}

pub async fn give(server: &Arc<Server>, path: &str, cookies: &str, body: String) -> Got {
    let request = Request::post(path)
        .header(header::HOST, "app.test")
        .header(header::COOKIE, cookies)
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded");
    send(server, request.body(Body::from(body)).unwrap()).await
}

pub fn form(fields: &[(&str, &str)]) -> String {
    form_urlencoded::Serializer::new(String::new()).extend_pairs(fields).finish()
}

/// Registers a public client: its id.
pub async fn register(server: &Arc<Server>) -> String {
    let metadata = json!({
        "client_name": "A client", "redirect_uris": [CALLBACK], "token_endpoint_auth_method": "none",
    });
    let answer = give(server, "/register", "", metadata.to_string()).await;
    assert_eq!(answer.status, StatusCode::CREATED);
    let answer: Value = serde_json::from_str(&answer.body).unwrap();
    answer["client_id"].as_str().unwrap().to_owned()
}

fn authorize_url(client: &str, state: &str) -> String {
    let query = form(&[
        ("response_type", "code"),
        ("client_id", client),
        ("redirect_uri", CALLBACK),
        ("state", state),
        ("code_challenge", &challenge(VERIFIER)),
        ("code_challenge_method", "S256"),
    ]);
    format!("/authorize?{query}")
}

/// Opens the consent page of `client`: its handle and its cookie.
pub async fn consent_page(server: &Arc<Server>, client: &str) -> (String, String) {
    let page = open(server, &authorize_url(client, "s"), "").await;
    assert_eq!(page.status, StatusCode::OK);
    let handle = page.body.split(r#""handle":""#).nth(1).unwrap().split('"').next().unwrap();
    (handle.to_owned(), page.cookies)
}

pub async fn answer(server: &Arc<Server>, handle: &str, cookies: &str, decision: &str) -> Got {
    let body = form(&[("handle", handle), ("decision", decision)]);
    give(server, "/authorize", cookies, body).await
}

/// `/callback` of the sign-in that `allowed` started, after the person signed in at the issuer.
pub fn callback_url(allowed: &Got, code: &str) -> String {
    let of = |name| allowed.parameter(name).unwrap();
    let code = format!("{code}.{}.{}", of("code_challenge"), of("nonce"));
    format!("/callback?{}", form(&[("state", &of("state")), ("code", &code)]))
}

pub async fn install(issuer: &Provider) -> Install {
    Install::with_config(|config| config.oidc_issuer_url.clone_from(&issuer.url), |_| ()).await
}

/// Each row of each table.
async fn rows(server: &Server) -> String {
    let rows = "SELECT string_agg(query_to_xml(format('SELECT * FROM %I', tablename), TRUE, FALSE, '')::TEXT, ''
                  ORDER BY tablename) FROM pg_tables WHERE schemaname = 'public'";
    sqlx::query_scalar(rows).fetch_one(&server.store.database).await.unwrap()
}

pub async fn count(server: &Server, table: &'static str) -> i64 {
    let query = sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}"));
    sqlx::query_scalar(query).fetch_one(&server.store.database).await.unwrap()
}

/// A client on a page of its own site registers. The server does not read its logo and does not give it back.
#[tokio::test(flavor = "multi_thread")]
async fn a_client_in_a_browser_registers() {
    let issuer = Provider::start().await;
    let install = install(&issuer).await;
    let metadata =
        json!({ "client_name": "A client", "redirect_uris": [CALLBACK], "logo_uri": "no URL" });
    for (method, status) in [("OPTIONS", StatusCode::NO_CONTENT), ("POST", StatusCode::CREATED)] {
        let request = Request::builder().method(method).uri("/register");
        let request = request
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "https://client.test")
            .header(header::CONTENT_TYPE, "application/json");
        let request = request.body(Body::from(metadata.to_string())).unwrap();
        let answer = router(&install.server).oneshot(request).await.unwrap();
        assert_eq!(answer.status(), status);
        assert_eq!(answer.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
        let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        if status == StatusCode::CREATED {
            let client: Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(
                (&client["client_name"], &client["logo_uri"]),
                (&json!("A client"), &json!(null))
            );
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_keeps_each_redirect_uri_and_a_code_goes_only_to_the_computer_of_the_person_or_through_tls()
 {
    const OTHERS: [&str; 4] =
        ["myapp://callback", "javascript:alert(1)", "http://client.test/", "no URL"];
    let issuer = Provider::start().await;
    let install = install(&issuer).await;
    let server = &install.server;
    let register = |uris: Vec<&str>| {
        let metadata = json!({ "redirect_uris": uris, "token_endpoint_auth_method": "none" });
        give(server, "/register", "", metadata.to_string())
    };
    let refused = register(OTHERS.to_vec()).await;
    assert_eq!(refused.status, StatusCode::BAD_REQUEST);
    assert!(refused.body.contains("Redirect URI must use https"), "{}", refused.body);

    let all = [&OTHERS[..], &[CALLBACK]].concat();
    let answer = register(all.clone()).await;
    assert_eq!(answer.status, StatusCode::CREATED, "{}", answer.body);
    let client: Value = serde_json::from_str(&answer.body).unwrap();
    assert_eq!(client["redirect_uris"], json!(all));
    let url = authorize_url(client["client_id"].as_str().unwrap(), "s");
    assert_eq!(open(server, &url, "").await.status, StatusCode::OK);
    for uri in OTHERS {
        let of = |uri| form(&[("redirect_uri", uri)]);
        let got = open(server, &url.replace(&of(CALLBACK), &of(uri)), "").await;
        assert_eq!((got.status, got.location), (StatusCode::BAD_REQUEST, None), "{uri}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_with_no_sign_in_writes_nothing_and_the_issuer_is_read_one_time() {
    let issuer = Provider::start().await;
    let install = install(&issuer).await;
    let server = &install.server;
    let before = rows(server).await;

    // The browser goes away while the server reads the issuer.
    let gone = {
        let server = server.clone();
        tokio::spawn(async move { open(&server, "/login", "").await })
    };
    while issuer.reads() == 0 {
        sleep(Duration::from_millis(1)).await;
    }
    gone.abort();

    let visits = (0..40).map(|_| {
        let server = server.clone();
        tokio::spawn(async move {
            assert_eq!(open(&server, "/login", "").await.status, StatusCode::FOUND);
            let client = register(&server).await;
            let (handle, cookies) = consent_page(&server, &client).await;
            let allowed = answer(&server, &handle, &cookies, "allow").await;
            assert_eq!(allowed.status, StatusCode::FOUND);
            let failed = open(&server, "/callback?error=access_denied&state=a", &cookies).await;
            assert_eq!((failed.status, &*failed.body), (StatusCode::BAD_REQUEST, LATE));
        })
    });
    for visit in visits.collect::<Vec<_>>() {
        visit.await.unwrap();
    }
    assert_eq!(issuer.reads(), 1);
    assert!(rows(server).await == before, "a request with no sign-in changed the database");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_signs_in_one_time_for_each_consent() {
    let issuer = Provider::start().await;
    let install = install(&issuer).await;
    let server = &install.server;
    let client = register(server).await;
    let (handle, cookies) = consent_page(server, &client).await;

    // A copy of the page and of its cookie starts two sign-ins. Only one can end.
    let first = answer(server, &handle, &cookies, "allow").await;
    let second = answer(server, &handle, &cookies, "allow").await;
    let done = open(server, &callback_url(&first, "a"), &first.cookies).await;
    assert!(done.location.as_ref().unwrap().as_str().starts_with(CALLBACK));
    let code = done.parameter("code").unwrap();
    // The same sign-in with the same code of the issuer and with a new one, and the other sign-in.
    for (sign_in, issued) in [(&first, "a"), (&first, "b"), (&second, "c")] {
        let again = open(server, &callback_url(sign_in, issued), &sign_in.cookies).await;
        assert_eq!((again.status, again.location), (StatusCode::BAD_REQUEST, None));
        assert!(again.body.contains("was already used"), "{}", again.body);
    }
    assert_eq!(issuer.codes.lock().unwrap().len(), 1);
    assert_eq!(count(server, "oauth_grants").await, 1);

    let token = |client: String| {
        let fields = [
            ("grant_type", "authorization_code"),
            ("client_id", &client),
            ("code", &code),
            ("code_verifier", VERIFIER),
        ];
        give(server, "/token", "", form(&fields))
    };
    // The code is of one client: another one with the same registration does not get its tokens.
    let other = token(register(server).await).await;
    assert_eq!(other.status, StatusCode::BAD_REQUEST);
    assert!(other.body.contains("Client ID mismatch"), "{}", other.body);
    assert_eq!(token(client).await.status, StatusCode::OK);

    // Two answers of the issuer at the same time.
    let (handle, cookies) = consent_page(server, &register(server).await).await;
    let allowed = answer(server, &handle, &cookies, "allow").await;
    let (one, two) = (callback_url(&allowed, "d"), callback_url(&allowed, "e"));
    let (one, two) =
        tokio::join!(open(server, &one, &allowed.cookies), open(server, &two, &allowed.cookies));
    let mut statuses = [one.status.as_u16(), two.status.as_u16()];
    statuses.sort_unstable();
    assert_eq!(statuses, [302, 400]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sealed_value_is_of_one_browser_one_step_and_one_time() {
    let issuer = Provider::start().await;
    let install = install(&issuer).await;
    let server = &install.server;
    let secret = &server.config.token_signing_secret;
    let client = register(server).await;
    let changed = |text: &str, at: usize| {
        let other = if &text[at..=at] == "A" { "B" } else { "A" };
        format!("{}{other}{}", &text[..at], &text[at + 1..])
    };
    let refused = |got: Got| {
        assert_eq!((got.status, got.location), (StatusCode::BAD_REQUEST, None), "{}", got.body);
    };
    // The cookie that a browser has for the handle or the state `of`.
    let cookie_of = |of: &str, value: &str| format!("{}={value}", step_name(&id_of(of)));
    let value_of = |cookie: &str| cookie.split_once('=').unwrap().1.to_owned();

    // The id of a client.
    for at in [0, client.len() / 2, client.len() - 2] {
        refused(open(server, &authorize_url(&changed(&client, at), "s"), "").await);
    }

    // The consent page: changed, of another browser, and of another page of the same browser.
    let (handle, cookies) = consent_page(server, &client).await;
    let (_, others) = consent_page(server, &client).await;
    let browser = value_of(&cookies);
    refused(answer(server, &handle, "", "allow").await);
    refused(answer(server, &handle, &others, "allow").await);
    refused(answer(server, &handle, &cookie_of(&handle, &value_of(&others)), "allow").await);
    for at in [0, handle.len() / 2, handle.len() - 2] {
        let handle = changed(&handle, at);
        refused(answer(server, &handle, &cookie_of(&handle, &browser), "allow").await);
    }
    // The id of a client is no handle.
    refused(answer(server, &client, &cookie_of(&client, &browser), "allow").await);

    // The sign-in: changed, of another browser, and of another state.
    let allowed = answer(server, &handle, &cookies, "allow").await;
    let state = allowed.parameter("state").unwrap();
    let sign_in = value_of(&allowed.cookies);
    let url = callback_url(&allowed, "a");
    refused(open(server, &url, "").await);
    refused(open(server, &url, &others).await);
    for at in [0, sign_in.len() / 2, sign_in.len() - 2] {
        refused(open(server, &url, &cookie_of(&state, &changed(&sign_in, at))).await);
    }
    refused(open(server, "/callback?state=mine&code=a", &cookie_of("mine", &sign_in)).await);
    refused(open(server, &url, &cookie_of(&state, &handle)).await);

    // The end of each step.
    let mut consent: Consent = sealed::open_value(secret, Use::Consent, &browser, &handle).unwrap();
    consent.expires_at = now().unwrap();
    let old = sealed::seal_value(secret, Use::Consent, &browser, &consent).unwrap();
    refused(answer(server, &old, &cookie_of(&old, &browser), "allow").await);
    let mut old: SignIn = sealed::open_value(secret, Use::SignIn, &state, &sign_in).unwrap();
    old.expires_at = now().unwrap();
    let old = sealed::seal_value(secret, Use::SignIn, &state, &old).unwrap();
    refused(open(server, &url, &cookie_of(&state, &old)).await);

    // None of these asked the issuer for tokens, and the right one still works.
    assert!(issuer.codes.lock().unwrap().is_empty());
    assert_eq!(count(server, "oauth_grants").await, 0);
    assert_eq!(open(server, &url, &allowed.cookies).await.status, StatusCode::FOUND);
}

#[tokio::test(flavor = "multi_thread")]
async fn what_a_client_sends_has_a_limit() {
    let issuer = Provider::start().await;
    let install = install(&issuer).await;
    let server = &install.server;
    let client = register(server).await;

    let named = |name: usize| {
        let metadata = json!({ "client_name": "a".repeat(name), "redirect_uris": [CALLBACK] });
        give(server, "/register", "", metadata.to_string())
    };
    assert_eq!(named(1500).await.status, StatusCode::CREATED);
    assert_eq!(named(3000).await.status, StatusCode::BAD_REQUEST);
    assert_eq!(named(20_000).await.status, StatusCode::PAYLOAD_TOO_LARGE);

    // The longest state gives a cookie that a browser keeps (`send`). A longer one goes back to the client.
    let long = "a".repeat(2300);
    let page = open(server, &authorize_url(&client, &long), "").await;
    let handle = page.body.split(r#""handle":""#).nth(1).unwrap().split('"').next().unwrap();
    let allowed = answer(server, handle, &page.cookies, "allow").await;
    let done = open(server, &callback_url(&allowed, "a"), &allowed.cookies).await;
    assert_eq!(done.parameter("state").as_ref(), Some(&long));
    let refused = open(server, &authorize_url(&client, &"a".repeat(2700)), "").await;
    assert_eq!(refused.parameter("error").as_deref(), Some("invalid_request"));
    let large = answer(server, &"a".repeat(AUTHORIZE.most()), "", "allow").await;
    assert_eq!(large.status, StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_that_sends_too_much_gets_the_answer() {
    let issuer = Provider::start().await;
    let install = install(&issuer).await;
    let app = router(&install.server);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await });
    for path in ["/register", "/token"] {
        // The client writes all of its request, and then reads the answer.
        let mut client = TcpStream::connect(address).await.unwrap();
        let size = 4 * AUTHORIZE.most();
        let head =
            format!("POST {path} HTTP/1.1\r\nHost: app.test\r\nContent-Length: {size}\r\n\r\n");
        client.write_all(head.as_bytes()).await.unwrap();
        client.write_all(&vec![b'a'; size]).await.unwrap();
        let mut answer = [0; 12];
        client.read_exact(&mut answer).await.unwrap();
        assert_eq!(str::from_utf8(&answer).unwrap(), "HTTP/1.1 413", "{path}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_key_and_an_issuer_that_is_down() {
    let issuer = Provider::start().await;
    let install = install(&issuer).await;
    let server = &install.server;
    let sign_in = async |code: &str| {
        let login = open(server, "/login", "").await;
        open(server, &callback_url(&login, code), &login.cookies).await.status
    };

    // The failed read is kept for some seconds, and the person sees the error.
    *issuer.down.lock().unwrap() = true;
    for _ in 0..3 {
        let failed = open(server, "/login", "").await;
        assert_eq!(failed.status, StatusCode::SERVICE_UNAVAILABLE);
    }
    assert_eq!(issuer.reads(), 1);
    *issuer.down.lock().unwrap() = false;
    server.discovery.pass(Duration::from_secs(5)).await;
    assert_eq!(sign_in("a").await, StatusCode::FOUND);
    assert_eq!(issuer.reads(), 2);

    // The issuer has a new key, with a new id and then with the same id: one read for all the sign-ins.
    for (reads, key) in [(3, "second"), (4, "second")] {
        *issuer.key.lock().unwrap() = new_key(key);
        server.discovery.pass(Duration::from_secs(4)).await;
        let (one, two) = (format!("{reads}-1"), format!("{reads}-2"));
        let statuses = tokio::join!(sign_in(&one), sign_in(&two));
        assert_eq!(statuses, (StatusCode::FOUND, StatusCode::FOUND));
        assert_eq!(issuer.reads(), reads);
    }

    // After its fixed time, the read is old.
    server.discovery.pass(Duration::from_secs(5 * 60)).await;
    assert_eq!(open(server, "/login", "").await.status, StatusCode::FOUND);
    assert_eq!(issuer.reads(), 5);
}
