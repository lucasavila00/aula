//! The page of the people, only for an admin: each member of the organization, with their level.

use aula_cloud_contract::{OrgPath, PeopleProps, SearchQuery};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::view::{View, page_head};
use crate::levels::Allowed;
use crate::search::words_of;

pub async fn people(
    _: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    _: OrgPath,
    query: SearchQuery,
) -> Result<PeopleProps, Reply> {
    people_page(&view, &allowed, &query, None).await
}

/// The page at `cursor` of the people that `query` keeps.
pub async fn people_page(
    view: &View,
    allowed: &Allowed,
    query: &SearchQuery,
    cursor: Option<&str>,
) -> Result<PeopleProps, Reply> {
    let people = view.server.people(allowed, &words_of(query.q.as_deref()), cursor).await?;
    let people = people.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(PeopleProps {
        bar: view.bar_of_home(),
        head: page_head(&["People"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        people,
    })
}
