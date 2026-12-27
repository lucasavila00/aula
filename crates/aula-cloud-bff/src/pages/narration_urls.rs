//! The page of the narration URLs, only for an admin. It changes nothing: an agent makes and expires a URL.

use aula_cloud_contract::{NarrationUrlsProps, SpacePath};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::view::{View, page_head};
use crate::levels::Allowed;

pub async fn narration_urls(
    _: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    _: SpacePath,
    (): (),
) -> Result<NarrationUrlsProps, Reply> {
    narration_urls_page(&view, &allowed, None).await
}

/// The page at `cursor` of the narration URLs.
pub async fn narration_urls_page(
    view: &View,
    allowed: &Allowed,
    cursor: Option<&str>,
) -> Result<NarrationUrlsProps, Reply> {
    let urls = view.server.narration_urls(allowed, cursor).await?;
    let urls = urls.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(NarrationUrlsProps {
        bar: view.bar_of_home(),
        head: page_head(&["Narration URLs"]),
        space: view.space().space,
        urls,
    })
}
