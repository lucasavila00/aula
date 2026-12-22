//! The routes of the two origins.

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::{Install, Limits};
use axum::Router;
use axum::extract::{Request, State};
use axum::http::{HeaderValue, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::Response;
use axum::routing::any;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use reqwest::Client;
use reqwest::redirect::Policy;
use sqlx::SqlitePool;
use tokio::sync::Semaphore;
use tower::ServiceExt as _;

use crate::answer::{Failure, ISOLATION, away, plain, text};
use crate::files::Files;
use crate::settings::Settings;
use crate::{builds, cdn, database, media, session, web_app};

/// What a route needs of the install.
pub struct Server {
    pub settings: Settings,
    pub database: SqlitePool,
    pub files: Files,
    /// The network.
    pub http: reqwest::Client,
    /// The folder of the built web app.
    pub web_app: PathBuf,
    /// What is the same for each build.
    pub install: Install,
    /// The slots of `buildsAtOnce`.
    pub slots: Arc<Semaphore>,
}

/// The most memory of a run of the aula program.
const MEMORY: u64 = 4 << 30;
/// The most time of a run of the aula program.
const TIME: Duration = Duration::from_secs(15 * 60);

impl Server {
    /// The server of `settings`, with the built web app in the folder `web_app`. The builds that ran when
    /// it stopped are ended.
    pub async fn open(settings: Settings, web_app: PathBuf) -> Result<Arc<Self>, Failure> {
        fs::create_dir_all(&settings.data)?;
        let database = database::open(&settings.data).await?;
        let files = Files::open(&settings.builds)?;
        let programs = settings.builds.join("programs");
        fs::create_dir_all(&programs)?;
        let http = Client::builder().redirect(Policy::none()).build()?;
        let install = Install {
            // The release of a program redirects.
            http: Client::new(),
            registry: settings.sources.npm.clone(),
            releases: settings.sources.releases.clone(),
            programs,
            app: settings.app.url.parse()?,
            language: settings.language.tag.to_owned(),
            limits: Limits { memory: MEMORY, time: TIME },
        };
        let slots = Arc::new(Semaphore::new(settings.limits.builds_at_once.get() as usize));
        let server = Self { settings, database, files, http, web_app, install, slots };
        builds::stop_interrupted(&server).await?;
        Ok(Arc::new(server))
    }
}

/// All the routes.
pub fn router(server: Arc<Server>) -> Router {
    let pages = Router::new()
        .route("/actions/sign-out", any(session::sign_out))
        .fallback(missing_page)
        .layer(middleware::from_fn_with_state(server.clone(), signed_in))
        .with_state(server.clone());
    let app = Router::new()
        .route("/login", any(session::login))
        .route("/callback", any(session::callback))
        .route("/signed-out", any(session::signed_out))
        .fallback_service(pages)
        .layer(middleware::map_response(isolated))
        .with_state(server.clone());
    let media = Router::new().fallback(media::answer).with_state(server.clone());
    // The two origins are one server: the `Host` header tells them apart.
    let host = server.settings.media.host.clone();
    let origins = Router::new()
        .route("/aula-cdn/{*key}", any(cdn::file))
        .with_state(server.clone())
        .fallback(async move |request: Request| {
            let asked = request.headers().get(header::HOST);
            let origin =
                if asked.is_some_and(|asked| asked == host.as_str()) { media } else { app };
            origin.oneshot(request).await
        })
        .layer(middleware::map_response(checked_again));
    Router::new()
        .route("/app/{*path}", any(web_app::file))
        .fallback_service(origins)
        .with_state(server)
}

/// The headers that isolate the pages of the app, so that the players in their frames are too.
async fn isolated(mut answer: Response) -> Response {
    answer.headers_mut().extend(ISOLATION);
    answer
}

/// The browser asks again for each answer that a route does not say how to keep.
async fn checked_again(mut answer: Response) -> Response {
    let again = HeaderValue::from_static(aula_cdn::cache_control("", true));
    answer.headers_mut().entry(header::CACHE_CONTROL).or_insert(again);
    answer
}

/// What `encodeURIComponent` of a browser writes with `%`.
const COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

/// The pages and the actions of the web app need a session. With none, the browser signs in and
/// comes back.
async fn signed_in(
    State(server): State<Arc<Server>>,
    request: Request,
    next: Next,
) -> Result<Response, Failure> {
    if !in_web_app(request.uri().path()) || server.person(request.headers()).await?.is_some() {
        return Ok(next.run(request).await);
    }
    let asked = request.uri().path_and_query().map_or("/", |asked| asked.as_str());
    let url = format!("/login?next={}", utf8_percent_encode(asked, COMPONENT));
    away(request.headers(), &url)
}

/// Whether `path` is in the web app: a page, an action or a picture, also one that does not exist.
fn in_web_app(path: &str) -> bool {
    const PREFIXES: [&str; 6] =
        ["/projects/", "/builds", "/deployments", "/r/", "/actions/", "/stills/"];
    path == "/" || path == "/projects" || PREFIXES.iter().any(|prefix| path.starts_with(prefix))
}

async fn missing_page(uri: Uri) -> Response {
    if in_web_app(uri.path()) { plain(StatusCode::NOT_FOUND, "not found") } else { missing().await }
}

async fn missing() -> Response {
    text(StatusCode::NOT_FOUND, "not found")
}
