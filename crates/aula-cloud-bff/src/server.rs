//! The state of the server.

use std::sync::Arc;
use std::time::Duration;

use aula_cloud_store::{Store, database};
use aula_diagnostic::causes;
use axum::Router;
use axum::extract::Request;
use axum::http::StatusCode;
use axum::response::Response;
use reqwest::redirect::Policy;
use reqwest::{Client, ClientBuilder};
use tokio::sync::watch;

use crate::answer::{Failure, text};
use crate::git_build::GitBuild;
use crate::issuer::Discoveries;
use crate::memory::Memory;
use crate::pages::WebApp;
use crate::routes::Routes;
use crate::settings::Settings;
use crate::sign_in::Authentication;
use crate::spaces::StaticSpaceManager;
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
    /// Who has a sign-in. Only the guard asks it (`levels.rs`).
    pub authentication: Arc<Authentication>,
    /// The spaces, and who is in each one.
    pub spaces: StaticSpaceManager,
    /// The network, for the files of aula's CDN: a redirect goes on.
    pub cdn: Client,
    pub web_app: web_app::WebApp,
    /// Whether the server stops: no request waits for a build.
    pub stopping: watch::Sender<bool>,
}

impl Server {
    /// The server of `settings`, after it put the files of `web_app` in the bucket. It starts also when the git + build server does not answer.
    pub async fn open(settings: Settings, web_app: web_app::WebApp) -> Result<Arc<Self>, Failure> {
        let store = Store::open(&settings.access).await?;
        web_app.store(&store.bucket).await?;
        let git = GitBuild {
            http: client()
                .redirect(Policy::none())
                .connect_timeout(Duration::from_secs(5))
                .build()?,
            url: settings.git_build_url.clone(),
            token: store.s2s_token().await?,
            contract: aula_cloud_s2s_contract::contract(),
        };
        let authentication = Authentication {
            database: store.database.clone(),
            http: client().redirect(Policy::none()).build()?,
            app: settings.app_url.url.clone(),
            secret: settings.token_signing_secret.clone(),
            discoveries: Discoveries::default(),
        };
        let spaces = StaticSpaceManager::open(&store, &settings.spaces).await?;
        Ok(Arc::new(Self {
            authentication: Arc::new(authentication),
            spaces,
            settings,
            store,
            memory: Memory::default(),
            git,
            cdn: client().build()?,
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
    Router::new().fallback(async move |request: Request| routes.answer(request).await)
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
