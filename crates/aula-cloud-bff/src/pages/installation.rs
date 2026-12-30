//! The pages Organizations, People and Activity of the admin panel. `installation_settings.rs` has the page Settings.

use aula_cloud_contract::{
    CursorQuery, InstallationActivityProps, InstallationOrgsProps, InstallationPeopleProps,
    ListQuery, PageHead, TopBarData, TopBarUp,
};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::view::{bar_of_no_org, page_head, root};
use crate::installation::InstallationAdmin;
use crate::paging::at_url;
use crate::search::words_of;
use crate::server::Server;

/// The top bar of the pages of the admin panel: they are below the organizations of the person.
pub fn bar_of_panel(server: &Server, admin: &InstallationAdmin) -> TopBarData {
    let up = Some(TopBarUp { project: None, href: root(), level: None });
    TopBarData { up, ..bar_of_no_org(server, Some(&admin.person)) }
}

/// The head of the page `title` of the admin panel.
pub fn head_of_panel(title: &str) -> PageHead {
    page_head(&[title, "Admin panel"])
}

pub async fn orgs(
    app: WebApp,
    admin: InstallationAdmin,
    request: Request,
    (): (),
    ListQuery { q, cursor }: ListQuery,
) -> Result<InstallationOrgsProps, Reply> {
    let words = words_of(q.as_deref());
    let orgs = app.server.installation_orgs(&admin, &words, cursor.as_deref()).await?;
    Ok(InstallationOrgsProps {
        bar: bar_of_panel(&app.server, &admin),
        head: head_of_panel("Organizations"),
        orgs: at_url(&request, orgs, |page| page.previous_cursor.as_ref())?,
    })
}

pub async fn people(
    app: WebApp,
    admin: InstallationAdmin,
    request: Request,
    (): (),
    ListQuery { q, cursor }: ListQuery,
) -> Result<InstallationPeopleProps, Reply> {
    let words = words_of(q.as_deref());
    let people = app.server.installation_people(&admin, &words, cursor.as_deref()).await?;
    Ok(InstallationPeopleProps {
        bar: bar_of_panel(&app.server, &admin),
        head: head_of_panel("People"),
        people: at_url(&request, people, |page| page.previous_cursor.as_ref())?,
    })
}

pub async fn activity(
    app: WebApp,
    admin: InstallationAdmin,
    request: Request,
    (): (),
    query: CursorQuery,
) -> Result<InstallationActivityProps, Reply> {
    let activity = app.server.installation_activity(&admin, query.cursor.as_deref()).await?;
    Ok(InstallationActivityProps {
        bar: bar_of_panel(&app.server, &admin),
        head: head_of_panel("Activity"),
        activity: at_url(&request, activity, |page| page.previous_cursor.as_ref())?,
    })
}
