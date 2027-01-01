//! The page of the activity: the actions of all the projects of the organization, and those of an admin in no project.

use crate::answer::Reply;
use aula_cloud_contract::{ActivityProps, ActivityQuery, ActivityView, OrgPath};
use aula_inertia::Request;

use super::WebApp;
use super::view::{View, page_head};
use crate::paging::at_url;
use crate::search::words_of;

pub async fn activity(
    _: WebApp,
    view: View,
    request: Request,
    _: OrgPath,
    query: ActivityQuery,
) -> Result<ActivityProps, Reply> {
    let shown = query.view.unwrap_or(ActivityView::Mine);
    let words = words_of(query.q.as_deref());
    let activity =
        view.server.activity(shown, &words, query.cursor.as_deref(), &view.member).await?;
    let activity = at_url(&request, activity, |page| page.previous_cursor.as_ref())?;
    Ok(ActivityProps {
        bar: view.bar_of_home(),
        head: page_head(&["Activity"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        activity,
    })
}
