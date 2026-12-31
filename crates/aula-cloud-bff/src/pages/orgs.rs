//! The page `/`: the organizations of the person. The page Settings of an organization, and the actions that make
//! and change one.

use aula_cloud_contract::{
    AutoJoin, CreateOrg, LeaveOrg, ListQuery, NameErrors, ORG_SETTINGS, OrgPath, OrgSection,
    OrgSectionProject, OrgSettingsProps, OrgsProps, PEOPLE, RenameOrg, SetAutoJoin, TransferOrg,
};
use aula_cloud_rules::{Right, Role};
use aula_cloud_store::orgs::OrgAddress;
use aula_inertia::{Reply, Request, failure, page_again, redirect};
use axum::http::StatusCode;

use super::actions::page_of;
use super::view::{View, bar_of_no_member, home, missing, page_head, root};
use super::{WebApp, welcome};
use crate::answer::Failure;
use crate::orgs::new_address;
use crate::projects::{NewestProject, NewestProjects};
use crate::records::clean_name;
use crate::roles::{Allowed, Member};
use crate::server::Server;
use crate::sign_in::Person;

/// The most projects of an organization on the page `/`: with their pictures, they are about one screen of a laptop.
const PROJECTS_OF_ORG: i64 = 3;

/// The most videos of a project on the page `/`: about two times the width of its row.
const VIDEOS_OF_PROJECT: usize = 8;

/// The organizations of the person with their newest projects, also when there is one organization or none.
pub async fn orgs(
    app: WebApp,
    person: Option<Person>,
    request: Request,
    (): (),
    (): (),
) -> Result<OrgsProps, Reply> {
    let person = person.ok_or_else(|| welcome(&request))?;
    let server = &app.server;
    let members = server.memberships(&person).await?;
    let mut newest =
        server.newest_projects(&members, PROJECTS_OF_ORG).await.map_err(Failure::from)?;
    let mut orgs = Vec::new();
    for Member { org, .. } in members {
        let NewestProjects { first, count } = newest.remove(org.id.key()).unwrap_or_default();
        let mut projects = Vec::new();
        for project in first {
            projects.push(section_project(server, project).await?);
        }
        let address = org.address.to_string();
        orgs.push(OrgSection { address, name: org.name, projects, project_count: count });
    }
    Ok(OrgsProps {
        bar: bar_of_no_member(server, Some(&person)),
        head: page_head(&["Your organizations"]),
        app: server.config.app_url.url.clone(),
        can_create: server.store.settings.now().can_create_orgs,
        orgs,
    })
}

/// A project of the page `/`, with its first published videos.
async fn section_project(
    server: &Server,
    NewestProject { project, site }: NewestProject,
) -> Result<OrgSectionProject, Failure> {
    let (mut videos, mut video_count) = (Vec::new(), 0);
    if let Some(id) = site {
        let site = server.site(&id).await?.ok_or_else(|| format!("the bucket has no site {id}"))?;
        let all: Vec<_> = site.playlists().flat_map(|(_, videos)| videos).collect();
        video_count = all.len();
        videos = server.published_videos(&project, &id, all.into_iter().take(VIDEOS_OF_PROJECT));
    }
    let address = project.address.to_string();
    Ok(OrgSectionProject { address, name: project.name, videos, video_count })
}

/// Makes an organization. The person is its owner. An install admin has no exception.
pub async fn create(
    app: WebApp,
    person: Person,
    _: Request,
    body: CreateOrg,
) -> Result<Reply, Reply> {
    let server = &app.server;
    if !server.store.settings.now().can_create_orgs {
        return Err(failure(StatusCode::FORBIDDEN, "Nobody can make an organization here."));
    }
    let (name, address) = (clean_name(&body.name), new_address(&body.address));
    if let (false, Ok(address)) = (name.is_empty(), &address)
        && server.create_org(address, &name, &person.id).await?
    {
        return Ok(redirect(home(address)));
    }
    Ok(page_again(root(), &errors(server, &name, &address, None).await?))
}

