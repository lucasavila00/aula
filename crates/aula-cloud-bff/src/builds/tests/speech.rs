//! The speech server in front of the real one: the new sentences of the builds and of the narration URLs.

use aula_cloud_rules::Right;
use aula_contract::{ServerVoice, ServerVoices, WordSounds};
use aula_voices::own_voices;

use aula_cloud_store::tasks::TaskId;
use chrono::Utc;

use super::*;
use crate::grants::{SPEECH, download_url, narration_url};
use crate::orgs::tests::address as org_address;

/// The answers of a narration URL that does not work.
const ENDED: &str = "This narration URL has ended. Make a new one with make_narration_url.";
const UNKNOWN: &str =
    "aula-cloud does not know this narration URL. Make a new one with make_narration_url.";

/// A sentence of the project, and the two others.
const SENTENCE: &str = "A square.";
const OTHERS: [&str; 2] = ["The first video.", "Vello draws a square."];

/// Waits until `is` is true, for 10 seconds at most.
async fn until(is: impl Fn() -> bool) {
    let wait = async {
        while !is() {
            sleep(Duration::from_millis(1)).await;
        }
    };
    timeout(Duration::from_secs(10), wait).await.unwrap();
}

/// An answer to a narration URL.
struct Said {
    status: StatusCode,
    headers: HeaderMap,
    body: Vec<u8>,
}

impl Said {
    fn text(&self) -> &str {
        str::from_utf8(&self.body).unwrap()
    }

    /// The cost in its header.
    fn cost(&self) -> Option<&str> {
        self.headers.get(SPEECH_COST).map(|cost| cost.to_str().unwrap())
    }
}

impl Install {
    /// The new sentences of each build and their characters, in the order of the builds.
    pub async fn new_speech(&self) -> Vec<(i64, i64)> {
        let rows = "SELECT COUNT(text), COALESCE(SUM(LENGTH(text)), 0)::BIGINT
            FROM builds LEFT JOIN runs USING (task) LEFT JOIN speech_calls ON run = runs.id AND result = 'new'
            GROUP BY task ORDER BY task";
        sqlx::query_as(rows).fetch_all(&self.server.store.database).await.unwrap()
    }

    /// The rows of the narration URLs in `speech_calls` since the last call, as `<person> <result> <cost> <text>`.
    async fn of_urls(&self) -> Vec<String> {
        let rows = "WITH gone AS (DELETE FROM speech_calls WHERE run IS NULL RETURNING *)
            SELECT person || ' ' || result || ' ' || cost_microdollars || ' ' || text FROM gone ORDER BY id";
        sqlx::query_scalar(rows).fetch_all(&self.server.store.database).await.unwrap()
    }

    /// The number of the rows that `of_urls` gives.
    async fn of_urls_now(&self) -> i64 {
        let rows = "SELECT COUNT(*) FROM speech_calls WHERE run IS NULL";
        sqlx::query_scalar(rows).fetch_one(&self.server.store.database).await.unwrap()
    }

    /// Ana used `dollars` for speech, `minutes` ago.
    async fn used(&self, dollars: i64, minutes: i32) {
        let row = "INSERT INTO speech_calls (org, person, at, voice, text, result, cost_microdollars)
            SELECT id, 'ana', now() - make_interval(mins => $2), 'acme/zoey', 'Before.', 'new', $1 * 1000000 FROM orgs";
        let row = sqlx::query(row).bind(dollars).bind(minutes);
        row.execute(&self.server.store.database).await.unwrap();
    }

    /// A narration URL that the agent of Ana makes.
    async fn narration_url(&self) -> String {
        self.narration_url_of("ana", "acme").await
    }

    /// A narration URL of the organization `org` that the agent of the person `name` makes.
    async fn narration_url_of(&self, name: &str, org: &str) -> String {
        let call = json!({ "name": "make_narration_url", "arguments": { "org": org } });
        let (_, made) = self.mcp_of(name, "tools/call", call).await;
        let made = made["content"][0]["text"].as_str().unwrap();
        let url = made.lines().next().unwrap();
        assert!(url.contains(&format!("/{org}/speech/")), "{made}");
        url.to_owned()
    }

    /// A narration URL of Ana that ended now.
    async fn ended_url(&self) -> String {
        let ana = self.server.allowed(CHAT, Right::UseNarrationUrl).await;
        narration_url(&self.server, &ana, Utc::now()).unwrap()
    }

    /// The two requests of the narration URL `url`, which does not work, get this answer.
    async fn refuses(&self, url: &str, status: StatusCode, why: &str) {
        let voices = self.says(self.http.get(format!("{url}/voices"))).await;
        for said in [voices, self.asks(url, VOICE, SENTENCE).await] {
            assert_eq!((said.status, said.text().trim_end()), (status, why));
        }
    }

    async fn says(&self, request: reqwest::RequestBuilder) -> Said {
        let answer = request.send().await.unwrap();
        let (status, headers) = (answer.status(), answer.headers().clone());
        Said { status, headers, body: answer.bytes().await.unwrap().into() }
    }

    /// Asks the narration URL `url` for a sentence.
    async fn asks(&self, url: &str, voice: &str, text: &str) -> Said {
        self.asks_with(url, voice, text, &[]).await
    }

    /// Asks the narration URL `url` for a sentence whose words `ipa` have exact sounds.
    async fn asks_with(&self, url: &str, voice: &str, text: &str, ipa: &[(u32, &str)]) -> Said {
        let ipa = ipa.iter().map(|&(word, sounds)| WordSounds { word, sounds: sounds.to_owned() });
        let request =
            SpeechRequest { voice: voice.to_owned(), text: text.to_owned(), ipa: ipa.collect() };
        self.says(self.http.post(format!("{url}/speech")).json(&request)).await
    }

