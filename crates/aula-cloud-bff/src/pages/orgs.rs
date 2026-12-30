//! The page `/`: the organizations of the person. And the actions that make and rename an organization.

use aula_cloud_contract::{CreateOrg, NameErrors, OrgLink, OrgsProps, RenameOrg};
use aula_cloud_store::orgs::{Org, OrgAddress};
use aula_inertia::{Reply, Request, failure, page_again, redirect};
use axum::http::StatusCode;

use super::actions::page_of;
use super::view::{View, bar_of_no_org, home, page_head, root};
use super::{WebApp, welcome};
use crate::answer::Failure;
use crate::levels::Allowed;
use crate::records::clean_name;
use crate::server::Server;
use crate::sign_in::Person;

/// When people cannot make an organization, a person who has only one goes to it.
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
    let can_create = server.store.settings.now().can_create_orgs;
    if let ([only], false) = (&members[..], can_create) {
        return Err(redirect(home(&only.org.address)));
    }
    let link = |org: Org| OrgLink { href: home(&org.address), name: org.name };
    Ok(OrgsProps {
        bar: bar_of_no_org(server, Some(&person)),
        head: page_head(&["Your organizations"]),
        app: server.config.app_url.url.clone(),
        can_create,
        orgs: members.into_iter().map(|member| link(member.org)).collect(),
    })
}

/// Makes an organization. The person is its admin.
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
    let (name, address) = (clean_name(&body.name), OrgAddress::parse(&body.address));
    if let (false, Ok(address)) = (name.is_empty(), &address)
        && server.create_org(address, &name, &person.id).await?
    {
        return Ok(redirect(home(address)));
    }
    Ok(page_again(root(), &errors(server, &name, &address, None).await?))
}

/// Gives an organization its name and its main address. The page `back` shows why it cannot.
pub async fn rename(
    app: WebApp,
    (_, allowed): (View, Allowed),
    _: Request,
    body: RenameOrg,
) -> Result<Reply, Reply> {
    let (server, back) = (&app.server, page_of(&app, &body.back)?);
    let (name, address) = (clean_name(&body.name), OrgAddress::parse(&body.address));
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
