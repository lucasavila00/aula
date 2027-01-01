//! The page Settings of a person, and the language of the controls of each player.

use super::strangers::{Answer, Finance};
use super::*;

const SETTINGS: &str = "/-/settings";
const OF_LANGUAGE: &str = "/-/settings/actions/language";

impl Install {
    /// The answer to the choice `body` of the person with the cookie `session`, in a browser in French.
    async fn chooses(&self, session: &str, body: Value) -> Answer {
        let request = Request::post(OF_LANGUAGE)
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, format!("aula-session={session}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-inertia", "true")
            .body(Body::from(body.to_string()));
        self.answered(request.unwrap()).await
    }

    /// The language that the page Settings of the person with the cookie `session` shows.
    async fn language_of(&self, session: &str) -> Value {
        let (component, mut props) = self.page_of(session, SETTINGS).await;
        assert_eq!(component, "PersonSettings");
        props["language"].take()
    }

    /// The language in the start of the player at `path`, for a browser with the cookie `session` and the languages `asked`.
    async fn language_at(&self, path: &str, session: &str, asked: &str) -> String {
        let request = Request::get(path)
            .header(header::HOST, "app.test")
            .header(header::COOKIE, format!("aula-session={session}"))
            .header(header::ACCEPT_LANGUAGE, asked);
        let answer = self.answered(request.body(Body::empty()).unwrap()).await;
        assert_eq!(answer.status, StatusCode::OK, "{path}: {answer:?}");
        let start = match answer.body.split_once("application/json\">") {
            Some((_, after)) => after.split_once("</script>").unwrap().0,
            None => &*answer.body,
        };
        let start: Value = serde_json::from_str(start).unwrap();
        start["language"].as_str().unwrap().to_owned()
    }
}

/// An admin of the organization and an install admin change only their own settings, also when the body names Ana.
#[tokio::test(flavor = "multi_thread")]
async fn only_the_person_changes_their_settings() {
    let install = Install::new().await;
    for person in ["bruno", "dora", "maria"] {
        install.sign_in(person).await;
    }
    install.server.gives("dora", aula_cloud_rules::Role::Admin).await;
    let chosen = install.chooses("ana", json!({ "language": "pt-BR" })).await;
    assert_eq!((chosen.status, chosen.header("location")), (StatusCode::SEE_OTHER, Some(SETTINGS)));
    for other in ["bruno", "dora", "maria"] {
        assert_eq!(install.language_of(other).await, "en", "{other}");
        let of_ana = json!({ "language": "es", "person": "ana", "id": "ana" });
        install.chooses(other, of_ana).await;
        assert_eq!(install.language_of(other).await, "es", "{other}");
        assert_eq!(install.language_of("ana").await, "pt-BR", "{other}");
    }
    // A language that aula does not have.
    let none = install.chooses("ana", json!({ "language": "fr" })).await;
    assert_eq!(none.status, StatusCode::BAD_REQUEST);
    // Code mode is another setting of the same row.
    install.act("code-mode", json!({ "codeMode": true, "back": "/" })).await;
    assert_eq!(install.language_of("ana").await, "pt-BR");
}

/// The player has the language of the person. With no sign-in, it has that of the browser.
#[tokio::test(flavor = "multi_thread")]
async fn each_player_has_the_language_of_who_watches() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    // Maria is not in the organization: she watches the public video as a stranger.
    install.sign_in("maria").await;
    install.sql("DELETE FROM members WHERE person = 'maria'").await;
    for person in ["ana", "maria"] {
        install.chooses(person, json!({ "language": "pt-BR" })).await;
    }
    finance.set("public-unlisted").await;
    let (link_id, site) = (finance.link_id("bonds").await, &finance.site);
    let of_link = format!("/acme/v/{link_id}/{site}/bonds/");
    let embed = format!("/acme/embed/{link_id}");

    let of_site = format!("/acme/s/{site}/bonds/");
    for path in [of_site, of_link.clone()] {
        for file in ["", "article/", "slides/", "start.json"] {
            let path = format!("{path}{file}");
            assert_eq!(install.language_at(&path, "ana", "es").await, "pt-BR", "{path}");
        }
    }
    for path in [&of_link, &format!("{of_link}start.json"), &embed] {
        assert_eq!(install.language_at(path, "maria", "es").await, "pt-BR", "{path}");
        for (asked, language) in [
            ("es-AR,es;q=0.9,en;q=0.8", "es"),
            ("pt-PT", "pt-BR"),
            ("en-GB,pt;q=0.5", "en"),
            ("fr-FR,es;q=0.9", "en"),
            ("*", "en"),
            ("", "en"),
        ] {
            assert_eq!(install.language_at(path, "none", asked).await, language, "{path}: {asked}");
        }
    }

    // The card in a chat.
    let link = json!({ "link": format!("http://app.test/acme/v/{link_id}") });
    for (person, language) in [("ana", "pt-BR"), ("bruno", "en")] {
        let watched = install.tool_of(person, "watch", link.clone()).await;
        assert_eq!(watched["structuredContent"]["start"]["language"], language, "{person}");
    }
}
