//! The narration URLs: the tools, the page and the activity, for an admin and for another person.

use super::*;

const ONLY_ADMIN: &str = "Only an admin can make a narration URL, because its use can cost money. You are not one, and there is no other way to get one. Stop here and tell the person: ask an admin for a narration URL, or ask an admin to export the video.";
const START: &str = "http://app.test/acme/speech/";

fn text_of(answer: &Value) -> &str {
    answer["content"][0]["text"].as_str().unwrap()
}

impl Install {
    /// An install whose agents can call many tools.
    pub async fn of_agents() -> Self {
        let calls = NonZeroU32::MAX;
        let install =
            Self::with(|settings| settings.limits.mcp_tool_calls_per_person_per_hour = calls).await;
        install.agent().await;
        install
    }

    /// The agent of `person` gets a refusal of the tool `name`.
    async fn refuses(&self, person: &str, name: &str, input: Value, why: &str) {
        let refused = self.tool_of(person, name, input).await;
        assert_eq!((&refused["isError"], text_of(&refused)), (&json!(true), why), "{name}");
    }

    /// Makes a URL with the agent of Ana, and gives its secret.
    pub async fn makes(&self, name: &str, days: i64) -> String {
        let made = self.tool("make_narration_url", json!({ "name": name, "days": days })).await;
        assert_ne!(made["isError"], true, "{made}");
        let url = text_of(&made).lines().nth(1).unwrap();
        url.strip_prefix(START).unwrap().to_owned()
    }

    /// The list of the tool, which is the list of the page too.
    async fn urls(&self) -> Value {
        let listed = self.tool("narration_urls", json!({})).await;
        let (component, props) = self.page("/acme/narration-urls").await;
        assert_eq!(component, "NarrationUrls");
        assert_eq!(listed["structuredContent"]["urls"], props["urls"]);
        props["urls"].clone()
    }

    /// The texts of the page of the activity of `person`.
    async fn done(&self, person: &str) -> Vec<String> {
        let props = self.activity_of(person, "all").await;
        let items = props["activity"]["items"].as_array().unwrap();
        items.iter().map(|item| item["text"].as_str().unwrap().to_owned()).collect()
    }
}

