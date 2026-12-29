//! The page of the people, only for an admin: each member of the organization, with their level.

use aula_cloud_contract::{ListQuery, OrgPath, PeopleProps};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::view::{View, page_head};
use crate::levels::Allowed;
use crate::paging::at_url;
use crate::search::words_of;

pub async fn people(
    _: WebApp,
    (view, allowed): (View, Allowed),
    request: Request,
    _: OrgPath,
    ListQuery { q, cursor }: ListQuery,
) -> Result<PeopleProps, Reply> {
    let people = view.server.people(&allowed, &words_of(q.as_deref()), cursor.as_deref()).await?;
    let people = at_url(&request, people, |page| page.previous_cursor.as_ref())?;
    Ok(PeopleProps {
        bar: view.bar_of_home(),
        head: page_head(&["People"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        people,
    })
}
