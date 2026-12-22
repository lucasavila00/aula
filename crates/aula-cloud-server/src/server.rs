//! The routes of the two origins.

use std::io;
use std::sync::Arc;

use aula_git_server::Repositories;
use axum::Router;
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware;
use axum::response::Response;
use axum::routing::any;
use sqlx::SqlitePool;
use tower::ServiceExt as _;

use crate::answer::{ISOLATION, text};
use crate::files::Files;
use crate::settings::Settings;
use crate::web_app::{self, WebApp};
use crate::{artifacts, git, oauth, pages, session};

/// What a route needs of the install.
pub struct Server {
    pub settings: Settings,
    pub database: SqlitePool,
    pub files: Files,
    /// The git repositories of the projects.
    pub repositories: Repositories,
    /// The network.
    pub http: reqwest::Client,
    pub web_app: WebApp,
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
    let media = Router::new().fallback(missing);
    // The two origins are one server: the `Host` header tells them apart.
    let host = server.settings.media.host.clone();
    let origins = Router::new()
        .fallback(async move |request: Request| {
            let asked = request.headers().get(header::HOST);
            let origin =
                if asked.is_some_and(|asked| asked == host.as_str()) { media } else { app };
            origin.oneshot(request).await
        })
        .layer(middleware::map_response(checked_again));
    Ok(Router::new()
        .route("/app/{*path}", any(web_app::file))
        .fallback_service(origins)
        .with_state(server.clone()))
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

async fn missing() -> Response {
    text(StatusCode::NOT_FOUND, "not found")
}
