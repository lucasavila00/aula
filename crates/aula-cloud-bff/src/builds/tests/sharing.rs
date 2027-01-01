//! Two drafts with the same commit share its build. `builds/tests.rs` has the install.

use axum::http::StatusCode;
use serde_json::{Value, json};

use super::{Install, count};

#[tokio::test(flavor = "multi_thread")]
async fn two_drafts_with_one_commit_share_its_build() {
    const PROJECT: &str = "/acme/projects/finance";
    let mut install = Install::new(10).await;
    install.sign_in().await;
    install.sql("UPDATE person_settings SET code_mode = TRUE").await;

    // The second draft comes while the build waits, and the third one after it passed: one run.
    install.stop_queue().await;
    let commit = install.push().await;
    let run = install.build(&commit, 1).await;
    let build = install.run(run).await.task.id;
    let told = install.shares("maria/second", &commit).await.join("\n");
    let call = "For the videos or the errors, call draft with acme/finance and";
    let active =
        format!("build {build}, run {run}, makes this commit already. {call} maria/second.");
    assert!(told.contains(&active) && told.ends_with("/drafts/maria/second"), "{told}");
    install.start_queue();
    assert_eq!(install.ended(run).await.0, "Passed");
    let told = install.shares("third", &commit).await.join("\n");
    let passed = format!("build {build} of this commit passed already. {call} third.");
    assert!(told.contains(&passed), "{told}");
    let runs = install.props("/acme/runs").await["runs"].take();
    assert_eq!((count(&runs), &runs["items"][0]["branch"]), (1, &json!("draft")));

    // Each draft has its own page of the commit, and its own link of the video.
    let watches = async |branch: &str| {
        let page = install.props(&format!("{PROJECT}/commits/{branch}/{commit}")).await;
        assert_eq!(page["branch"], branch);
        let video = page["commit"]["video"].as_str().unwrap();
        assert!(video.ends_with(&format!("/revisions/1/videos/one/{branch}")), "{video}");
        let props = install
            .props(
                video
                    .split_once("/acme/")
                    .map(|(_, rest)| format!("/acme/{rest}"))
                    .as_deref()
                    .unwrap(),
            )
            .await;
        assert_eq!((&props["commit"], &props["draft"]), (&json!(commit), &json!(branch)));
    };
    for branch in ["draft", "maria/second", "third"] {
        watches(branch).await;
    }

    // A comment is on one of the drafts.
    let comment = json!({
        "address": "finance", "branch": "maria/second", "commit": commit, "place": null, "text": "Slower.",
        "back": format!("{PROJECT}/drafts/maria/second"),
    });
    assert_eq!(install.act("comment/write", comment).await.0, StatusCode::SEE_OTHER);
    let page = async |branch: &str| install.props(&format!("{PROJECT}/drafts/{branch}")).await;
    let comments = |page: &Value| page["comments"].as_array().unwrap().len();
    assert_eq!((comments(&page("maria/second").await), comments(&page("draft").await)), (1, 0));

    // After the publish of one and the close of another one, the second one works, and has the version.
    let of = |branch: &str| json!({ "address": "finance", "branch": branch, "commit": commit });
    let see = StatusCode::SEE_OTHER;
    assert_eq!(install.act("draft/publish", of("draft")).await.0, see);
    assert_eq!(install.act("draft/close", of("third")).await.0, see);
    watches("maria/second").await;
    let left = page("maria/second").await;
    assert_eq!(
        (&left["state"], &left["newest"]["check"]["state"]),
        (&json!("open"), &json!("passed"))
    );
    assert_eq!(
        json!([left["base"]["number"], left["changes"]["videos"][0]["state"]]),
        json!([1, "same"])
    );
    assert_eq!(page("draft").await["changes"]["videos"][0]["state"], "added");
}
