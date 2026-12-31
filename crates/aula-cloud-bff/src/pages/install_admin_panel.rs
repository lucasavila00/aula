//! The pages Organizations, People and Activity of the Install Admin Panel. `install_settings.rs` has the page Settings.

use aula_cloud_contract::{
    CursorQuery, InstallActivityProps, InstallOrgsProps, InstallPeopleProps, ListQuery, PageHead,
};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::view::{bar_of_no_member, page_head};
use crate::install_admin_panel::InstallAdmin;
use crate::paging::at_url;
use crate::search::words_of;

/// The head of the page `title` of the Install Admin Panel.
pub fn head_of_install_admin_panel(title: &str) -> PageHead {
    page_head(&[title, "Install Admin Panel"])
}

pub async fn orgs(
    app: WebApp,
    admin: InstallAdmin,
    request: Request,
    (): (),
    ListQuery { q, cursor }: ListQuery,
) -> Result<InstallOrgsProps, Reply> {
    let words = words_of(q.as_deref());
    let orgs = app.server.install_orgs(&admin, &words, cursor.as_deref()).await?;
    Ok(InstallOrgsProps {
        bar: bar_of_no_member(&app.server, Some(&admin.person)),
        head: head_of_install_admin_panel("Organizations"),
        orgs: at_url(&request, orgs, |page| page.previous_cursor.as_ref())?,
    })
}

pub async fn people(
    app: WebApp,
    admin: InstallAdmin,
    request: Request,
    (): (),
    ListQuery { q, cursor }: ListQuery,
) -> Result<InstallPeopleProps, Reply> {
    let words = words_of(q.as_deref());
    let people = app.server.install_people(&admin, &words, cursor.as_deref()).await?;
    Ok(InstallPeopleProps {
        bar: bar_of_no_member(&app.server, Some(&admin.person)),
        head: head_of_install_admin_panel("People"),
        people: at_url(&request, people, |page| page.previous_cursor.as_ref())?,
    })
}

pub async fn activity(
    app: WebApp,
    admin: InstallAdmin,
    request: Request,
    (): (),
    query: CursorQuery,
) -> Result<InstallActivityProps, Reply> {
    let activity = app.server.install_activity(&admin, query.cursor.as_deref()).await?;
    Ok(InstallActivityProps {
        bar: bar_of_no_member(&app.server, Some(&admin.person)),
        head: head_of_install_admin_panel("Activity"),
        activity: at_url(&request, activity, |page| page.previous_cursor.as_ref())?,
    })
}
