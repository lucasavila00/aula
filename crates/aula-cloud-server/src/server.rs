//! The state of the server.

use std::io;
use std::sync::Arc;

use aula_cloud_store::{Store, database};
use aula_diagnostic::causes;
use axum::Router;
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware;
use axum::response::Response;
use reqwest::redirect::Policy;
use tokio::sync::{Mutex, watch};

use crate::answer::{Failure, text};
use crate::git_build::GitBuild;
use crate::git_build::project_git::ProjectGit;
use crate::issuer::Discovery;
use crate::pages::WebApp;
use crate::routes::Routes;
use crate::settings::Settings;
use crate::sign_in::Unknown;
use crate::web_app;

/// What a route needs of the install.
pub struct Server {
    pub settings: Arc<Settings>,
    /// The database and the files that the viewers load.
    pub store: Store,
    /// The reads of git, and the repository of a new project.
    pub git: ProjectGit,
    /// The other calls to the side of git and the builds: `git_build/mod.rs` lists them.
    pub git_build: Arc<GitBuild>,
    /// The network.
    pub http: reqwest::Client,
    /// The network, for the files of aula's CDN: a redirect goes on.
    pub cdn: reqwest::Client,
    /// What the issuer says of itself.
    pub discovery: Discovery,
    pub web_app: web_app::WebApp,
    /// The turns of `renew`: a sign-in has the one at its id modulo the length.
    pub refreshes: [Mutex<Option<Unknown>>; 64],
    /// The locks of the CDN files that the server gets: a file has the one at the hash of its key.
    pub mirrors: [Mutex<()>; 64],
    /// The lock of the threads: a message and a publish take it, so a new thread cannot miss the publish.
    pub threads: Arc<Mutex<()>>,
    /// Whether the server stops: no request waits for a build that did not start.
    pub stopping: watch::Sender<bool>,
}

impl Server {
    /// The server of `settings`, and its folders. `queue::start` starts its builds.
    pub async fn open(settings: Settings, web_app: web_app::WebApp) -> Result<Arc<Self>, Failure> {
        let settings = Arc::new(settings);
        let git_build = GitBuild::open(settings.clone()).await?;
        Ok(Arc::new(Self {
            settings,
            store: git_build.store.clone(),
            git: git_build.git.clone(),
            http: aula_cloud_build::client().redirect(Policy::none()).build()?,
            cdn: aula_cloud_build::client().build()?,
            discovery: Discovery::default(),
            web_app,
            refreshes: std::array::from_fn(|_| Mutex::default()),
            mirrors: std::array::from_fn(|_| Mutex::new(())),
            threads: git_build.threads.clone(),
            stopping: git_build.stopping.clone(),
            git_build,
        }))
    }
}

/// The answer of each request.
pub fn router(server: &Arc<Server>) -> io::Result<Router> {
    let routes = Arc::new(Routes::new(server)?);
    Ok(Router::new()
        .fallback(async move |request: Request| routes.answer(request).await)
        .layer(middleware::map_response(checked_again)))
}

/// Says if the database answers: for a probe, with any `Host`.
pub async fn health(app: WebApp, (): (), _: Request, (): ()) -> Response {
    match database::check(&app.server.store.database).await {
        Ok(()) => text(StatusCode::OK, "ok"),
        Err(failure) => {
            eprintln!("aula-cloud error: the database gives no answer: {}", causes(&*failure));
            text(
                StatusCode::SERVICE_UNAVAILABLE,
                "the database of aula-cloud gives no answer: its log has the error",
            )
        }
    }
}

/// The browser asks again for each answer that a route does not say how to keep.
async fn checked_again(mut answer: Response) -> Response {
    let again = HeaderValue::from_static(aula_cdn::cache_control("", true));
    answer.headers_mut().entry(header::CACHE_CONTROL).or_insert(again);
    answer
}
