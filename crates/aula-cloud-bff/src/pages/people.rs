//! The page of the people, only for an admin: each member of the organization and each person who is invited, with their role.
//! And its actions.

use aula_cloud_contract::{
    CancelInvitation, Invite, InviteErrors, KNOWN_EMAILS, KnownEmails, ListQuery, OrgPath, PEOPLE,
    PeopleProps, PersonRow, RemoveMember, SetRole,
};
use aula_cloud_rules::{Right, Role};
use aula_inertia::{Reply, Request, failure, page_again, redirect};
use axum::http::StatusCode;
use axum::response::{IntoResponse as _, Response};
use axum::{Json, extract};

use super::WebApp;
use super::actions::page_of;
use super::view::{View, home, missing, page_head};
use crate::answer::Failure;
use crate::paging::at_url;
use crate::roles::Allowed;
use crate::search::words_of;
use crate::session::parameter;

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
        known_emails: KNOWN_EMAILS.href(&view.org()),
        people,
    })
}

/// The link of the page of the people with the search `q` that has the person that `is` finds. No such person: the first page.
async fn page_with(
    view: &View,
    allowed: &Allowed,
    q: Option<String>,
    is: impl Fn(&PersonRow) -> bool,
) -> Result<String, Failure> {
    let cursor = view.server.page_with(allowed, &words_of(q.as_deref()), is).await?;
    Ok(PEOPLE.href(&view.org(), &ListQuery { q, cursor }))
}

/// Gives a person a role. An organization admin who takes their own role away goes to the home page: they no longer see the people.
pub async fn set_role(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    SetRole { person, role, q }: SetRole,
) -> Result<Reply, Reply> {
    app.server.set_role(&allowed, &person, role).await?;
    // The person can change their own role: this reads it again.
    let member = app.server.member(&view.member.org, &view.member.person).await?;
    let member = member.ok_or_else(|| missing("not found"))?;
    if !member.role.has(Right::ChangeRoles) {
        return Ok(redirect(home(&member.org.address)));
    }
    Ok(redirect(page_with(&view, &allowed, q, |row| row.id.as_ref() == Some(&person)).await?))
}

/// The emails that the dialog of an invitation suggests for the text `?q=<text>`.
pub async fn known_emails(
    app: WebApp,
    (_, allowed): (View, Allowed),
    request: extract::Request,
    _: OrgPath,
) -> Result<Response, Failure> {
    let words = words_of(parameter(request.uri().query(), "q").as_deref());
    let emails = app.server.known_emails(&allowed, &words).await?;
    Ok(Json(KnownEmails { emails }).into_response())
}

/// Whether `text` has the form of an email: a text, an `@` and a text, with no space.
fn is_email(text: &str) -> bool {
    text.split_once('@').is_some_and(|(name, domain)| !name.is_empty() && !domain.is_empty())
        && !text.contains(char::is_whitespace)
}

/// Invites a person. The page of the people says why it cannot.
pub async fn invite(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    Invite { email, role, q }: Invite,
) -> Result<Reply, Reply> {
    if role == Role::Owner {
        return Err(failure(StatusCode::BAD_REQUEST, "an organization has one owner"));
    }
    // As the email of a sign-in.
    let email = email.trim().to_lowercase();
    let refused = if !is_email(&email) {
        Some("Write an email.".to_owned())
    } else if !app.server.invite(&allowed, &email, role).await? {
        Some(format!("{email} is a member. Change the role in the list."))
    } else {
        None
    };
    // The error of a role is in the row of the person: the page has it.
    let page = page_with(&view, &allowed, q, |row| row.email == email).await?;
    Ok(match refused {
        None => redirect(page),
        Some(email) => page_again(page, &InviteErrors { email }),
    })
}

/// Takes an invitation back.
pub async fn cancel_invitation(
    app: WebApp,
    (_, allowed): (View, Allowed),
    _: Request,
    CancelInvitation { email, back }: CancelInvitation,
) -> Result<Reply, Reply> {
    let back = page_of(&app, &back)?;
    if !app.server.cancel_invitation(&allowed, &email).await? {
        return Err(missing("there is no such invitation"));
    }
    Ok(redirect(back))
}

/// Removes a member.
pub async fn remove(
    app: WebApp,
    (_, allowed): (View, Allowed),
    _: Request,
    RemoveMember { person, back }: RemoveMember,
) -> Result<Reply, Reply> {
    let back = page_of(&app, &back)?;
    app.server.remove_member(&allowed, &person).await?;
    Ok(redirect(back))
}