/// The page Settings of an organization, for each member: each one but the owner can leave there. A part that the person cannot
/// change is not there.
pub async fn settings(
    _: WebApp,
    view: View,
    _: Request,
    _: OrgPath,
    (): (),
) -> Result<OrgSettingsProps, Reply> {
    let View { server, member, settings } = &view;
    let org = &member.org.id;
    let auto_join = if settings.can_auto_join && member.role.has(Right::ChangeOrgSettings) {
        let role = server.auto_join_role(org).await.map_err(Failure::from)?;
        Some(AutoJoin { role })
    } else {
        None
    };
    let members = if member.role.has(Right::TransferOrg) {
        Some(server.members_but_owner(org).await.map_err(Failure::from)?)
    } else {
        None
    };
    Ok(OrgSettingsProps {
        bar: view.bar_of_home(),
        head: page_head(&["Settings", &member.org.name]),
        org: view.org().org,
        org_name: member.org.name.clone(),
        open_items: view.open_items().await?,
        app: server.config.app_url.url.clone(),
        auto_join,
        members,
    })
}

/// Sets which role each person gets who signs in. The page Settings shows the new value.
pub async fn set_auto_join(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    SetAutoJoin { role }: SetAutoJoin,
) -> Result<Reply, Reply> {
    if !view.settings.can_auto_join {
        let why =
            "The settings of this install do not let an organization add everyone who signs in.";
        return Err(failure(StatusCode::FORBIDDEN, why));
    }
    if role == Some(Role::Owner) {
        return Err(failure(StatusCode::BAD_REQUEST, "an organization has one owner"));
    }
    app.server.set_auto_join(&allowed, role).await.map_err(Failure::from)?;
    Ok(redirect(ORG_SETTINGS.href(&view.org(), &())))
}

/// Makes a member the owner. The page of the people shows the two new roles.
pub async fn transfer(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    TransferOrg { person }: TransferOrg,
) -> Result<Reply, Reply> {
    if !app.server.transfer_org(&allowed, &person).await.map_err(Failure::from)? {
        return Err(missing("there is no such person"));
    }
    Ok(redirect(PEOPLE.href(&view.org(), &ListQuery { q: None, cursor: None })))
}

/// Takes the person out of the organization. They then see their other organizations.
pub async fn leave(app: WebApp, view: View, _: Request, _: LeaveOrg) -> Result<Reply, Reply> {
    if !app.server.leave(&view.member).await? {
        let why = "The owner cannot leave. Transfer the organization first.";
        return Err(failure(StatusCode::FORBIDDEN, why));
    }
    Ok(redirect(root()))
}

/// Gives an organization its name and its main address. The page `back` shows why it cannot.
pub async fn rename(
    app: WebApp,
    (_, allowed): (View, Allowed),
    _: Request,
    body: RenameOrg,
) -> Result<Reply, Reply> {
    let (server, back) = (&app.server, page_of(&app, &body.back)?);
    let (name, address) = (clean_name(&body.name), new_address(&body.address));
    if let (false, Ok(address)) = (name.is_empty(), &address)
        && server.rename_org(&allowed, &name, address).await?
    {
        // A page of the organization moves to its main address.
        return Ok(redirect(back));
    }
    Ok(page_again(back, &errors(server, &name, &address, Some(&allowed)).await?))
}

/// The errors of the name `name`, and of `address` for the organization of `of` (`None` for a new one).
async fn errors(
    server: &Server,
    name: &str,
    address: &Result<OrgAddress, String>,
    of: Option<&Allowed>,
) -> Result<NameErrors, Failure> {
    let address = match address {
        Err(refused) => Some(refused.clone()),
        Ok(address) => {
            let owner = server.store.org(address.as_str()).await?;
            let other = owner.filter(|owner| of.is_none_or(|of| of.org.id != owner.id));
            other.map(|_| "Another organization has this address. Change it.".to_owned())
        }
    };
    let name = name.is_empty().then_some("Give the organization a name.");
    Ok(NameErrors { name, address })
}
