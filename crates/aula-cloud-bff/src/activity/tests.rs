//! The JSON of the rows that an install has.

use aula_cloud_rules::{Action, InstallAction};
use serde_json::{Value, json};

/// Each variant, as a row has it. When this test fails, a variant or its fields changed: put it back, and add a new variant
/// (see `Action`).
#[test]
fn a_stored_action_never_changes() {
    let stored = [
        r#"{"kind":"projectCreated","project":"p","name":"Finance"}"#,
        r#"{"kind":"projectRenamed","project":"p","was":"Finance","became":"Finance course"}"#,
        r#"{"kind":"projectAddressChanged","project":"p","name":"Finance course","was":"finance","became":"course"}"#,
        r#"{"kind":"projectArchived","project":"p","name":"Finance course"}"#,
        r#"{"kind":"projectVisibilityChanged","project":"p","name":"Finance course","visibility":"public-unlisted"}"#,
        r#"{"kind":"projectVisibilityChanged","project":"p","name":"Finance course","visibility":"private"}"#,
        r#"{"kind":"copyMade","project":"p","projectName":"Finance course","host":"github","repository":"acme/finance"}"#,
        r#"{"kind":"copyRemoved","project":"p","projectName":"Finance course","host":"gitlab","repository":"acme/videos/finance"}"#,
        r#"{"kind":"draftCreated","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
        r#"{"kind":"draftPushed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
        r#"{"kind":"draftRenamed","project":"p","projectName":"Finance course","branch":"intro","was":"Intro","became":"Fix the intro"}"#,
        r#"{"kind":"draftPublished","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
        r#"{"kind":"draftClosed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro"}"#,
        r#"{"kind":"taskRetried","project":"p","projectName":"Finance course","task":122,"makes":{"kind":"build","commit":"3f2a9c1000000000000000000000000000000000"}}"#,
        r#"{"kind":"runStopped","run":456,"project":"p","projectName":"Finance course","task":122,"makes":{"kind":"build","commit":"3f2a9c1000000000000000000000000000000000"}}"#,
        r#"{"kind":"runMovedToTop","run":456,"project":"p","projectName":"Finance course","task":122,"makes":{"kind":"build","commit":"3f2a9c1000000000000000000000000000000000"}}"#,
        r#"{"kind":"downloadRequested","project":"p","projectName":"Finance course","task":123,"makes":{"kind":"download","title":"Bonds","version":"v12","options":{"voice":"George","height":1080,"fps":60,"captions":"track"}}}"#,
        r#"{"kind":"fileDownloaded","project":"p","projectName":"Finance course","task":123,"makes":{"kind":"download","title":"Bonds","version":"v12","options":{"voice":"George","height":1080,"fps":60,"captions":"track"}},"megabytes":84.0}"#,
        r#"{"kind":"issueCreated","project":"p","projectName":"Finance course","videoTitle":"Bonds","issue":"c"}"#,
        r#"{"kind":"issueClosed","project":"p","projectName":"Finance course","videoTitle":"Bonds","issue":"c","closedText":"The new version says 110."}"#,
        r#"{"kind":"issueArchived","project":"p","projectName":"Finance course","videoTitle":"Bonds","issue":"c"}"#,
        r#"{"kind":"commentStarted","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","comment":"c"}"#,
        r#"{"kind":"commentClosed","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","comment":"c"}"#,
        r#"{"kind":"commentReopened","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","comment":"c"}"#,
        r#"{"kind":"commentArchived","project":"p","projectName":"Finance course","branch":"intro","draftName":"Fix the intro","comment":"c"}"#,
        r#"{"kind":"narrationUrlMade","narrationUrl":3,"name":"For Ben"}"#,
        r#"{"kind":"narrationUrlExpired","narrationUrl":3,"name":"For Ben"}"#,
        r#"{"kind":"orgRenamed","was":"ACME","became":"Videos"}"#,
        r#"{"kind":"orgAddressChanged","name":"Videos","was":"acme","became":"videos"}"#,
        r#"{"kind":"memberAdded","email":"bruno@example.com","role":"writer"}"#,
        r#"{"kind":"memberRemoved","email":"bruno@example.com"}"#,
        r#"{"kind":"memberLeft"}"#,
    ];
    for row in stored {
        let action: Action = serde_json::from_str(row).unwrap();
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
fn a_stored_action_of_an_install_admin_never_changes() {
    let stored = [
        r#"{"kind":"settingChanged","setting":"buildsPerPersonPerHour","was":{"kind":"count","value":30},"became":{"kind":"count","value":40}}"#,
        r#"{"kind":"settingChanged","setting":"maxFileMegabytes","was":{"kind":"megabytes","value":25},"became":{"kind":"megabytes","value":50}}"#,
        r#"{"kind":"settingChanged","setting":"speechDollarsPerPersonPerDay","was":{"kind":"dollars","value":10.0},"became":{"kind":"dollars","value":12.5}}"#,
        r#"{"kind":"settingChanged","setting":"canAutoJoin","was":{"kind":"switch","value":false},"became":{"kind":"switch","value":true}}"#,
        r#"{"kind":"settingChanged","setting":"agentSetups","was":{"kind":"setups","value":["claude","claudeTeam"]},"became":{"kind":"setups","value":["claudeTeam"]}}"#,
        r#"{"kind":"ownerChanged","org":"ACME","was":null,"became":"bruno@example.com"}"#,
        r#"{"kind":"autoJoinOrgChanged","was":"ACME (acme)","became":null}"#,
        r#"{"kind":"adminAdded","email":"bruno@example.com"}"#,
        r#"{"kind":"adminRemoved","email":"bruno@example.com"}"#,
    ];
    for row in stored {
        let action: InstallAction = serde_json::from_str(row).unwrap();
        assert_eq!(json!(action), serde_json::from_str::<Value>(row).unwrap());
    }
}
