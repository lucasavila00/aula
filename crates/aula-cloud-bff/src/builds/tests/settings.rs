//! A setting that an install admin changes, in the two servers.

use std::fs;
use std::path::Path;
use std::time::Duration;

use axum::http::{StatusCode, header};
use serde_json::json;

use super::Install;
use crate::orgs::tests::MARIA;

/// The limits of the media of a project and of the builds are of the two servers. Neither one starts again.
#[tokio::test(flavor = "multi_thread")]
async fn the_two_servers_use_a_change_with_no_restart() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    install.server.add_person("maria", MARIA).await;
    install.server.add_sign_in("maria", Some("maria")).await;
    install.git_build.follow_settings(Duration::from_millis(20));

    // A picture of 1.2 MB: an end that no program reads.
    let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/embed-clip/samples");
    let mut picture = fs::read(samples.join("tone.jpg")).unwrap();
    picture.resize(1_200_000, 0);
    let source = install.fakes.at("source");
    fs::create_dir_all(&source).unwrap();
    fs::write(source.join("tone.jpg"), picture).unwrap();
    fs::copy(samples.join("tone.mp3"), source.join("tone.mp3")).unwrap();
    let chapter = install.fakes.files["chapter.ts"]
        .replace("{ AulaChapter,", "{ AulaChapter, embed,")
        .replace("  ],", "say`A tone plays.`, embed`a green picture`(tone, { image }),\n  ],");
    let imports = "import image from \"./tone.jpg\";\nimport tone from \"./tone.mp3\";\n";
    install.fakes.files.insert("chapter.ts".to_owned(), format!("{imports}{chapter}"));
    let commit = install.push().await;
    let run = install.build(&commit, 1).await;
    let (state, error) = install.ended(run).await;
    assert_eq!(state, "Passed", "{error}");

    let app = &install.server.config.app_url.url;
    let cookie = "aula-session=maria";
    let page = install.http.get(format!("{app}/-/install-admin-panel")).header("cookie", cookie);
    let page =
        page.header("x-inertia", "true").header("x-inertia-version", super::support::version());
    let page = page.send().await.unwrap().json::<serde_json::Value>().await.unwrap();
    let mut form = page["props"]["settings"].clone();
    form["maxProjectMediaMegabytes"] = json!("1");
    form["buildsPerPersonPerHour"] = json!("2");
    let save = install
        .http
        .post(format!("{app}/-/install-admin-panel/actions/settings/save"))
        .header("origin", app);
    let save = save.header("cookie", cookie).header("x-inertia", "true").json(&form);
    let saved = save.send().await.unwrap();
    assert_eq!(saved.status(), StatusCode::SEE_OTHER);
    assert_eq!(saved.headers()[header::LOCATION], "/-/install-admin-panel");

    // The git + build server.
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let commit = install.push().await;
    let run = install.build(&commit, 1).await;
    let (state, error) = install.ended(run).await;
    assert_eq!(state, "Failed");
    assert!(error.contains("have more than 1 MB together"), "{error}");
    assert!(
        error.contains(
            "The page Settings of the Install Admin Panel has this limit: Media of a project."
        ),
        "{error}"
    );
    // The frontend server: it was the second build of the hour.
    let back = "/acme/projects/finance/drafts/draft";
    let (_, page) = install.act("run/retry", json!({ "run": run, "back": back })).await;
    let refused = page["props"]["errors"]["text"].as_str().unwrap();
    assert!(refused.starts_with("Build limit reached: 2 builds in one hour"), "{refused}");
}
