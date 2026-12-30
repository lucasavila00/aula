//! The tabs Admins and Activity of the installation. `installation_settings.rs` has the tab Settings.

use aula_cloud_contract::{
    AddInstallationAdmin, CursorQuery, EmailErrors, INSTALLATION_ADMINS, InstallationActivityProps,
    InstallationAdminsProps, RemoveInstallationAdmin, TopBarData, TopBarUp,
};
use aula_inertia::{Reply, Request, page_again, redirect};

use super::WebApp;
use super::view::{bar_of_no_org, page_head, root};
use crate::levels::InstallationAdmin;
use crate::paging::at_url;
use crate::server::Server;

/// The top bar of the pages of the installation: they are below the organizations of the person.
pub fn bar_of_installation(server: &Server, admin: &InstallationAdmin) -> TopBarData {
    let up = Some(TopBarUp { project: None, href: root(), level: None });
    TopBarData { up, ..bar_of_no_org(server, Some(&admin.person)) }
}

pub async fn admins(
    app: WebApp,
    admin: InstallationAdmin,
    _: Request,
    (): (),
    (): (),
) -> Result<InstallationAdminsProps, Reply> {
    Ok(InstallationAdminsProps {
        bar: bar_of_installation(&app.server, &admin),
        head: page_head(&["Installation admins"]),
        admins: app.server.installation_admins(&admin).await?,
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
        bar: bar_of_installation(&app.server, &admin),
        head: page_head(&["Installation activity"]),
        activity: at_url(&request, activity, |page| page.previous_cursor.as_ref())?,
    })
}

pub async fn add_admin(
    app: WebApp,
    admin: InstallationAdmin,
    _: Request,
    body: AddInstallationAdmin,
) -> Result<Reply, Reply> {
    let back = INSTALLATION_ADMINS.href(&(), &());
    Ok(match app.server.add_installation_admin(&admin, &body.email).await? {
        Ok(()) => redirect(back),
        Err(email) => page_again(back, &EmailErrors { email }),
    })
}

/// A person who removes themselves goes to the page that they can still open.
pub async fn remove_admin(
    app: WebApp,
    admin: InstallationAdmin,
    _: Request,
    body: RemoveInstallationAdmin,
) -> Result<Reply, Reply> {
    app.server.remove_installation_admin(&admin, &body.person).await?;
    let is_self = admin.person.id.key() == body.person;
    Ok(redirect(if is_self { root() } else { INSTALLATION_ADMINS.href(&(), &()) }))
}
