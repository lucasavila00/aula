//! The tool that makes a narration URL, and the actions on the URLs that the activity has from an older release.
//! `builds/tests/speech.rs` speaks with a URL.

use super::*;

/// Bruno is a writer.
#[tokio::test(flavor = "multi_thread")]
async fn each_member_makes_a_narration_url_and_nothing_keeps_it() {
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.sign_in("bruno").await;
    let made = install.tool_of("bruno", "make_narration_url", json!({ "org": "acme" })).await;
    let text = made["content"][0]["text"].as_str().unwrap();
    let (url, works) = text.split_once('\n').unwrap();
    let token = url.strip_prefix("http://app.test/acme/speech/").unwrap();
    let until = works.strip_prefix("This narration URL works until ").unwrap();
    chrono::NaiveDateTime::parse_from_str(until, "%Y-%m-%d %H:%M UTC.").unwrap();
    assert_eq!(install.activity_of("bruno", "all").await["activity"]["items"], json!([]));

    let refused = install.tool_of("bruno", "make_narration_url", json!({ "org": "beta" })).await;
    let why = "the person is in no organization beta. The organizations of the person: acme";
    assert_eq!((&refused["isError"], &refused["content"][0]["text"]), (&json!(true), &json!(why)));
    // A changed token has another signature.
    let (claims, signature) = token.split_once('.').unwrap();
    for wrong in [claims.to_owned(), format!("{claims}A.{signature}"), format!("{claims}.")] {
        let answer = install.get(&format!("/acme/speech/{wrong}/voices")).await;
        assert_eq!(answer.0, StatusCode::NOT_FOUND, "{answer:?}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn only_an_admin_sees_the_old_actions_on_narration_urls() {
    let install = Install::new().await;
    install.sign_in("bruno").await;
    install
        .sql(
            r#"INSERT INTO activity (org, at, person, platform, action)
               SELECT id, now(), 'ana', 'mcp', '{"kind":"narrationUrlMade","narrationUrl":3,"name":"For Ben"}' FROM orgs"#,
        )
        .await;
    let texts = async |person: &str| -> Vec<String> {
        let page = install.activity_of(person, "all").await;
        let items = page["activity"]["items"].as_array().unwrap();
        items.iter().map(action_of).collect()
    };
    assert_eq!(texts("ana").await, ["narrationUrlMade: For Ben"]);
    assert_eq!(texts("bruno").await, [""; 0]);
}
