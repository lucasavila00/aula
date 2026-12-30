//! The state of the server.

use std::sync::Arc;
use std::time::Duration;

use aula_cloud_store::orgs::OrgId;
use aula_cloud_store::{LONGEST, Store, database, open_database};
use aula_diagnostic::causes;
use axum::Router;
use axum::extract::Request;
use axum::http::StatusCode;
use axum::response::Response;
use reqwest::redirect::Policy;
use reqwest::{Client, ClientBuilder};
use tokio::sync::watch;

use crate::answer::{Failure, text};
use crate::config::Config;
use crate::git_build::GitBuild;
use crate::issuer::Discovery;
use crate::memory::Memory;
use crate::orgs::seed_org;
use crate::pages::WebApp;
use crate::routes::Routes;
use crate::web_app;

/// What a route needs of the install.
pub struct Server {
    /// What its config file says.
    pub config: Config,
    /// The database, the bucket and the settings that an install admin changes.
    pub store: Store,
    /// The organization of `seedOrg`.
    pub seed_org: OrgId,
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
    /// The server of `config`, after it put the files of `web_app` in the bucket. It starts also when the git + build server does not answer.
    pub async fn open(config: Config, web_app: web_app::WebApp) -> Result<Arc<Self>, Failure> {
        let database = open_database(&config.database_url, &config.secrets.password).await?;
        let store = Store::open(database, &config.s3, &config.secrets.key, LONGEST).await?;
        web_app.store(&store.bucket).await?;
        let git = GitBuild {
            http: client()
                .redirect(Policy::none())
                .connect_timeout(Duration::from_secs(5))
                .build()?,
            url: config.git_build_url.clone(),
            token: store.s2s_token().await?,
            contract: aula_cloud_s2s_contract::contract(),
        };
        let seed_org = seed_org(&store, &config.seed_org).await?;
        // The last step: a server that cannot start does not change the config of the git + build server.
        config.shared().write(&store.database).await?;
        Ok(Arc::new(Self {
            seed_org,
            config,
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
