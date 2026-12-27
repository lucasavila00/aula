//! The page of the people: each member of the space, with their level.

use aula_cloud_contract::{PeopleProps, SpacePath};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::view::{View, page_head};

pub async fn people(
    _: WebApp,
    view: View,
    _: Request,
    _: SpacePath,
    (): (),
) -> Result<PeopleProps, Reply> {
    people_page(&view, None).await
}

/// The page at `cursor` of the people.
pub async fn people_page(view: &View, cursor: Option<&str>) -> Result<PeopleProps, Reply> {
    let people = view.server.people(&view.member, cursor).await?;
    let people = people.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(PeopleProps {
        bar: view.bar_of_home(),
        head: page_head(&["People"]),
        space: view.space().space,
        people,
    })
}
