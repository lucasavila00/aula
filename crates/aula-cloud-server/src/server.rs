//! The routes of the two origins.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use std::{fs, io};

use aula_cloud_build::{Install, Limits};
use aula_git_server::Repositories;
use axum::Router;
use axum::extract::{Request, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware;
use axum::response::Response;
use axum::routing::{any, get};
use reqwest::redirect::Policy;
use sqlx::SqlitePool;
use tokio::sync::{Mutex, Notify, Semaphore};
use tower::ServiceExt as _;

use crate::answer::{Failure, ISOLATION, text};
use crate::files::{self, Files};
use crate::issuer::Discovery;
use crate::settings::{Settings, TMP};
use crate::sign_in::Unknown;
use crate::web_app::{self, WebApp};
use crate::{artifacts, builds, cdn, database, git, media, oauth, pages, session};

/// What a route needs of the install.
pub struct Server {
    pub settings: Settings,
    pub database: SqlitePool,
    pub files: Files,
    /// The work folders of the builds that run. The next start deletes them.
    pub work: PathBuf,
    /// The git repositories of the projects.
    pub repositories: Repositories,
    /// The network.
    pub http: reqwest::Client,
    /// What the issuer says of itself.
    pub discovery: Discovery,
    pub web_app: WebApp,
    /// What is the same for each build.
    pub install: Install,
    /// The slots of `buildsAtOnce`.
    pub slots: Arc<Semaphore>,
    /// Tells who waits that a build ended.
    pub ended: Notify,
    /// The turns of `renew`: a sign-in has the one at its id modulo the length.
    pub refreshes: [Mutex<Option<Unknown>>; 64],
    /// The locks of the CDN files that the server gets: a file has the one at the hash of its key.
    pub mirrors: [Mutex<()>; 64],
    /// The lock of the threads: a message and a publish take it, so a new thread cannot miss the publish.
    pub threads: Mutex<()>,
    /// The slots of the CDN files that it gets and does not keep.
    pub passed: Semaphore,
}

/// The most memory of a run of the aula program.
const MEMORY: u64 = 4 << 30;
/// The most time of a run of the aula program.
const TIME: Duration = Duration::from_secs(15 * 60);

impl Server {
    /// The server of `settings`, and its folders. The builds that ran when it stopped are stopped.
    pub async fn open(settings: Settings, web_app: WebApp) -> Result<Arc<Self>, Failure> {
        fs::create_dir_all(&settings.data)?;
        let database = database::open(&settings.database).await?;
        let files = Files::open(settings.files.clone(), settings.data.join(TMP))?;
        let work = settings.builds.join("tmp");
        files::empty(&work)?;
        fs::create_dir_all(&settings.repositories)?;
        let repositories = Repositories::open(&settings.repositories, settings.app.root.clone())?;
        let programs = settings.builds.join("programs");
        fs::create_dir_all(&programs)?;
        let http = aula_cloud_build::client().redirect(Policy::none()).build()?;
        let install = Install {
            // The release of a program redirects.
            http: aula_cloud_build::client().build()?,
            registry: settings.sources.npm.clone(),
            releases: settings.sources.releases.clone(),
            programs,
            app: settings.app.root.clone(),
            language: settings.language.clone(),
            limits: Limits { memory: MEMORY, time: TIME },
        };
        let slots = Arc::new(Semaphore::new(settings.limits.builds_at_once.get() as usize));
        let server = Self {
            settings,
            database,
            files,
            work,
            repositories,
            http,
            discovery: Discovery::default(),
            web_app,
            install,
            slots,
            ended: Notify::new(),
            refreshes: std::array::from_fn(|_| Mutex::default()),
            mirrors: std::array::from_fn(|_| Mutex::new(())),
            threads: Mutex::new(()),
            passed: Semaphore::new(cdn::PASSED),
        };
        builds::stop_unfinished(&server).await?;
        Ok(Arc::new(server))
    }

    /// Whether a build runs now.
    pub fn builds_now(&self) -> bool {
        self.slots.available_permits() < self.settings.limits.builds_at_once.get() as usize
    }
}

/// All the routes.
pub fn router(server: &Arc<Server>) -> io::Result<Router> {
    let pages = Router::new()
        .route("/login", any(session::login))
        .route("/callback", any(session::callback))
        .route("/signed-out", any(session::signed_out))
        .route("/authorize", any(oauth::authorize))
        .route("/api/artifacts/{*path}", any(artifacts::answer))
        .fallback(pages::page)
        .layer(middleware::map_response(isolated))
        .with_state(server.clone());
    let app = pages.merge(oauth::router(server)).merge(git::router(server)?);
    let media = Router::new().fallback(media::answer).with_state(server.clone());
    // The two origins are one server: the `Host` header tells them apart.
    let host = server.settings.media.host.clone();
    Ok(Router::new()
        .route("/health", get(health))
        .route("/app/{*path}", any(web_app::file))
        .route("/aula-cdn/{*key}", any(cdn::file))
        .with_state(server.clone())
        .fallback(async move |request: Request| {
            let asked = request.headers().get(header::HOST);
            let origin =
                if asked.is_some_and(|asked| asked == host.as_str()) { media } else { app };
            origin.oneshot(request).await
        })
        .layer(middleware::map_response(checked_again)))
}

/// Says if the server can read its database: for a probe, with any `Host`.
async fn health(State(server): State<Arc<Server>>) -> Response {
    match database::check(&server.database).await {
        Ok(()) => text(StatusCode::OK, "ok"),
        Err(failure) => {
            eprintln!("aula-cloud error: the database cannot be read: {failure}");
            text(
                StatusCode::SERVICE_UNAVAILABLE,
                "aula-cloud cannot read its database: its log has the error",
            )
        }
    }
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
