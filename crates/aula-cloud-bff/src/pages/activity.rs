//! The page of the activity: the actions of all the projects of the organization, and those of an admin in no project.

use aula_cloud_contract::{ActivityProps, ActivityView, OrgPath};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::view::{View, page_head};

pub async fn activity(
    _: WebApp,
    view: View,
    _: Request,
    _: OrgPath,
    (): (),
) -> Result<ActivityProps, Reply> {
    activity_page(&view, ActivityView::Mine, None).await
}

/// The page at `cursor` of the actions of `shown`.
pub async fn activity_page(
    view: &View,
    shown: ActivityView,
    cursor: Option<&str>,
) -> Result<ActivityProps, Reply> {
    let activity = view.server.activity(shown, cursor, &view.member).await?;
    let activity = activity.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(ActivityProps {
        bar: view.bar_of_home(),
        head: page_head(&["Activity"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        view: shown,
        activity,
    })
}
