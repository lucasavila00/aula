//! The page of the activity: the actions of all the projects.

use aula_cloud_contract::ActivityProps;
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::view::View;

pub async fn activity(
    app: WebApp,
    request: Request,
    (): (),
    (): (),
) -> Result<ActivityProps, Reply> {
    activity_page(&View::of(&app, &request).await?, None).await
}

/// The page at `cursor` of the actions.
pub async fn activity_page(view: &View, cursor: Option<&str>) -> Result<ActivityProps, Reply> {
    let activity = view.server.activity(cursor, view.person.in_web_app()).await?;
    let activity = activity.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(ActivityProps { bar: view.bar_of_home(), activity })
}
