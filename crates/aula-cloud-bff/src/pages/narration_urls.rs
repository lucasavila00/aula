//! The page of the narration URLs, only for an admin. It changes nothing: an agent makes and expires a URL.

use aula_cloud_contract::{NarrationUrlsProps, OrgPath, SearchQuery};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::view::{View, page_head};
use crate::levels::Allowed;
use crate::search::words_of;

pub async fn narration_urls(
    _: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    _: OrgPath,
    query: SearchQuery,
) -> Result<NarrationUrlsProps, Reply> {
    narration_urls_page(&view, &allowed, &query, None).await
}

/// The page at `cursor` of the narration URLs that `query` keeps.
pub async fn narration_urls_page(
    view: &View,
    allowed: &Allowed,
    query: &SearchQuery,
    cursor: Option<&str>,
) -> Result<NarrationUrlsProps, Reply> {
    let urls = view.server.narration_urls(allowed, &words_of(query.q.as_deref()), cursor).await?;
    let urls = urls.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(NarrationUrlsProps {
        bar: view.bar_of_home(),
        head: page_head(&["Narration URLs"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        urls,
    })
}
