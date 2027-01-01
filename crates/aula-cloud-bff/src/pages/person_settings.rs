//! The page Settings of a person, from the profile menu. `crate::person_settings` has the rows.

use aula_cloud_contract::{PERSON_SETTINGS, PersonSettingsProps, SetCodeMode, SetLanguage};
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::view::{bar_of_no_member, page_head};
use crate::answer::Failure;
use crate::sign_in::Person;

pub async fn page(
    app: WebApp,
    person: Person,
    _: Request,
    (): (),
    (): (),
) -> Result<PersonSettingsProps, Reply> {
    Ok(PersonSettingsProps {
        bar: bar_of_no_member(&app.server, Some(&person)),
        head: page_head(&["Settings"]),
        language: person.language,
        code_mode: person.code_mode,
    })
}

pub async fn set_language(
    app: WebApp,
    person: Person,
    _: Request,
    SetLanguage { language }: SetLanguage,
) -> Result<Reply, Reply> {
    app.server.set_language(&person, language).await.map_err(Failure::from)?;
    Ok(redirect(PERSON_SETTINGS.href(&(), &())))
}

pub async fn set_code_mode(
    app: WebApp,
    person: Person,
    _: Request,
    SetCodeMode { code_mode }: SetCodeMode,
) -> Result<Reply, Reply> {
    app.server.set_code_mode(&person, code_mode).await.map_err(Failure::from)?;
    Ok(redirect(PERSON_SETTINGS.href(&(), &())))
}
