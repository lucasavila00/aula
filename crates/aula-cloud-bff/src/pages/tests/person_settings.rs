//! The page Settings of a person, and the language of each page and of the controls of each player.

use super::strangers::{Answer, Finance};
use super::*;

const SETTINGS: &str = "/-/settings";
const OF_LANGUAGE: &str = "/-/settings/actions/language";
const OF_CODE_MODE: &str = "/-/settings/actions/code-mode";

impl Install {
    /// The answer to the action `action` with the choice `body` of the person with the cookie `session`, in a browser in French.
    async fn chooses(&self, session: &str, action: &str, body: Value) -> Answer {
        let request = Request::post(action)
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, format!("aula-session={session}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-inertia", "true")
            .body(Body::from(body.to_string()));
        self.answered(request.unwrap()).await
    }

    /// Turns the code mode of the person with the cookie `session` on or off.
    pub async fn turns_code_mode(&self, session: &str, on: bool) {
        let done = self.chooses(session, OF_CODE_MODE, json!({ "codeMode": on })).await;
        assert_eq!((done.status, done.header("location")), (StatusCode::SEE_OTHER, Some(SETTINGS)));
    }

    /// The language and the code mode that the page Settings of the person with the cookie `session` shows.
    async fn settings_of(&self, session: &str) -> (Value, Value) {
        let (component, mut props) = self.page_of(session, SETTINGS).await;
        assert_eq!(component, "PersonSettings");
        (props["language"].take(), props["codeMode"].take())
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
    let chosen = install.chooses("ana", OF_LANGUAGE, json!({ "language": "pt-BR" })).await;
    assert_eq!((chosen.status, chosen.header("location")), (StatusCode::SEE_OTHER, Some(SETTINGS)));
    install.turns_code_mode("ana", true).await;
    let of_ana = (json!("pt-BR"), json!(true));
    for other in ["bruno", "dora", "maria"] {
        assert_eq!(install.settings_of(other).await, (json!("en"), json!(false)), "{other}");
        let named =
            |field: &str, value: Value| json!({ field: value, "person": "ana", "id": "ana" });
        install.chooses(other, OF_LANGUAGE, named("language", json!("es"))).await;
        for on in [true, false] {
            install.chooses(other, OF_CODE_MODE, named("codeMode", json!(on))).await;
            assert_eq!(install.settings_of(other).await, (json!("es"), json!(on)), "{other}");
            assert_eq!(install.settings_of("ana").await, of_ana, "{other}");
        }
    }
    // A language that aula does not have.
    let none = install.chooses("ana", OF_LANGUAGE, json!({ "language": "fr" })).await;
    assert_eq!(none.status, StatusCode::BAD_REQUEST);
}

/// Each page has the language of the person, and the Install Admin Panel is in English. With no sign-in, a page has the language of the
/// browser.
#[tokio::test(flavor = "multi_thread")]
async fn each_page_has_the_language_of_who_reads_it() {
    let finance = Finance::new().await;
    let install = &finance.install;
    finance.set("public-listed").await;
    let video = format!("/acme/v/{}", finance.link_id("bonds").await);
    let language_of = async |path: &str, session: &str| {
        let request = Request::get(path)
            .header(header::HOST, "app.test")
            .header(header::COOKIE, format!("aula-session={session}"))
            .header(header::ACCEPT_LANGUAGE, "es-AR,es;q=0.9");
        let answer = install.answered(request.body(Body::empty()).unwrap()).await;
        let Some((_, after)) = answer.body.split_once("<html lang=\"") else {
            panic!("{path} {session}: {answer:?}")
        };
        let (tag, page) = after.split_once("\">").unwrap();
        let of_page = format!(r#""language":"{tag}""#);
        assert!(page.contains(&of_page), "{path}: {page}");
        tag.to_owned()
    };
    // Maria is an install admin.
    install.sign_in("maria").await;
    for person in ["ana", "maria"] {
        install.chooses(person, OF_LANGUAGE, json!({ "language": "pt-BR" })).await;
    }
    for path in ["/acme", "/acme/projects/finance", SETTINGS, &video] {
        assert_eq!(language_of(path, "ana").await, "pt-BR", "{path}");
    }
    for tab in ["", "/organizations", "/people", "/activity"] {
        let path = format!("/-/install-admin-panel{tab}");
        assert_eq!(language_of(&path, "maria").await, "en", "{path}");
    }
    for path in ["/", "/acme", "/acme/projects/finance", &video] {
        assert_eq!(language_of(path, "none").await, "es", "{path}");
    }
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
        install.chooses(person, OF_LANGUAGE, json!({ "language": "pt-BR" })).await;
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
