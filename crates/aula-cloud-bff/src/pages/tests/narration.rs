//! The page Narration. `builds/tests/speech.rs` has its rows of a real build and of a real narration URL, and its bars.

use super::search::List;
use super::*;

/// The texts of the sentences of a page.
fn texts(props: &Value) -> Vec<&str> {
    let calls = props["calls"]["items"].as_array().unwrap();
    calls.iter().map(|call| call["text"].as_str().unwrap()).collect()
}

/// The cost of the last day of the chart, by person.
fn today(props: &Value) -> &Value {
    let days = props["days"].as_array().unwrap();
    assert_eq!(days.len(), 30);
    &days[29]["people"]
}

impl Install {
    /// The run `run`, or a narration URL, asked for `text` in `acme` now, for the person `person`.
    pub async fn spoke(&self, person: &str, run: Option<i64>, voice: &str, text: &str, cost: i64) {
        let row = "INSERT INTO speech_calls (org, person, at, run, voice, text, result, cost_microdollars)
            SELECT org, $1, now(), $2, $3, $4, 'new', $5 FROM org_addresses WHERE address = 'acme'";
        let row = sqlx::query(row).bind(person).bind(run).bind(voice).bind(text).bind(cost);
        row.execute(&self.server.store.database).await.unwrap();
    }
}

/// Bruno has the level `write`.
#[tokio::test(flavor = "multi_thread")]
async fn a_member_sees_only_their_own_sentences_and_an_admin_sees_all() {
    let install = Install::new().await;
    install.sign_in("bruno").await;
    let (_, empty) = install.page_of("ana", "/acme/narration").await;
    assert_eq!(texts(&empty), [""; 0]);
    assert_eq!((&empty["voices"], today(&empty)), (&json!([]), &json!([])));

    install.spoke("ana", None, "acme/zoey", "A bond pays.", 4100).await;
    install.spoke("bruno", None, "acme/mateo", "A share does not.", 2000).await;
    let (_, all) = install.page_of("ana", "/acme/narration").await;
    assert_eq!(texts(&all), ["A share does not.", "A bond pays."]);
    let both = json!([
        { "person": "ana@example.com", "cost": 0.0041 },
        { "person": "bruno@example.com", "cost": 0.002 },
    ]);
    assert_eq!(today(&all), &both);
    let voices =
        json!([{ "voice": "acme/zoey", "cost": 0.0041 }, { "voice": "acme/mateo", "cost": 0.002 }]);
    assert_eq!(all["voices"], voices);
    let people =
        json!({ "me": "ana", "others": [{ "id": "bruno", "email": "bruno@example.com" }] });
    assert_eq!((&all["people"], &all["person"]), (&people, &json!(null)));

    // The filter changes the list, the chart and the totals, but not the plan, which is of the person who looks.
    let (_, of_bruno) = install.page_of("ana", "/acme/narration?person=bruno").await;
    let own = json!([{ "person": "bruno@example.com", "cost": 0.002 }]);
    let voice = json!([{ "voice": "acme/mateo", "cost": 0.002 }]);
    assert_eq!(texts(&of_bruno), ["A share does not."]);
    assert_eq!((today(&of_bruno), &of_bruno["voices"]), (&own, &voice));
    assert_eq!(of_bruno["plan"][0]["used"], json!(0.0041));

    // Bruno gets the same page of his own use with each address, and with the action.
    for query in ["", "?person=ana", "?person=nobody", "?person=ana&q=bond"] {
        let (_, props) = install.page_of("bruno", &format!("/acme/narration{query}")).await;
        let sentences: &[&str] = if query.contains("bond") { &[] } else { &["A share does not."] };
        assert_eq!(texts(&props), sentences, "{query}");
        assert_eq!((today(&props), &props["voices"]), (&own, &voice), "{query}");
        assert_eq!((&props["people"], &props["person"]), (&json!(null), &json!("bruno")));
        assert_eq!(props["plan"][0]["used"], json!(0.002));
    }
    let body = json!({ "query": { "person": "ana" }, "cursor": null });
    let (status, page) = install.act_of("bruno", "narration/show", body).await;
    assert_eq!((status, texts(&page["props"])), (StatusCode::OK, vec!["A share does not."]));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_search_finds_the_words_of_a_sentence_and_the_id_of_a_voice() {
    let install = Install::new().await;
    for at in 0..12 {
        install.spoke("ana", None, "acme/zoey", &format!("A ação number {at}."), 0).await;
    }
    install.spoke("ana", None, "acme/mateo", "A bond pays 100% of it.", 0).await;
    let list = List {
        install: &install,
        page: "/acme/narration",
        action: "narration/show",
        prop: "calls",
        field: "text",
    };
    assert_eq!(list.finds("MATEO").await, ["A bond pays 100% of it."]);
    assert_eq!(list.finds("100%25").await, ["A bond pays 100% of it."]);
    assert_eq!(list.finds("mateo%20acao").await, [""; 0]);
    assert_eq!(list.finds("mateo%20number").await, [""; 0]);
    assert_eq!(list.finds("zoey%20acao%2011").await, ["A ação number 11."]);
    let all: Vec<_> = (0..12).rev().map(|at| format!("A ação number {at}.")).collect();
    list.finds_in_pages("zoey", &all, 10).await;
}
