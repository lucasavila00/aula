//! The JSON of the rows that an install has.

use aula_cloud_store::activity::Action;
use serde_json::{Value, json};

use super::text;

/// Each variant, as a row has it, and its text. When this test fails, a variant or its fields changed: put it
/// back, and add a new variant (see `Action`).
#[test]
fn a_stored_action_never_changes() {
    let stored = [
        (
            r#"{"kind":"projectCreated","project":"p","name":"Finance"}"#,
            "created the project Finance",
        ),
        (
            r#"{"kind":"projectRenamed","project":"p","was":"Finance","became":"Finance course"}"#,
            "renamed the project Finance to Finance course",
        ),
        (
            r#"{"kind":"projectAddressChanged","project":"p","name":"Finance course","was":"finance","became":"course"}"#,
            "changed the address of the project Finance course from finance to course",
        ),
        (
            r#"{"kind":"projectArchived","project":"p","name":"Finance course"}"#,
            "archived the project Finance course",
        ),
        (
            r#"{"kind":"projectVisibilityChanged","project":"p","name":"Finance course","visibility":"public-unlisted"}"#,
            "made the project Finance course public, unlisted",
        ),
        (
            r#"{"kind":"projectVisibilityChanged","project":"p","name":"Finance course","visibility":"private"}"#,
            "made the project Finance course private",
        ),
        (
            r#"{"kind":"draftCreated","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "created the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"draftPushed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "pushed to the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"draftRenamed","project":"p","projectName":"Finance course","branch":"intro","was":"Intro","became":"Fix the intro"}"#,
            "renamed the draft Intro to Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"draftPublished","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "published the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"draftClosed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "closed the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"buildRetried","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "retried a build of the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"buildRetried","project":"p","projectName":"Finance course","branch":"main","draftName":"main"}"#,
            "retried a build of Finance course",
        ),
        (
            r#"{"kind":"buildStopped","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "stopped a build of the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"buildStopped","project":"p","projectName":"Finance course","branch":"main","draftName":"main"}"#,
            "stopped a build of Finance course",
        ),
        (
            r#"{"kind":"buildMovedToTop","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
            "moved a build of the draft Fix the intro in Finance course to the top of the queue",
        ),
        (
            r#"{"kind":"commentCreated","project":"p","projectName":"Finance course","video":"bonds","videoTitle":"Bonds","comment":"c"}"#,
            "commented on the video Bonds in Finance course",
        ),
        (
            r#"{"kind":"commentClosed","project":"p","projectName":"Finance course","video":"bonds","videoTitle":"Bonds","comment":"c","closedText":"The new version says 110."}"#,
            r#"closed a comment on the video Bonds in Finance course: "The new version says 110.""#,
        ),
        (
            r#"{"kind":"commentArchived","project":"p","projectName":"Finance course","video":"bonds","videoTitle":"Bonds","comment":"c"}"#,
            "archived a comment on the video Bonds in Finance course",
        ),
        (
            r#"{"kind":"threadStarted","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","thread":"t"}"#,
            "commented on the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"threadClosed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","thread":"t"}"#,
            "closed a comment on the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"threadReopened","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","thread":"t"}"#,
            "opened a comment again on the draft Fix the intro in Finance course",
        ),
        (
            r#"{"kind":"threadArchived","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","thread":"t"}"#,
            "archived a comment on the draft Fix the intro in Finance course",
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
        assert_eq!(text(&action), says);
        assert_eq!(json!(action), serde_json::from_str::<Value>(row).unwrap());
    }
}