/// Ana is the forced admin, and Bruno has the level `write`.
#[tokio::test(flavor = "multi_thread")]
async fn only_an_admin_makes_lists_and_expires_a_narration_url() {
    let install = Install::of_agents().await;
    install.sign_in("bruno").await;
    install.create("finance").await;
    let empty = json!({ "items": [], "previousCursor": null, "nextCursor": null });
    assert_eq!(install.urls().await, empty);

    let secret = install.makes("For Ben", 7).await;
    assert_eq!(secret.len(), 43, "{secret}");
    let urls = install.urls().await;
    let url = &urls["items"][0];
    let time = |value: &Value| value.as_str().unwrap().parse::<DateTime<Utc>>().unwrap();
    let days = time(&url["expiresAt"]) - time(&url["made"]["time"]);
    assert_eq!(days.num_seconds(), 7 * 24 * 60 * 60);
    let mut expected = json!({
        "id": 1, "name": "For Ben", "made": { "person": ANA, "time": url["made"]["time"] },
        "expiresAt": url["expiresAt"], "expired": null, "works": true, "sentences": 0,
        "characters": 0, "usedAt": null,
    });
    assert_eq!(urls["items"], json!([expected]));

    // Another person learns only that they must stop, also with an input that is not valid.
    for (tool, input) in [
        ("make_narration_url", json!({ "name": "Mine", "days": 7 })),
        ("make_narration_url", json!({})),
        ("narration_urls", json!({})),
        ("expire_narration_url", json!({ "id": 1 })),
    ] {
        install.refuses("bruno", tool, input, ONLY_ADMIN).await;
    }
    let (component, props) = install.page_of("bruno", "/acme/narration-urls").await;
    let said = (&*component, &props["status"], &props["message"]);
    let why = json!("Only an admin can see the narration URLs.");
    assert_eq!(said, ("Error", &json!(403), &why));
    let shown = install
        .act_of("bruno", "narration-urls/show", json!({ "query": {}, "cursor": null }))
        .await;
    assert_eq!((shown.0, &shown.1["props"]["message"]), (StatusCode::FORBIDDEN, &why));
    assert_eq!(install.urls().await, urls);

    for (input, why) in [
        (
            json!({ "name": "For Ben", "days": 2 }),
            "a narration URL works for 1, 7 or 30 days, not for 2",
        ),
        (json!({ "name": " \n", "days": 1 }), "a narration URL needs a name"),
    ] {
        install.refuses("ana", "make_narration_url", input, why).await;
    }

    let expired = install.tool("expire_narration_url", json!({ "id": 1 })).await;
    let says = "The narration URL For Ben (id 1) is expired. It never works again.";
    assert_eq!(text_of(&expired), says);
    let urls = install.urls().await;
    expected["works"] = json!(false);
    expected["expired"] = json!({ "person": ANA, "time": urls["items"][0]["expired"]["time"] });
    assert_eq!(urls["items"], json!([expected]));
    let again = "the narration URL 1 is expired already";
    install.refuses("ana", "expire_narration_url", json!({ "id": 1 }), again).await;
    let none = "there is no narration URL 9: give an id that narration_urls gives";
    install.refuses("ana", "expire_narration_url", json!({ "id": 9 }), none).await;

    // The last day of a URL ends: nobody expired it, and nobody can expire it.
    install.makes("For Carla", 1).await;
    install.sql("UPDATE narration_urls SET expires_at = now() WHERE name = 'For Carla'").await;
    let urls = install.urls().await;
    let carla = &urls["items"][0];
    assert_eq!((&carla["works"], &carla["expired"]), (&json!(false), &json!(null)));
    let id = &carla["id"];
    let again = format!("the narration URL {id} is expired already");
    install.refuses("ana", "expire_narration_url", json!({ "id": id }), &again).await;

    // Only an admin sees these actions, from the next request after a change of the level.
    let project = "created the project finance";
    let of_admin = [
        "made the narration URL For Carla",
        "expired the narration URL For Ben",
        "made the narration URL For Ben",
        project,
    ];
    assert_eq!(install.done("ana").await, of_admin);
    assert_eq!(install.done("bruno").await, [project]);
    let level = json!({ "person": "bruno", "level": "admin", "query": {} });
    assert_eq!(install.act("people/level", level).await.0, StatusCode::OK);
    assert_eq!(install.done("bruno").await, of_admin);

    // The secret is only in the answer of the tool that made it. The database has its hash.
    let stored: Vec<String> = sqlx::query_scalar(
        "SELECT urls::TEXT FROM narration_urls urls UNION ALL SELECT activity::TEXT FROM activity",
    )
    .fetch_all(&install.server.store.database)
    .await
    .unwrap();
    let stored = stored.join("\n");
    assert!(stored.contains(&format!("{:x}", Sha256::digest(&secret))), "{stored}");
    let activity = install.activity_of("ana", "all").await;
    for text in [stored, install.urls().await.to_string(), activity.to_string()] {
        assert!(!text.contains(&secret), "{text}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_narration_urls_are_in_pages() {
    let install = Install::of_agents().await;
    for n in 1..=12 {
        install.makes(&format!("URL {n}"), 30).await;
    }
    let names = |urls: &Value| -> Vec<String> {
        let items = urls["items"].as_array().unwrap();
        items.iter().map(|url| url["name"].as_str().unwrap().to_owned()).collect()
    };
    let first = install.urls().await;
    let newest: Vec<_> = (3..=12).rev().map(|n| format!("URL {n}")).collect();
    assert_eq!(names(&first), newest);
    let next = json!({ "cursor": first["nextCursor"] });
    let show = async |cursor: &Value| {
        install.act("narration-urls/show", json!({ "query": {}, "cursor": cursor })).await
    };
    let (_, page) = show(&first["nextCursor"]).await;
    assert_eq!(page["url"], "/acme/narration-urls");
    let second = &page["props"]["urls"];
    assert_eq!(names(second), ["URL 2", "URL 1"]);
    let listed = install.tool("narration_urls", next).await;
    assert_eq!(&listed["structuredContent"]["urls"], second);
    let (_, page) = show(&second["previousCursor"]).await;
    assert_eq!(page["props"]["urls"], first);
    let wrong = show(&json!("3")).await;
    assert_eq!(wrong.0, StatusCode::BAD_REQUEST);
}
