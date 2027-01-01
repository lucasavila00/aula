//! The settings of a person: the table `person_settings`. Only the person reads and changes them: each change takes the
//! [`Person`] of the request.

use aula_contract::NarrationLanguage;
use aula_voices::language_of_locale;
use axum::http::{HeaderMap, header};
use sqlx::Result;

use crate::server::Server;
use crate::sign_in::{Person, Renewed};

/// The language of the browser of a request: the first one of its `Accept-Language`. English when aula does not have it.
pub fn language_of_browser(headers: &HeaderMap) -> NarrationLanguage {
    let all = headers.get(header::ACCEPT_LANGUAGE).and_then(|all| all.to_str().ok());
    let first = all.and_then(|all| all.split([',', ';']).next()).unwrap_or_default();
    language_of_locale(first.trim()).unwrap_or(NarrationLanguage::En)
}

/// The language of the controls of the player for who asks: that of the person, or that of the browser when nobody signed in.
pub fn language_of(asks: &Renewed, headers: &HeaderMap) -> NarrationLanguage {
    match asks {
        Renewed::Signed(person) => person.language,
        Renewed::Ended | Renewed::Unavailable => language_of_browser(headers),
    }
}

impl Server {
    /// Turns the code mode of the person on or off.
    pub async fn set_code_mode(&self, person: &Person, on: bool) -> Result<()> {
        let person = person.id.key();
        sqlx::query!("UPDATE person_settings SET code_mode = $1 WHERE person = $2", on, person)
            .execute(&self.store.database)
            .await?;
        Ok(())
    }

    /// Changes the language of the person.
    pub async fn set_language(&self, person: &Person, language: NarrationLanguage) -> Result<()> {
        let (language, person) = (language.tag(), person.id.key());
        sqlx::query!(
            "UPDATE person_settings SET language = $1 WHERE person = $2",
            language,
            person
        )
        .execute(&self.store.database)
        .await?;
        Ok(())
    }
}