    /// The sentences that the real speech server got since the last call.
    fn paid(&self) -> Vec<String> {
        let mut requests = self.fakes.shared.requests.lock().unwrap();
        let mut paid: Vec<_> =
            requests.drain(..).filter(|one| one.starts_with("POST /speech ")).collect();
        paid.sort();
        paid
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sentence_is_paid_one_time_for_each_build_and_each_narration_url() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    let voices = install.says(install.http.get(format!("{url}/voices"))).await;
    assert_eq!(voices.status, StatusCode::OK);
    // aula-cloud gives the name of the server in its config, and not the text of the server.
    let mut acme = support::voices().voices;
    acme[0].voice.provider = Some("acme".to_owned());
    assert_eq!(voices.body, listed(acme));

    let two = [install.asks(&url, VOICE, SENTENCE), install.asks(&url, VOICE, SENTENCE)];
    let two = futures_util::future::join_all(two).await;
    for said in &two {
        assert_eq!(said.status, StatusCode::OK);
        assert_eq!(said.headers["content-type"], "audio/wav");
    }
    assert!(two[0].body.starts_with(b"RIFF") && two[0].body == two[1].body);
    // One of the two asks the real server, and the other one gets the sound that is kept.
    let mut costs = [two[0].cost(), two[1].cost()];
    costs.sort_unstable();
    assert_eq!(costs, [Some("0"), Some(support::COST)]);
    assert_eq!(install.asks(&url, VOICE, SENTENCE).await.cost(), Some("0"));
    assert_eq!(install.paid(), [support::asked(SENTENCE)]);
    // The page Narration has the new one and the two from the cache.
    let calls = install.props("/acme/narration").await["calls"]["items"].take();
    let rows = calls.as_array().unwrap().iter().map(|call| {
        assert_eq!((&call["voice"], &call["text"]), (&json!(VOICE), &json!(SENTENCE)));
        assert_eq!(
            (&call["person"], &call["from"]),
            (&json!("ana@acme.com"), &json!({ "kind": "computer" }))
        );
        (call["result"].as_str().unwrap(), call["cost"].as_f64().unwrap())
    });
    // The one that waited for the new sound can have its row first.
    let mut rows: Vec<_> = rows.collect();
    rows.sort_by_key(|(result, _)| *result);
    assert_eq!(rows, [("cached", 0.0), ("cached", 0.0), ("new", 0.0041)]);
    // The same sentence for a writer in another organization.
    let server = &install.server;
    server.add_person("ben", "ben@acme.com").await;
    server.add_agent("ben", "ben").await;
    let admin = server.person_of(CHAT).await.id;
    assert!(server.create_org(&org_address("beta"), "Beta", &admin).await.unwrap());
    install.sql("UPDATE members SET org = (SELECT org FROM org_addresses WHERE address = 'beta') WHERE person = 'ben'").await;
    let of_ben = install.narration_url_of("ben", "beta").await;
    assert_eq!(install.asks(&of_ben, VOICE, SENTENCE).await.cost(), Some("0"));
    let of_beta = "SELECT person FROM speech_calls JOIN orgs ON orgs.id = org WHERE name = 'Beta'";
    let of_beta: Vec<String> =
        sqlx::query_scalar(of_beta).fetch_all(&server.store.database).await.unwrap();
    assert_eq!(of_beta, ["ben"]);
    // It does not work in another organization, or after the person leaves this one.
    let moved = of_ben.replace("/beta/", "/acme/");
    install.refuses(&moved, StatusCode::NOT_FOUND, UNKNOWN).await;
    install.sql("DELETE FROM members WHERE person = 'ben'").await;
    install.refuses(&of_ben, StatusCode::GONE, ENDED).await;
    let rows = ["ana cached 0", "ana cached 0", "ana new 4100", "ben cached 0"];
    let mut of_urls = install.of_urls().await;
    of_urls.sort();
    assert_eq!(of_urls, rows.map(|row| format!("{row} {SENTENCE}")));
    let named = format!(r#"{{"ipa":[],"text":"{SENTENCE}","version":"1","voice":"{VOICE}"}}"#);
    let builds = &install.git_build.config.builds_folder;
    let kept = builds.join("sounds").join(format!("{:x}.wav", Sha256::digest(named)));
    assert_eq!(fs::read(kept).unwrap(), two[0].body);

    // A build does not pay for the sentence of the URL.
    let commit = install.push().await;
    let (state, error) = install.ended(install.build(&commit, 1).await).await;
    assert_eq!(state, "Passed", "{error}");
    assert_eq!(install.paid(), OTHERS.map(support::asked));
    let mut page = install.props(&format!("/acme/projects/finance/commits/draft/{commit}")).await;
    let build = page["commit"]["build"].take();
    assert_eq!(build["newSpeech"], json!({ "sentences": 2, "cost": "$0.0082" }));
    let of_build = "SELECT person || ' ' || result || ' ' || cost_microdollars || ' ' || text
        FROM speech_calls JOIN runs ON runs.id = run ORDER BY 1";
    let of_build: Vec<String> =
        sqlx::query_scalar(of_build).fetch_all(&install.server.store.database).await.unwrap();
    let rows = [("cached 0", SENTENCE), ("new 4100", OTHERS[0]), ("new 4100", OTHERS[1])];
    assert_eq!(of_build, rows.map(|(row, text)| format!("ana {row} {text}")));
    // A build has the name of its project, and the number of its run with code mode on.
    let calls = install.props("/acme/narration").await["calls"]["items"].take();
    let of_project =
        json!({ "kind": "project", "name": "finance", "href": "/acme/projects/finance" });
    assert_eq!((calls.as_array().unwrap().len(), &calls[0]["from"]), (3, &of_project));
    install.sql("UPDATE person_settings SET code_mode = TRUE").await;
    let calls = install.props("/acme/narration").await["calls"]["items"].take();
    let run: i64 = sqlx::query_scalar("SELECT run FROM speech_calls LIMIT 1")
        .fetch_one(&install.server.store.database)
        .await
        .unwrap();
    let of_run =
        json!({ "kind": "run", "run": run, "href": format!("/acme/projects/finance/runs/{run}") });
    assert_eq!(calls[0]["from"], of_run);
    install.sql("UPDATE person_settings SET code_mode = FALSE").await;

    // Another project with the same sentences pays for none, also with no speech in the asset cache of aula.
    fs::remove_dir_all(builds.join("cache/aula-speech")).unwrap();
    let created = install
        .server
        .create_project(
            &install.server.acme().await,
            &address("money"),
            "money",
            Actor::web(&ana()),
        )
        .await;
    assert!(created.unwrap());
    let (of_finance, of_money) = (LINK.strip_prefix("/acme/v/").unwrap(), "bW9uZXktbW9uZXktbW9uZQ");
    install.links(of_finance, of_money);
    drafts(&install, "money", "draft", None).await;
    install.links(of_money, of_finance);
    assert_eq!(install.paid(), [""; 0]);
    let characters = i64::try_from(OTHERS.concat().len()).unwrap();
    assert_eq!(install.new_speech().await, [(2, characters), (0, 0)]);

    // Another version of the voice is another sound.
    let shared = &install.fakes.shared;
    shared.voices.lock().unwrap().as_mut().unwrap().voices[0].voice.version = "2".to_owned();
    install.says(install.http.get(format!("{url}/voices"))).await;
    assert_eq!(install.asks(&url, VOICE, SENTENCE).await.status, StatusCode::OK);
    assert_eq!(install.paid(), [support::asked(SENTENCE)]);
}

/// The name is that of `docs/contracts/speech-server.md`, written here by hand: an install paid for the files with this name.
#[tokio::test(flavor = "multi_thread")]
async fn a_sound_that_an_install_already_has_is_not_paid_again() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let sounds = install.git_build.config.builds_folder.join("sounds");
    fs::create_dir_all(&sounds).unwrap();
    // The SHA-256 of {"ipa":[{"word":1,"sounds":"skwˈɛɹ"}],"text":"A square.","version":"1","voice":"acme/zoey"}
    let name = "78a519e4dbaf1b66681e9985ba04e788e43de29406e80fdd983f95dbe6f217ab";
    fs::write(sounds.join(format!("{name}.wav")), "the sound").unwrap();
    let url = install.narration_url().await;
    let said = install.asks_with(&url, VOICE, SENTENCE, &[(1, "skwˈɛɹ")]).await;
    assert_eq!((said.status, said.cost()), (StatusCode::OK, Some("0")));
    assert_eq!(said.body, b"the sound");
    assert_eq!(install.paid(), [""; 0]);
}

#[tokio::test(flavor = "multi_thread")]
async fn two_builds_share_the_places_at_the_speech_server() {
    let one = 1.try_into().unwrap();
    let two = 2.try_into().unwrap();
    let of_git =
        git_build::Limits { builds_at_once: two, speech_requests_at_once: one, ..git_limits() };
    let mut install = Install::with(limits(10), of_git).await;
    let answers = &install.fakes.shared.clone().unspoken;
    answers.send_replace(Some(("", None)));
    let (_, square) = push_draft(&install, "finance", "square", None).await;
    let chapter = install.fakes.files.get_mut("chapter.ts").unwrap();
    *chapter = chapter.replace("square", "circle").replace("m.Square", "m.Circle");
    let (_, circle) = push_draft(&install, "finance", "circle", None).await;
    let builds = [square, circle];
    for build in builds {
        support::until(support::BUILT, "the speech of the two builds", async || {
            install.log(build).await.contains("spoke 0/3 sentences")
        })
        .await;
    }
    sleep(Duration::from_millis(500)).await;
    // The two builds have 5 other sentences, and the speech server gets none of them.
    let first = install.paid();
    assert_eq!(first.len(), 1);
    answers.send_replace(None);
    for build in builds {
        assert_eq!(install.ended(build).await, ("Passed".to_owned(), String::new()));
    }
    // They have the title in common.
    let mut paid = [first, install.paid()].concat();
    paid.sort();
    let all = [
        "A circle.",
        "A square.",
        "The first video.",
        "Vello draws a circle.",
        "Vello draws a square.",
    ];
    assert_eq!(paid, all.map(support::asked));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sentence_that_waits_for_its_turn_does_not_get_the_sound_of_another_version() {
    let one = 1.try_into().unwrap();
    let of_git = git_build::Limits { speech_requests_at_once: one, ..git_limits() };
    let install = Install::with(limits(10), of_git).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    let shared = &install.fakes.shared;
    shared.unspoken.send_replace(Some((SENTENCE, None)));
    let changes = async {
        sleep(Duration::from_millis(500)).await;
        shared.voices.lock().unwrap().as_mut().unwrap().voices[0].voice.version = "2".to_owned();
        install.says(install.http.get(format!("{url}/voices"))).await;
        shared.unspoken.send_replace(None);
    };
    let waits = async {
        // After `SENTENCE`, which has the one place.
        sleep(Duration::from_millis(200)).await;
        install.asks(&url, VOICE, OTHERS[0]).await
    };
    let (first, said, ()) = tokio::join!(install.asks(&url, VOICE, SENTENCE), waits, changes);
    assert_eq!((first.status, said.status), (StatusCode::OK, StatusCode::BAD_GATEWAY));
    assert!(said.text().contains("another version of the voice acme/zoey"), "{}", said.text());
    assert_eq!(install.paid(), [support::asked(SENTENCE)]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sentence_that_waits_is_spoken_when_the_one_who_asked_goes_away() {
    let one = 1.try_into().unwrap();
    let of_git = git_build::Limits { speech_requests_at_once: one, ..git_limits() };
    let install = Install::with(limits(10), of_git).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    let shared = &install.fakes.shared;
    shared.unspoken.send_replace(Some((SENTENCE, None)));
    let goes = async {
        // After `SENTENCE`, which has the one place.
        sleep(Duration::from_millis(200)).await;
        let asks = install.asks(&url, VOICE, OTHERS[0]);
        assert!(timeout(Duration::from_millis(500), asks).await.is_err());
        shared.unspoken.send_replace(None);
    };
    let (first, ()) = tokio::join!(install.asks(&url, VOICE, SENTENCE), goes);
    assert_eq!(first.status, StatusCode::OK);
    support::until(support::SOON, "the row of the sentence", async || {
        let rows = "SELECT COUNT(*) FROM speech_calls WHERE result = 'new'";
        let rows: i64 =
            sqlx::query_scalar(rows).fetch_one(&install.server.store.database).await.unwrap();
        rows == 2
    })
    .await;
    assert_eq!(install.asks(&url, VOICE, OTHERS[0]).await.cost(), Some("0"));
    assert_eq!(install.paid(), [SENTENCE, OTHERS[0]].map(support::asked));
}

#[tokio::test(flavor = "multi_thread")]
async fn each_limit_in_dollars_stops_the_next_sentence_of_a_narration_url() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    let minute = async |minutes: i32| -> String {
        let minute = "SELECT to_char((now() + make_interval(mins => $1 + 1)) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI \"UTC\"')";
        let minute = sqlx::query_scalar(minute).bind(minutes);
        minute.fetch_one(&install.server.store.database).await.unwrap()
    };
    const HOUR: i32 = 60;
    const DAY: i32 = 24 * HOUR;
    // What Ana used (the dollars, and the minutes since then), the text, and the minutes until she can ask again.
    let cases: [(&[(i64, i32)], &str, &str, i32); 4] = [
        // The newest 3 dollars are less than the limit: only the older ones must go.
        (&[(3, 50), (3, 10)], "$4.00 in one hour", "$6.00", 10),
        (&[(10, 5 * HOUR)], "$10.00 in one day", "$10.00", 19 * HOUR),
        (
            &[(9, 6 * DAY), (9, 5 * DAY), (9, 3 * DAY), (9, 2 * DAY)],
            "$30.00 in one week",
            "$36.00",
            DAY,
        ),
        // The limit that ends last is the one that counts.
        (&[(12, 30)], "$10.00 in one day", "$12.00", 23 * HOUR + 30),
    ];
    for (rows, limit, used, again) in cases {
        let period = limit.rsplit(' ').next().unwrap();
        for &(dollars, minutes) in rows {
            install.used(dollars, minutes).await;
        }
        let says = async || {
            format!(
                "Speech limit reached: {limit}. ana@acme.com used {used}. Try again after {}. The page Settings of the Install Admin Panel has this limit: Speech per {period}.",
                minute(again).await
            )
        };
        // The minute can change during the request.
        let before = says().await;
        let said = install.asks(&url, VOICE, SENTENCE).await;
        let after = says().await;
        assert_eq!(said.status, StatusCode::PAYMENT_REQUIRED);
        let text = said.text().trim_end();
        assert!(text == before || text == after, "{text}\n{before}");
        // The bars of the page Narration have the same numbers: the limit that ends last, what she used, and the time.
        let page = install.props("/acme/narration").await;
        let full = page["plan"].as_array().unwrap().iter().filter(|bar| !bar["again"].is_null());
        let full = full.max_by_key(|bar| bar["again"].as_str().unwrap()).unwrap();
        let (dollars, of) = (&full["used"], &full["limit"]);
        assert!(limit.starts_with(&format!(
            "${:.2} in one {}",
            of.as_f64().unwrap(),
            full["period"].as_str().unwrap()
        )));
        assert_eq!(used, format!("${:.2}", dollars.as_f64().unwrap()));
        let time =
            "SELECT to_char($1::TIMESTAMPTZ AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI \"UTC\"')";
        let time = sqlx::query_scalar(time).bind(full["again"].as_str().unwrap());
        let time: String = time.fetch_one(&install.server.store.database).await.unwrap();
        assert!(text.contains(&time) || time == minute(again).await, "{text}\n{time}");
        // A voice of aula is free, and has no row.
        let free = install.asks(&url, "aula/george", SENTENCE).await;
        assert_eq!((free.status, free.cost()), (StatusCode::OK, Some("0")));
        assert_eq!(install.of_urls().await.len(), rows.len());
    }

    // What is out of the periods does not count, and the last sentence before the limit passes.
    for (dollars, minutes) in [(30, 7 * DAY), (6, DAY), (3, HOUR)] {
        install.used(dollars, minutes).await;
    }
    let (_, voices) = install.tool("voices", json!({})).await;
    let voices: Value =
        serde_json::from_str(voices["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(voices["dollarsLeft"], json!({ "hour": 4.0, "day": 7.0, "week": 21.0 }));
    install.sql("UPDATE speech_calls SET cost_microdollars = 3999000, at = now()").await;
    install.sql("DELETE FROM speech_calls WHERE id < (SELECT MAX(id) FROM speech_calls)").await;
    assert_eq!(install.asks(&url, VOICE, SENTENCE).await.status, StatusCode::OK);
    let said = install.asks(&url, VOICE, SENTENCE).await;
    assert_eq!(said.status, StatusCode::PAYMENT_REQUIRED);
    assert_eq!(install.paid(), [support::asked(SENTENCE)]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_person_has_so_many_sentences_in_one_hour_with_each_voice() {
    let two = 2.try_into().unwrap();
    let of_person = |settings: &mut Settings| {
        limits(10)(settings);
        settings.speech_calls_per_person_per_hour = two;
    };
    let install = Install::with(of_person, git_limits()).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    for voice in [VOICE, "aula/george"] {
        assert_eq!(install.asks(&url, voice, SENTENCE).await.status, StatusCode::OK);
    }
    // Another URL has the same count.
    let again = install.narration_url().await;
    let after = "SELECT to_char((MIN(at) + interval '1 hour 1 minute') AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI \"UTC\"') FROM starts WHERE kind = 'sentence'";
    let after: String =
        sqlx::query_scalar(after).fetch_one(&install.server.store.database).await.unwrap();
    let limit = format!(
        "Sentence limit reached: 2 sentences in one hour for ana@acme.com. Try again after {after}. "
    );
    for (url, voice) in [(&url, VOICE), (&again, "aula/george")] {
        let said = install.asks(url, voice, OTHERS[0]).await;
        assert_eq!(said.status, StatusCode::PAYMENT_REQUIRED);
        assert!(said.text().starts_with(&limit), "{}", said.text());
    }
    assert_eq!(install.paid(), [support::asked(SENTENCE)]);
    // The oldest sentence is out of the hour.
    install.sql("UPDATE starts SET at = at - interval '1 hour' WHERE kind = 'sentence' AND at = (SELECT MIN(at) FROM starts WHERE kind = 'sentence')").await;
    assert_eq!(install.asks(&url, VOICE, SENTENCE).await.status, StatusCode::OK);
    assert_eq!(install.asks(&url, VOICE, SENTENCE).await.status, StatusCode::PAYMENT_REQUIRED);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_over_the_limit_in_dollars_ends_and_the_next_push_and_retry_are_refused() {
    let install = Install::new(10).await;
    install.sign_in().await;
    install.used(3, 30).await;
    install.sql("UPDATE speech_calls SET cost_microdollars = 3999000").await;
    let server = &install.server;
    let token = server
        .git_token(&server.allowed(CHAT, Right::Push).await, &install.project().await)
        .await
        .unwrap();
    let push = async || {
        let refs = "/acme/git/finance.git/info/refs?service=git-receive-pack";
        let refs = install.http.get(format!("{}{refs}", server.config.app_url.url));
        install.says(refs.header("authorization", format!("Bearer {token}"))).await
    };
    let limit =
        "Speech limit reached: $4.00 in one hour. ana@acme.com used $4.01. Try again after ";
    assert!(!push().await.text().contains("limit reached"));

    let run = install.build(&install.push().await, 1).await;
    assert_eq!(install.ended(run).await, ("Passed".to_owned(), String::new()));
    let said = push().await;
    assert!(said.text().contains(limit), "{}", said.text());
    let (_, said) = install.tool("retry", json!({ "run": run })).await;
    let said = said["content"][0]["text"].as_str().unwrap();
    assert!(said.starts_with(&format!("retry refused: {limit}")), "{said}");
}

/// The list with the voices of aula, then `others`.
fn listed(others: Vec<ServerVoice>) -> Vec<u8> {
    let voices = own_voices().chain(others).collect();
    serde_json::to_vec(&ServerVoices { voices }).unwrap()
}

/// The voice of the second speech server.
const MAX: &str = "beta/max";

impl Install {
    /// Starts the two servers again with the speech servers `speech`.
    async fn speaks_with(&mut self, speech: &[(&str, &Url)]) {
        let named = speech.iter().map(|&(name, url)| (name.to_owned(), url.clone()));
        self.speech = named.collect();
        self.stop().await;
        self.start("052").await;
    }
}

/// A second speech server, with the voice `MAX`: its URL and what it got.
async fn second() -> (Url, Arc<support::Shared>) {
    let mut voices = support::voices();
    voices.voices[0].voice.id = MAX.to_owned();
    let shared = Arc::<support::Shared>::default();
    *shared.voices.lock().unwrap() = Some(voices);
    (support::serve(shared.clone()).await.parse().unwrap(), shared)
}

#[tokio::test(flavor = "multi_thread")]
async fn an_install_moves_from_one_speech_server_to_another() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let (acme, (beta, of_beta)) = (install.fakes.app.clone(), second().await);
    install.speaks_with(&[("beta", &beta), ("acme", &acme)]).await;
    let (_, answer) = install.tool("voices", json!({})).await;
    let offered: Value =
        serde_json::from_str(answer["content"][0]["text"].as_str().unwrap()).unwrap();
    let ids: Vec<_> = offered["voices"]
        .as_array()
        .unwrap()
        .iter()
        .map(|voice| voice["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["aula/george", "aula/dora-pt", "aula/jorge", VOICE, MAX]);

    // Each server gets only the sentences of its own voice.
    let theme = format!(
        "export default {{ narration: {{ narrator: \"{VOICE}\", prebuiltVoices: [\"{VOICE}\", \"{MAX}\"] }} }};"
    );
    install.fakes.files.insert("theme.ts".to_owned(), theme);
    let built = install.build(&install.push().await, 1).await;
    assert_eq!(install.ended(built).await, ("Passed".to_owned(), String::new()));
    let sentences = [SENTENCE, OTHERS[0], OTHERS[1]].map(support::asked);
    assert_eq!(install.paid(), sentences);
    let mut paid = of_beta.requests.lock().unwrap().clone();
    paid.retain(|request| request.starts_with("POST "));
    paid.sort();
    assert_eq!(paid, sentences.map(|asked| asked.replace(VOICE, MAX)));

    install.speaks_with(&[("beta", &beta)]).await;
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let old = install.build(&install.push().await, 1).await;
    let (state, error) = install.ended(old).await;
    let says = format!("this aula-cloud install does not have the voice \"{VOICE}\"");
    assert!(state == "Failed" && error.contains(&says), "{state} {error}");
    install.narrator(MAX);
    let new = install.build(&install.push().await, 1).await;
    assert_eq!(install.ended(new).await, ("Passed".to_owned(), String::new()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_list_that_is_not_complete_is_an_error_with_the_name_of_the_server() {
    const FIX: &str = "The person who runs the install must correct this, or remove a server from speechServers of its config file";
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    let (acme, (beta, of_beta)) = (install.fakes.app.clone(), second().await);
    install.speaks_with(&[("acme", &acme), ("beta", &beta)]).await;
    let list = async |install: &Install| {
        let said = install.says(install.http.get(format!("{url}/voices"))).await;
        assert_eq!(said.status, StatusCode::BAD_GATEWAY);
        said.text().to_owned()
    };

    *of_beta.voices.lock().unwrap() = Some(support::voices());
    let same =
        format!("the speech servers \"acme\" and \"beta\" have the same voice, {VOICE}. {FIX}");
    assert_eq!(list(&install).await, same);
    let (_, answer) = install.tool("voices", json!({})).await;
    let says = format!(
        "aula-cloud has no list of the voices: {same}. A video with no theme.narration needs no speech server: its \
         voice is that of aula for the language of its project: aula/george (en), aula/dora-pt (pt-BR), aula/jorge (es)"
    );
    assert_eq!(answer["content"][0]["text"], says);
    let built = install.build(&install.push().await, 1).await;
    let (state, error) = install.ended(built).await;
    assert!(state == "Stopped" && error.contains(&same), "{state} {error}");

    let wrong = &mut support::voices();
    wrong.voices[0].voice.id = "max".to_owned();
    *of_beta.voices.lock().unwrap() = Some(wrong.clone());
    let says = "the speech server \"beta\" gives a wrong list: \"max\" is not an id of the form";
    assert!(list(&install).await.starts_with(says));
    of_beta.voices.lock().unwrap().take();
    let down = format!("the speech server \"beta\" gives HTTP 503: closed for today. {FIX}");
    assert_eq!(list(&install).await, down);
    install.speaks_with(&[("acme", &acme), ("beta", &"http://127.0.0.1:1".parse().unwrap())]).await;
    let none = list(&install).await;
    assert!(none.starts_with("the speech server \"beta\" gives no answer: "), "{none}");
    assert!(none.contains("refused") && !none.contains("127.0.0.1"), "{none}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_speech_server_that_stops_keeps_its_last_list() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    let (acme, (beta, of_beta)) = (install.fakes.app.clone(), second().await);
    install.speaks_with(&[("acme", &acme), ("beta", &beta)]).await;
    let list = async || install.says(install.http.get(format!("{url}/voices"))).await;
    let gives = |version: Option<&str>| {
        let mut voices = support::voices();
        voices.voices[0].voice.id = MAX.to_owned();
        *of_beta.voices.lock().unwrap() = version.map(|version| {
            voices.voices[0].voice.version = version.to_owned();
            voices
        });
    };
    let asked = || std::mem::take(&mut *of_beta.requests.lock().unwrap());
    let good = list().await;
    let kept = install.asks(&url, MAX, OTHERS[0]).await;
    assert_eq!((good.status, kept.status), (StatusCode::OK, StatusCode::OK));

    gives(None);
    let last = list().await;
    assert_eq!((last.status, last.text()), (StatusCode::OK, good.text()));
    let (_, answer) = install.tool("voices", json!({})).await;
    let offered = answer["content"][0]["text"].as_str().unwrap();
    assert!(offered.contains(VOICE) && offered.contains(MAX), "{offered}");
    let built = install.build(&install.push().await, 1).await;
    assert_eq!(install.ended(built).await, ("Passed".to_owned(), String::new()));
    assert_eq!(install.asks(&url, MAX, OTHERS[0]).await.body, kept.body);
    asked();
    let said = install.asks(&url, MAX, SENTENCE).await;
    let down = "the speech server \"beta\" gives HTTP 503: closed for today";
    assert_eq!((said.status, said.text()), (StatusCode::BAD_GATEWAY, down));
    assert_eq!(asked(), ["GET /voices"]);

    // It comes back with the same version: the new sentences ask for its list one time.
    gives(Some("1"));
    let two = [install.asks(&url, MAX, SENTENCE), install.asks(&url, MAX, OTHERS[1])];
    for said in futures_util::future::join_all(two).await {
        assert_eq!(said.status, StatusCode::OK);
    }
    assert_eq!(install.asks(&url, MAX, "A circle.").await.status, StatusCode::OK);
    let asked_now = asked();
    assert_eq!(asked_now.iter().filter(|one| *one == "GET /voices").count(), 1);
    assert_eq!(asked_now.len(), 4);

    // It comes back with another version, or with no such voice: no sound gets the name of the old version.
    gives(None);
    assert_eq!(list().await.text(), good.text());
    asked();
    let changed = "the speech server \"beta\" now has another version of the voice beta/max, or does not have it: run the build or the command again";
    let other = Some(support::voices()).map(|mut voices| {
        voices.voices[0].voice.id = "beta/other".to_owned();
        voices
    });
    *of_beta.voices.lock().unwrap() = other;
    let said = install.asks(&url, MAX, "A line.").await;
    assert_eq!((said.status, said.text()), (StatusCode::BAD_GATEWAY, changed));
    gives(Some("2"));
    let two = [install.asks(&url, MAX, "A line."), install.asks(&url, MAX, "A dot.")];
    for said in futures_util::future::join_all(two).await {
        assert_eq!((said.status, said.text()), (StatusCode::BAD_GATEWAY, changed));
    }
    assert!(asked().iter().all(|one| one == "GET /voices"));
    install.narrator(MAX);
    let built = install.build(&install.push().await, 1).await;
    assert_eq!(install.ended(built).await, ("Passed".to_owned(), String::new()));
    let paid = asked().into_iter().filter(|one| one.starts_with("POST ")).count();
    assert_eq!(paid, 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_narration_url_gives_each_error() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    // Each status of the speech server goes back, and nothing is paid. The server does not ask again.
    for (status, after) in [(402, None), (422, None), (429, Some("1")), (500, None)] {
        let status = StatusCode::from_u16(status).unwrap();
        install.fakes.shared.unspoken.send_replace(Some((SENTENCE, Some(status))));
        let said = install.asks(&url, VOICE, SENTENCE).await;
        assert_eq!(
            (said.status, said.text()),
            (status, "closed for today (the speech server \"acme\")")
        );
        let given = said.headers.get("retry-after").map(|after| after.to_str().unwrap());
        assert_eq!((given, said.cost()), (after, Some(support::COST)));
        assert_eq!(install.paid().len(), 1);
    }
    install.fakes.shared.unspoken.send_replace(None);
    install.fakes.shared.hides_cost.store(true, Ordering::Relaxed);
    let said = install.asks(&url, VOICE, SENTENCE).await;
    let no_cost =
        "the speech server \"acme\" gave a sound, but the answer has no header Speech-Cost-Dollars";
    assert_eq!((said.status, said.text(), said.cost()), (StatusCode::BAD_GATEWAY, no_cost, None));
    assert_eq!(install.paid().len(), 1);
    let said = install.asks(&url, "acme/none", SENTENCE).await;
    let none = "the speech server of aula-cloud does not have the voice acme/none";
    assert_eq!((said.status, said.text()), (StatusCode::NOT_FOUND, none));
    // The request that a web page can send with no question first.
    let body = serde_json::to_string(&json!({ "voice": VOICE, "text": SENTENCE })).unwrap();
    let plain = install.http.post(format!("{url}/speech")).header("content-type", "text/plain");
    let said = install.says(plain.body(body)).await;
    assert_eq!(said.status, StatusCode::UNSUPPORTED_MEDIA_TYPE);
    let said = install.asks(&url, VOICE, &"a".repeat(16 << 10)).await;
    assert_eq!(said.status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(install.paid().len(), 0);
    // No row for the 429, which says to ask again. An answer with an error can cost money too.
    let costs = [4100, 4100, 4100, 0, 0];
    let rows = costs.map(|cost| format!("ana failed {cost} {SENTENCE}"));
    assert_eq!(install.of_urls().await, rows);

    install.refuses(&install.ended_url().await, StatusCode::GONE, ENDED).await;
    install.refuses(&format!("{url}x"), StatusCode::NOT_FOUND, UNKNOWN).await;
    // The token of a download opens no voice.
    let project = install.project().await;
    let ends = Utc::now() + SPEECH;
    let download = download_url(&install.server, &project, TaskId::of(1), ends).unwrap();
    let download = download.replace("/download/", "/speech/");
    install.refuses(&download, StatusCode::NOT_FOUND, UNKNOWN).await;
    // The person signs out.
    install.server.end(CHAT).await.unwrap();
    install.refuses(&url, StatusCode::GONE, ENDED).await;
    assert_eq!(install.paid().len(), 0);

    // A build has another secret: a guess gives nothing.
    let of_build = install.server.config.git_build_url.join("/narrator/none/voices").unwrap();
    assert_eq!(install.says(install.http.get(of_build)).await.status, StatusCode::NOT_FOUND);
}

/// The program on the computer of a person, with an asset cache of its own.
struct Computer<'a> {
    project: &'a Path,
    cache: tempfile::TempDir,
}

impl Computer<'_> {
    /// Runs `aula <args> --speech-server <url>`: whether it passed, and what the person reads.
    async fn runs(&self, args: &[&str], url: &str) -> (bool, String) {
        let mut aula = tokio::process::Command::new(support::aula());
        aula.args(args).args(["--isolation", "process", "--speech-server", url]);
        // Not the settings of the person who runs the tests.
        aula.env("AULA_CACHE", self.cache.path()).env("XDG_CONFIG_HOME", "/nonexistent");
        let ran = aula.current_dir(self.project).output();
        let ran = timeout(support::BUILT, ran).await.expect("the program ends").unwrap();
        let said = [ran.stdout, ran.stderr].concat();
        (ran.status.success(), String::from_utf8(said).unwrap())
    }
}

/// The two commands that take a narration URL, with the real program and the real servers.
#[tokio::test(flavor = "multi_thread")]
async fn a_person_makes_the_video_on_their_computer_with_a_narration_url() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    let (project, out) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    support::write(project.path(), &install.fakes.files);
    let computer = || Computer { project: project.path(), cache: tempfile::tempdir().unwrap() };
    let place = |name: &str| out.path().join(name).to_str().unwrap().to_owned();

    let first = computer();
    let (passed, said) = first.runs(&["build", &place("site"), "--prebuilt"], &url).await;
    assert!(passed, "{said}");
    let page = fs::read_to_string(out.path().join("site/index.html")).unwrap();
    assert!(page.contains(r#""narrator":"acme/zoey""#), "{page}");
    let sentences = [SENTENCE, OTHERS[0], OTHERS[1]];
    assert_eq!(install.paid(), sentences.map(support::asked));
    let rows = |row: &str| sentences.map(|text| format!("ana {row} {text}"));
    let sorted = async || {
        let mut rows = install.of_urls().await;
        rows.sort();
        rows
    };
    assert_eq!(sorted().await, rows("new 4100"));
    assert!(said.ends_with("\n3 new sentences, $0.01\n"), "{said}");

    // Another computer has no speech, and the install has all of it.
    let second = computer();
    let (passed, said) = second.runs(&["build", &place("again"), "--prebuilt"], &url).await;
    assert!(passed && said.ends_with("\n3 new sentences, $0.00\n"), "{said}");
    assert_eq!((install.paid().len(), sorted().await), (0, rows("cached 0").to_vec()));

    let url = install.ended_url().await;
    let why = "error[speech-server]: the speech server gave no list of its voices: HTTP 410: This narration URL has ended. Make a new one with make_narration_url.\nfix: ask for a new URL, then run the command again\n";
    let site = place("other");
    let video = place("a.mp4");
    for args in [&["build", &*site, "--prebuilt"][..], &["export", &*video, "--video", "one"]] {
        let (passed, said) = second.runs(args, &url).await;
        assert!(!passed && said.contains(why), "{said}");
        assert!(!said.contains(url.rsplit('/').next().unwrap()), "{said}");
    }
}

impl Install {
    /// Stops the git + build server: each request to it fails. The frontend server goes on.
    async fn stop_git_build(&mut self) {
        self.stop_queue().await;
        let [_, git] = &mut self.listen;
        git.abort();
        assert!(git.await.unwrap_err().is_cancelled());
        let listener = on(&self.sockets[1]);
        self.listen[1] = tokio::spawn(async move {
            loop {
                drop(listener.accept().await?);
            }
        });
        self.git_build._data_lock.unlock().unwrap();
    }

    /// Starts the git + build server again, on the same volumes and at the same port.
    async fn start_git_build(&mut self) {
        self.listen[1].abort();
        assert!((&mut self.listen[1]).await.unwrap_err().is_cancelled());
        let config = &self.server.config;
        let port = config.git_build_url.port().unwrap();
        let of_git = git_config(
            &self.fakes.at(""),
            &self.fakes.app,
            git_limits(),
            "052",
            config.database_url.clone(),
        );
        self.git_build = GitBuild::open(of_git, port, copy_urls(&self.fakes.at(""))).await.unwrap();
        let app = aula_cloud_git_build::router(&self.git_build).unwrap();
        let listener = on(&self.sockets[1]);
        self.listen[1] = tokio::spawn(async move { axum::serve(listener, app).await });
        self.start_queue();
    }
}

/// The git + build server stops and starts while the program speaks: the program waits, and asks for no sentence that it has.
#[tokio::test(flavor = "multi_thread")]
async fn a_restart_of_the_git_build_server_does_not_stop_the_command() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    let (project, out) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    support::write(project.path(), &install.fakes.files);
    let computer = Computer { project: project.path(), cache: tempfile::tempdir().unwrap() };
    let site = out.path().join("site").to_str().unwrap().to_owned();
    // The last sentence has no answer until the git + build server stops.
    let shared = Arc::clone(&install.fakes.shared);
    shared.unspoken.send_replace(Some((OTHERS[1], None)));
    let database = install.server.store.database.clone();
    let asked = async || {
        let asked = "SELECT COUNT(*) FROM starts WHERE kind = 'sentence'";
        sqlx::query_scalar::<_, i64>(asked).fetch_one(&database).await.unwrap()
    };
    let restart = async {
        support::until(support::BUILT, "the two sentences", async || {
            let last = support::asked(OTHERS[1]);
            install.of_urls_now().await == 2 && shared.requests.lock().unwrap().contains(&last)
        })
        .await;
        install.stop_git_build().await;
        assert_eq!(asked().await, 3);
        // The server ends the request that it has: the program must ask again after one second. So only one request finds no
        // server, and the program waits for 5 seconds one time.
        shared.unspoken.send_replace(Some((OTHERS[1], Some(StatusCode::TOO_MANY_REQUESTS))));
        support::until(support::BUILT, "a request with no server", async || asked().await == 4)
            .await;
        install.start_git_build().await;
        shared.unspoken.send_replace(None);
    };
    let args = ["build", &site, "--prebuilt"];
    let ((passed, said), ()) = tokio::join!(computer.runs(&args, &url), restart);
    assert!(passed && said.contains("\n3 new sentences, "), "{said}");
    let paid = install.paid();
    for kept in [SENTENCE, OTHERS[0]] {
        assert_eq!(paid.iter().filter(|one| **one == support::asked(kept)).count(), 1, "{paid:?}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_voice_of_aula_has_the_sound_that_a_computer_makes() {
    const GEORGE: &str = "aula/george";
    // The builds can use all the memory of the server: it then speaks one sentence at a time.
    let all = 1_000_000.0.try_into().unwrap();
    let of_git = git_build::Limits { max_memory_gigabytes: all, ..git_limits() };
    let mut install = Install::with(limits(10), of_git).await;
    // No build used the voice of aula before: the server downloads its files.
    let cache = install.git_build.config.builds_folder.join("cache");
    fs::remove_dir_all(&cache).unwrap();
    install.sign_in().await;
    let url = install.narration_url().await;
    let theme = format!(
        "export default {{ narration: {{ narrator: \"{GEORGE}\", prebuiltVoices: [\"{GEORGE}\", \"{VOICE}\"] }} }};"
    );
    install.fakes.files.insert("theme.ts".to_owned(), theme);
    let (project, out) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    support::write(project.path(), &install.fakes.files);
    let computer = Computer { project: project.path(), cache: tempfile::tempdir().unwrap() };
    let site = out.path().join("site").to_str().unwrap().to_owned();
    let (passed, said) = computer.runs(&["build", &site, "--prebuilt"], &url).await;
    assert!(passed && said.ends_with("\n3 new sentences, $0.01\n"), "{said}");
    let sentences = [SENTENCE, OTHERS[0], OTHERS[1]];
    assert_eq!(install.paid(), sentences.map(support::asked));
    assert_eq!(install.of_urls().await.len(), 3);
    // The computer spoke its own voice itself.
    let spoken = cache.join("aula-speech");
    assert!(!spoken.exists());

    // The voices of aula need no speech server.
    install.fakes.shared.voices.lock().unwrap().take();
    // The one who asks goes away when the work starts. The server speaks the sentence.
    tokio::select! {
        _ = install.asks(&url, GEORGE, SENTENCE) => {}
        () = until(|| fs::read_dir(&cache).is_ok_and(|mut files| files.next().is_some())) => {}
    }
    until(|| {
        let mut files = fs::read_dir(&spoken).into_iter().flatten();
        files.any(|file| file.unwrap().path().extension().is_none_or(|end| end != "part"))
    })
    .await;
    for text in sentences {
        let said = install.asks(&url, GEORGE, text).await;
        assert_eq!(
            (said.status, said.cost()),
            (StatusCode::OK, Some("0")),
            "{}",
            String::from_utf8_lossy(&said.body)
        );
        assert_eq!(said.headers["content-type"], "audio/wav");
        let (head, samples) = said.body.split_at(44);
        assert!(head.starts_with(b"RIFF") && head[24..28] == 48_000_u32.to_le_bytes());
        let files = fs::read_dir(&spoken).unwrap().map(|file| file.unwrap());
        let file = files.max_by_key(|file| file.metadata().unwrap().modified().unwrap()).unwrap();
        // The same name and the same samples.
        let of_computer = computer.cache.path().join("aula-speech").join(file.file_name());
        let of_computer = fs::read(of_computer).unwrap();
        assert_eq!(of_computer, fs::read(file.path()).unwrap());
        assert!(!samples.is_empty() && of_computer.ends_with(samples));
        assert_eq!(install.asks(&url, GEORGE, text).await.body, said.body);
    }
    assert_eq!(fs::read_dir(&spoken).unwrap().count(), 3);
    install.speaks_with(&[]).await;
    let voices = install.says(install.http.get(format!("{url}/voices"))).await;
    assert_eq!((voices.status, voices.body), (StatusCode::OK, listed(vec![])));
    let two = install.asks(&url, GEORGE, "A square. A circle.").await;
    let why = "aula/george cannot speak this text: \"square.\" is not clear: a sentence ends there, or its mark belongs to a short word. give each sentence as a text of its own; or write the full word";
    assert_eq!((two.status, two.text()), (StatusCode::UNPROCESSABLE_ENTITY, why));
    // No row has these sentences.
    assert_eq!((install.paid().len(), install.of_urls().await.len()), (0, 0));
    let none = install.asks(&url, "aula/none", SENTENCE).await;
    assert_eq!(none.status, StatusCode::NOT_FOUND);
}

#[tokio::test(flavor = "multi_thread")]
async fn each_voice_gets_the_exact_sounds_of_the_words() {
    const GEORGE: &str = "aula/george";
    const TEXT: &str = "Ask Nguyen first.";
    let install = Install::new(10).await;
    install.sign_in().await;
    let url = install.narration_url().await;
    // The speech server gets the list as it came. Other sounds are another sentence.
    let body =
        |ipa: &str| format!(r#"POST /speech {{"voice":"{VOICE}","text":"{TEXT}","ipa":{ipa}}}"#);
    for (ipa, sent) in [
        (&[(2, "ˈwɪn")][..], r#"[{"word":2,"sounds":"ˈwɪn"}]"#),
        (&[(2, "ˈnjuːən")], r#"[{"word":2,"sounds":"ˈnjuːən"}]"#),
        (&[], "[]"),
    ] {
        assert_eq!(install.asks_with(&url, VOICE, TEXT, ipa).await.status, StatusCode::OK);
        assert_eq!(install.paid(), [body(sent)]);
        assert_eq!(install.asks_with(&url, VOICE, TEXT, ipa).await.status, StatusCode::OK);
        assert_eq!(install.paid().len(), 0);
    }

    // A voice of aula speaks them too.
    let sounds = async |text: &str, ipa: &[(u32, &str)]| {
        let said = install.asks_with(&url, GEORGE, text, ipa).await;
        assert_eq!(said.status, StatusCode::OK, "{}", String::from_utf8_lossy(&said.body));
        said.body
    };
    assert_ne!(sounds("Ask Bob first.", &[(2, "ˈwɪn")]).await, sounds("Ask Bob first.", &[]).await);
    for (ipa, why) in [((2, "ˈwɑn"), "English has no sound \"ɑ\""), ((4, "ˈwɪn"), "4")] {
        let said = install.asks_with(&url, GEORGE, TEXT, &[ipa]).await;
        assert_eq!(said.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert!(said.text().contains(why), "{}", said.text());
    }
}
