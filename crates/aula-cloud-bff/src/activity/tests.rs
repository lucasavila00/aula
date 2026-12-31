//! The JSON of the rows that an install has.

use aula_cloud_store::activity::Action;
use serde_json::{Value, json};

use super::Sentence;

/// The text of an action whose thing has a page, with the name of the thing in brackets.
fn text(action: &Action, code_mode: bool) -> String {
    let Sentence { before, name, after } = super::text(action, code_mode);
    assert_eq!(name.is_empty(), super::target(action).is_none(), "{before}");
    if name.is_empty() { before } else { format!("{before}[{name}]{after}") }
}

/// Each variant, as a row has it, and its text. When this test fails, a variant or its fields changed: put it
/// back, and add a new variant (see `Action`).
#[test]
fn a_stored_action_never_changes() {
    let stored = [
        (
            r#"{"kind":"projectCreated","project":"p","name":"Finance"}"#,
            "created the project [Finance]",
        ),
        (
            r#"{"kind":"projectRenamed","project":"p","was":"Finance","became":"Finance course"}"#,
            "renamed the project Finance to [Finance course]",
        ),
        (
            r#"{"kind":"projectAddressChanged","project":"p","name":"Finance course","was":"finance","became":"course"}"#,
            "changed the address of the project [Finance course] from finance to course",
        ),
        (
            r#"{"kind":"projectArchived","project":"p","name":"Finance course"}"#,
            "archived the project [Finance course]",
        ),
        (
            r#"{"kind":"projectVisibilityChanged","project":"p","name":"Finance course","visibility":"public-unlisted"}"#,
            "made the project [Finance course] unlisted",
        ),
        (
            r#"{"kind":"projectVisibilityChanged","project":"p","name":"Finance course","visibility":"private"}"#,
            "made the project [Finance course] private",
        ),
        (
            r#"{"kind":"draftCreated","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "created the draft [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"draftPushed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "changed the draft [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"draftRenamed","project":"p","projectName":"Finance course","branch":"intro","was":"Intro","became":"Fix the intro"}"#,
            "renamed the draft Intro to [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"draftPublished","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "published the draft [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"draftClosed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "closed the draft [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"taskRetried","project":"p","projectName":"Finance course","task":122,"title":"build 122 (commit 3f2a9c1)"}"#,
            "retried [build 122 (commit 3f2a9c1)] in Finance course",
        ),
        (
            r#"{"kind":"runStopped","run":456,"project":"p","projectName":"Finance course","task":122,"title":"build 122 (commit 3f2a9c1)"}"#,
            "stopped [run 456] of build 122 (commit 3f2a9c1) in Finance course",
        ),
        (
            r#"{"kind":"runMovedToTop","run":456,"project":"p","projectName":"Finance course","task":122,"title":"build 122 (commit 3f2a9c1)"}"#,
            "moved [run 456] of build 122 (commit 3f2a9c1) in Finance course to the top of the queue",
        ),
        (
            r#"{"kind":"downloadRequested","project":"p","projectName":"Finance course","task":123,"title":"download 123 (MP4 of Bonds, v12, George, 1080p, 60 fps)"}"#,
            "asked for [download 123 (MP4 of Bonds, v12, George, 1080p, 60 fps)] in Finance course",
        ),
        (
            r#"{"kind":"fileDownloaded","project":"p","projectName":"Finance course","task":123,"title":"download 123 (MP4 of Bonds, v12, George, 1080p, 60 fps)","size":84000000}"#,
            "downloaded the file of [download 123 (MP4 of Bonds, v12, George, 1080p, 60 fps)] in Finance course: 84 MB",
        ),
        (
            r#"{"kind":"issueCreated","project":"p","projectName":"Finance course","videoTitle":"Bonds","issue":"c"}"#,
            "wrote an issue on the video [Bonds] in Finance course",
        ),
        (
            r#"{"kind":"issueClosed","project":"p","projectName":"Finance course","videoTitle":"Bonds","issue":"c","closedText":"The new version says 110."}"#,
            r#"closed an issue on the video [Bonds] in Finance course: "The new version says 110.""#,
        ),
        (
            r#"{"kind":"issueArchived","project":"p","projectName":"Finance course","videoTitle":"Bonds","issue":"c"}"#,
            "archived an issue on the video [Bonds] in Finance course",
        ),
        (
            r#"{"kind":"commentStarted","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","comment":"c"}"#,
            "commented on the draft [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"commentClosed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","comment":"c"}"#,
            "closed a comment on the draft [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"commentReopened","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","comment":"c"}"#,
            "opened a comment again on the draft [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"commentArchived","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","comment":"c"}"#,
            "archived a comment on the draft [Fix the intro] in Finance course",
        ),
        (
            r#"{"kind":"narrationUrlMade","narrationUrl":3,"name":"For Ben"}"#,
            "made the narration URL For Ben",
        ),
        (
            r#"{"kind":"narrationUrlExpired","narrationUrl":3,"name":"For Ben"}"#,
            "expired the narration URL For Ben",
        ),
    ];
    for (row, says) in stored {
        let action: Action = serde_json::from_str(row).unwrap();
        assert_eq!(text(&action, true), says);
        assert_eq!(json!(action), serde_json::from_str::<Value>(row).unwrap());
    }
    // An old row of an issue has the id of the video too.
    for kind in ["issueCreated", "issueArchived", "issueClosed"] {
        let row = json!({ "kind": kind, "project": "p", "projectName": "Finance course", "video": "bonds",
            "videoTitle": "Bonds", "issue": "c", "closedText": "No." });
        assert!(serde_json::from_value::<Action>(row).is_ok(), "{kind}");
    }
}

#[test]
fn a_download_has_no_number_with_code_mode_off() {
    let on = json!({
        "project": "p", "projectName": "Finance course", "task": 123,
        "title": "download 123 (MP4 of Bonds (2), v12, George, 1080p, 60 fps)",
    });
    for (kind, says) in [("downloadRequested", "asked for"), ("taskRetried", "retried")] {
        let mut action = on.clone();
        action["kind"] = json!(kind);
        let action: Action = serde_json::from_value(action).unwrap();
        let file = "the [MP4 of Bonds (2), v12, George, 1080p, 60 fps] in Finance course";
        assert_eq!(text(&action, false), format!("{says} {file}"));
    }
}
