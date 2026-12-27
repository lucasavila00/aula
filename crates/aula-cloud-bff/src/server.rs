//! The state of the server.

use std::sync::Arc;
use std::time::Duration;

use aula_cloud_store::{Store, database};
use aula_diagnostic::causes;
use axum::Router;
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware;
use axum::response::Response;
use reqwest::redirect::Policy;
use reqwest::{Client, ClientBuilder};
use tokio::sync::watch;

use crate::answer::{Failure, text};
use crate::git_build::GitBuild;
use crate::issuer::Discovery;
use crate::memory::Memory;
use crate::pages::WebApp;
use crate::routes::Routes;
use crate::settings::Settings;
use crate::web_app;

/// What a route needs of the install.
pub struct Server {
    pub settings: Settings,
    /// The database and the bucket.
    pub store: Store,
    /// The JSON files of the builds that it read.
    pub memory: Memory,
    /// The git + build server.
    pub git: GitBuild,
    /// The network.
    pub http: Client,
    /// The network, for the files of aula's CDN: a redirect goes on.
    pub cdn: Client,
    /// What the issuer says of itself.
    pub discovery: Discovery,
    pub web_app: web_app::WebApp,
    /// Whether the server stops: no request waits for a build.
    pub stopping: watch::Sender<bool>,
}

impl Server {
    /// The server of `settings`. It starts also when the git + build server does not answer.
    pub async fn open(settings: Settings, web_app: web_app::WebApp) -> Result<Arc<Self>, Failure> {
        let store = Store::open(&settings.access).await?;
        let git = GitBuild {
            http: client()
                .redirect(Policy::none())
                .connect_timeout(Duration::from_secs(5))
                .build()?,
            url: settings.git_build_url.clone(),
            token: store.s2s_token().await?,
            contract: aula_cloud_s2s_contract::contract(),
        };
        Ok(Arc::new(Self {
            settings,
            store,
            memory: Memory::default(),
            git,
            http: client().redirect(Policy::none()).build()?,
            cdn: client().build()?,
            discovery: Discovery::default(),
            web_app,
            stopping: watch::Sender::new(false),
        }))
    }
}

/// A client. A server closes a connection that has no request for some seconds, and a request that is sent at that moment
/// is lost. So a request never uses a connection that was idle for more than one second.
fn client() -> ClientBuilder {
    Client::builder().pool_idle_timeout(Duration::from_secs(1))
}

/// The answer of each request.
pub fn router(server: &Arc<Server>) -> Router {
    let routes = Arc::new(Routes::new(server));
    Router::new()
        .fallback(async move |request: Request| routes.answer(request).await)
        .layer(middleware::map_response(checked_again))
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
