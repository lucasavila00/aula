//! The diff of two snapshots of `aula check --snapshot` (`aula diff`): what changed from a base
//! snapshot to a head snapshot, for each video and chapter, with the line diff of the items of
//! each changed chapter. The engine (`diff-snapshots`) and the cloud component of the aula-cloud
//! Worker both give it.

use aula_diagnostic::Diagnostic;
use serde_json::{Value, json};

/// One item of a snapshot, for the diff: its kind, text and the timing of a move. Seconds and
/// source lines do not belong to it.
struct DiffItem {
    kind: String,
    text: String,
    timing: Option<String>,
}

/// One chapter of a snapshot, for the diff.
struct DiffChapter {
    id: String,
    fingerprint: String,
    items: Vec<DiffItem>,
}

/// One video of a snapshot, for the diff.
struct DiffVideo {
    id: String,
    head: String,
    chapters: Vec<DiffChapter>,
}

/// A snapshot, for the diff.
struct DiffSnapshot {
    aula: String,
    videos: Vec<DiffVideo>,
}

/// The error of a snapshot with `message`.
fn snapshot_error(message: String) -> Diagnostic {
    Diagnostic::error(message)
        .code("wrong-argument")
        .hint("give a snapshot file written by `aula check --snapshot`")
}

/// The string field `key` of the JSON object `object`, or the error of a snapshot without it.
fn snapshot_str(
    object: &serde_json::Map<String, serde_json::Value>,
    key: &str,
    side: &str,
) -> Result<String, Diagnostic> {
    object
        .get(key)
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| snapshot_error(format!("the {side} snapshot has no string {key}")))
}

/// The array field `key` of the JSON object `object`, or the error of a snapshot without it.
fn snapshot_array<'a>(
    object: &'a serde_json::Map<String, serde_json::Value>,
    key: &str,
    side: &str,
) -> Result<&'a Vec<serde_json::Value>, Diagnostic> {
    object
        .get(key)
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| snapshot_error(format!("the {side} snapshot has no array {key}")))
}

/// One item of the snapshot `side`, for the diff.
fn parse_diff_item(value: &serde_json::Value, side: &str) -> Result<DiffItem, Diagnostic> {
    let object = value.as_object().ok_or_else(|| {
        snapshot_error(format!("the {side} snapshot has an item that is not an object"))
    })?;
    let kind = snapshot_str(object, "kind", side)?;
    let text = snapshot_str(object, "text", side)?;
    if let Some(seconds) = object.get("seconds")
        && !seconds.is_null()
        && seconds.as_f64().is_none()
    {
        return Err(snapshot_error(format!("the {side} snapshot has an item with a bad seconds")));
    }
    let timing = match object.get("timing") {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::String(timing)) => (!timing.is_empty()).then(|| timing.clone()),
        Some(_) => {
            return Err(snapshot_error(format!(
                "the {side} snapshot has an item with a bad timing"
            )));
        }
    };
    Ok(DiffItem { kind, text, timing })
}

/// One chapter of the snapshot `side`, for the diff.
fn parse_diff_chapter(value: &serde_json::Value, side: &str) -> Result<DiffChapter, Diagnostic> {
    let object = value.as_object().ok_or_else(|| {
        snapshot_error(format!("the {side} snapshot has a chapter that is not an object"))
    })?;
    let id = snapshot_str(object, "id", side)?;
    let _heading = snapshot_str(object, "heading", side)?;
    let fingerprint = snapshot_str(object, "fingerprint", side)?;
    let items = snapshot_array(object, "items", side)?
        .iter()
        .map(|item| parse_diff_item(item, side))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(DiffChapter { id, fingerprint, items })
}

/// One video of the snapshot `side`, for the diff.
fn parse_diff_video(value: &serde_json::Value, side: &str) -> Result<DiffVideo, Diagnostic> {
    let object = value.as_object().ok_or_else(|| {
        snapshot_error(format!("the {side} snapshot has a video that is not an object"))
    })?;
    let id = snapshot_str(object, "id", side)?;
    let _title = snapshot_str(object, "title", side)?;
    let head = snapshot_str(object, "head", side)?;
    let chapters = snapshot_array(object, "chapters", side)?
        .iter()
        .map(|chapter| parse_diff_chapter(chapter, side))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(DiffVideo { id, head, chapters })
}

/// The snapshot `text` of the side `side` ("base" or "head"), for the diff.
fn parse_diff_snapshot(text: &str, side: &str) -> Result<DiffSnapshot, Diagnostic> {
    let value: serde_json::Value = serde_json::from_str(text)
        .map_err(|error| snapshot_error(format!("the {side} snapshot is not JSON: {error}")))?;
    let object = value
        .as_object()
        .ok_or_else(|| snapshot_error(format!("the {side} snapshot is not an object")))?;
    let aula = snapshot_str(object, "aula", side)?;
    let videos = snapshot_array(object, "videos", side)?
        .iter()
        .map(|video| parse_diff_video(video, side))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(DiffSnapshot { aula, videos })
}

/// The one line of item `item` in the timeline diff: its kind, its text and, for a move, its
/// timing.
fn diff_item_line(item: &DiffItem) -> String {
    let mut line = format!("{:<5} {}", item.kind, item.text);
    if let Some(timing) = &item.timing {
        line.push_str(&format!(" ({timing})"));
    }
    line
}

/// The lines of `items` in the timeline diff.
fn diff_item_lines(items: &[DiffItem]) -> Vec<String> {
    items.iter().map(diff_item_line).collect()
}

/// The line diff of the items `before` and `after`, or none when their lines are equal.
fn item_diff(before: &[DiffItem], after: &[DiffItem]) -> Option<String> {
    let old = diff_item_lines(before);
    let new = diff_item_lines(after);
    if old == new {
        return None;
    }
    let old: Vec<&str> = old.iter().map(String::as_str).collect();
    let new: Vec<&str> = new.iter().map(String::as_str).collect();
    let diff = similar::TextDiff::from_slices(&old, &new);
    let lines: Vec<String> = diff
        .iter_all_changes()
        .map(|change| format!("{}{}", change.tag(), change.value()))
        .collect();
    Some(lines.join("\n"))
}

/// One chapter of the diff of `base` to `head`, when the version of aula is `version_changed`.
fn chapter_diff(base: &DiffChapter, head: &DiffChapter, version_changed: bool) -> Value {
    let changed = version_changed || base.fingerprint != head.fingerprint;
    if !changed {
        return json!({"id": head.id, "state": "same"});
    }
    json!({"id": head.id, "state": "changed", "timeline": item_diff(&base.items, &head.items)})
}

/// One video that is in both snapshots: its state, head, whole and chapters.
fn video_diff(base: &DiffVideo, head: &DiffVideo, version_changed: bool) -> Value {
    let head_state = if base.head == head.head { "same" } else { "changed" };
    let mut chapters = Vec::new();
    let mut seen = vec![false; base.chapters.len()];
    let mut all_same = base.chapters.len() == head.chapters.len();
    let mut has_same = false;
    for (index, chapter) in head.chapters.iter().enumerate() {
        if let Some((at, old)) =
            base.chapters.iter().enumerate().find(|(_, old)| old.id == chapter.id)
        {
            seen[at] = true;
            let same = !version_changed && old.fingerprint == chapter.fingerprint;
            if same {
                has_same = true;
            } else {
                all_same = false;
            }
            chapters.push(chapter_diff(old, chapter, version_changed));
        } else {
            all_same = false;
            chapters.push(json!({"id": chapter.id, "state": "new"}));
        }
        if base.chapters.get(index).is_none_or(|old| old.id != chapter.id) {
            all_same = false;
        }
    }
    for (index, chapter) in base.chapters.iter().enumerate() {
        if !seen[index] {
            all_same = false;
            chapters.push(json!({"id": chapter.id, "state": "removed"}));
        }
    }
    let same = !version_changed && head_state == "same" && all_same;
    let state = if same { "same" } else { "changed" };
    let mut video =
        json!({"id": head.id, "state": state, "head": head_state, "chapters": chapters});
    if state == "changed" {
        video["whole"] = Value::Bool(version_changed || !has_same);
    }
    video
}

/// `aula diff`: the JSON text of the diff of the snapshots `base` (when given) and `head`.
pub fn diff_snapshots(base: Option<&str>, head: &str) -> Result<String, Diagnostic> {
    let base = base.map(|text| parse_diff_snapshot(text, "base")).transpose()?;
    let head = parse_diff_snapshot(head, "head")?;
    let version_changed = base.as_ref().is_some_and(|base| base.aula != head.aula);
    let mut videos = Vec::new();
    let mut seen = vec![false; base.as_ref().map_or(0, |base| base.videos.len())];
    for video in &head.videos {
        let old =
            base.as_ref().and_then(|base| base.videos.iter().position(|old| old.id == video.id));
        match (base.as_ref(), old) {
            (Some(base), Some(index)) => {
                seen[index] = true;
                videos.push(video_diff(&base.videos[index], video, version_changed));
            }
            _ => videos.push(json!({"id": video.id, "state": "new"})),
        }
    }
    if let Some(base) = &base {
        for (index, video) in base.videos.iter().enumerate() {
            if !seen[index] {
                videos.push(json!({"id": video.id, "state": "removed"}));
            }
        }
    }
    let aula = if version_changed {
        let base = base.as_ref().map(|base| base.aula.as_str()).unwrap_or("");
        json!({"from": base, "to": head.aula})
    } else {
        Value::Null
    };
    Ok(format!("{:#}\n", json!({"aula": aula, "videos": videos})))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One item of a snapshot for the diff tests.
    fn snap_item(
        kind: &str,
        text: &str,
        seconds: Option<f64>,
        timing: Option<&str>,
    ) -> serde_json::Value {
        let mut item = serde_json::json!({"kind": kind, "text": text, "seconds": seconds});
        if let Some(timing) = timing {
            item["timing"] = serde_json::Value::String(timing.into());
        }
        item
    }

    /// One chapter of a snapshot for the diff tests.
    fn snap_chapter(
        id: &str,
        fingerprint: &str,
        items: Vec<serde_json::Value>,
    ) -> serde_json::Value {
        serde_json::json!({"id": id, "heading": "Heading", "fingerprint": fingerprint, "items": items})
    }

    /// One video of a snapshot for the diff tests.
    fn snap_video(id: &str, head: &str, chapters: Vec<serde_json::Value>) -> serde_json::Value {
        serde_json::json!({"id": id, "title": "Title", "head": head, "chapters": chapters})
    }

    /// A snapshot for the diff tests as JSON text.
    fn snap_text(aula: &str, videos: Vec<serde_json::Value>) -> String {
        serde_json::json!({"aula": aula, "videos": videos}).to_string()
    }

    /// `diff_snapshots` parsed as JSON.
    fn diff_of(base: Option<&str>, head: &str) -> serde_json::Value {
        let text = diff_snapshots(base, head).expect("the diff is JSON");
        serde_json::from_str(&text).expect("the diff parses")
    }

    /// One item line of the snapshot, with a `say`.
    fn say(text: &str) -> serde_json::Value {
        snap_item("say", text, Some(1.0), None)
    }

    #[test]
    fn a_diff_gives_each_chapter_state_and_its_timeline_diff() {
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![
                    snap_chapter("same", "fp-same", vec![say("A square.")]),
                    snap_chapter("changed", "fp-1", vec![say("Interest is a fee.")]),
                    snap_chapter("picture", "fp-3", vec![say("A square.")]),
                    snap_chapter("removed", "fp-6", vec![say("Gone.")]),
                ],
            )],
        );
        let head = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![
                    snap_chapter("same", "fp-same", vec![say("A square.")]),
                    snap_chapter("changed", "fp-2", vec![say("Interest is the price of money.")]),
                    // The fingerprint changed, but the items are equal: only the picture or timing changed.
                    snap_chapter(
                        "picture",
                        "fp-4",
                        vec![snap_item("say", "A square.", Some(2.0), None)],
                    ),
                    snap_chapter("new", "fp-5", vec![say("New.")]),
                ],
            )],
        );
        let diff = diff_of(Some(&base), &head);
        assert_eq!(diff["aula"], serde_json::Value::Null);
        let video = &diff["videos"][0];
        assert_eq!(video["id"], "v");
        assert_eq!(video["state"], "changed");
        assert_eq!(video["whole"], false);
        assert_eq!(video["head"], "same");
        let chapters = video["chapters"].as_array().expect("chapters");
        assert_eq!(chapters[0], serde_json::json!({"id": "same", "state": "same"}));
        assert_eq!(
            chapters[1],
            serde_json::json!({
                "id": "changed",
                "state": "changed",
                "timeline": "-say   Interest is a fee.\n+say   Interest is the price of money.",
            })
        );
        assert_eq!(
            chapters[2],
            serde_json::json!({"id": "picture", "state": "changed", "timeline": null})
        );
        assert_eq!(chapters[3], serde_json::json!({"id": "new", "state": "new"}));
        assert_eq!(chapters[4], serde_json::json!({"id": "removed", "state": "removed"}));
    }

    #[test]
    fn a_timeline_diff_names_each_item_and_the_timing_of_a_move_with_no_seconds() {
        // Seconds are not in the lines: an item whose only change is its seconds leaves the items equal.
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter(
                    "c",
                    "fp-1",
                    vec![snap_item("say", "A square.", Some(1.0), None)],
                )],
            )],
        );
        let head = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter(
                    "c",
                    "fp-2",
                    vec![snap_item("say", "A square.", Some(3.0), None)],
                )],
            )],
        );
        assert_eq!(
            diff_of(Some(&base), &head)["videos"][0]["chapters"][0]["timeline"],
            serde_json::Value::Null
        );

        // The timing of a move is in the line; the other items are context lines.
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter(
                    "c",
                    "fp-1",
                    vec![
                        say("A square."),
                        snap_item("show", "the formula", Some(1.0), Some("25%")),
                    ],
                )],
            )],
        );
        let head = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter(
                    "c",
                    "fp-2",
                    vec![
                        say("A square."),
                        snap_item("show", "the formula", Some(2.0), Some("50%")),
                    ],
                )],
            )],
        );
        assert_eq!(
            diff_of(Some(&base), &head)["videos"][0]["chapters"][0]["timeline"],
            " say   A square.\n-show  the formula (25%)\n+show  the formula (50%)"
        );
    }

    #[test]
    fn a_diff_gives_each_video_state_head_and_whole() {
        let base = snap_text(
            "0.38.0",
            vec![
                snap_video("untouched", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
                snap_video("head-change", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
                snap_video(
                    "changed",
                    "h",
                    vec![
                        snap_chapter("a", "fp-a", vec![say("A.")]),
                        snap_chapter("b", "fp-b", vec![say("B.")]),
                    ],
                ),
                snap_video("whole", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
                snap_video(
                    "order",
                    "h",
                    vec![
                        snap_chapter("a", "fp-a", vec![say("A.")]),
                        snap_chapter("b", "fp-b", vec![say("B.")]),
                    ],
                ),
                snap_video("removed", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
            ],
        );
        let head = snap_text(
            "0.38.0",
            vec![
                snap_video("untouched", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
                snap_video("head-change", "h2", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
                snap_video(
                    "changed",
                    "h",
                    vec![
                        snap_chapter("a", "fp-a", vec![say("A.")]),
                        snap_chapter("b", "fp-b2", vec![say("B changed.")]),
                    ],
                ),
                snap_video("whole", "h", vec![snap_chapter("a", "fp-a2", vec![say("A.")])]),
                snap_video(
                    "order",
                    "h",
                    vec![
                        snap_chapter("b", "fp-b", vec![say("B.")]),
                        snap_chapter("a", "fp-a", vec![say("A.")]),
                    ],
                ),
                snap_video("new", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
            ],
        );
        let diff = diff_of(Some(&base), &head);
        let videos = diff["videos"].as_array().expect("videos");
        assert_eq!(
            videos[0],
            serde_json::json!({
                "id": "untouched",
                "state": "same",
                "head": "same",
                "chapters": [{"id": "a", "state": "same"}],
            })
        );
        let head_change = &videos[1];
        assert_eq!(head_change["state"], "changed");
        assert_eq!(head_change["head"], "changed");
        assert_eq!(head_change["whole"], false);
        let changed = &videos[2];
        assert_eq!(changed["state"], "changed");
        assert_eq!(changed["head"], "same");
        assert_eq!(changed["whole"], false);
        assert_eq!(
            changed["chapters"],
            serde_json::json!([
                {"id": "a", "state": "same"},
                {
                    "id": "b",
                    "state": "changed",
                    "timeline": "-say   B.\n+say   B changed.",
                },
            ])
        );
        let whole = &videos[3];
        assert_eq!(whole["state"], "changed");
        assert_eq!(whole["head"], "same");
        assert_eq!(whole["whole"], true);
        let order = &videos[4];
        assert_eq!(order["state"], "changed");
        assert_eq!(order["head"], "same");
        assert_eq!(order["whole"], false);
        assert_eq!(videos[5], serde_json::json!({"id": "new", "state": "new"}));
        assert_eq!(videos[6], serde_json::json!({"id": "removed", "state": "removed"}));
    }

    #[test]
    fn a_new_aula_version_changes_every_chapter_and_makes_every_video_whole() {
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "h",
                vec![
                    snap_chapter("a", "fp-a", vec![say("A.")]),
                    snap_chapter("removed", "fp-r", vec![say("R.")]),
                ],
            )],
        );
        let head = snap_text(
            "0.39.0",
            vec![snap_video(
                "v",
                "h",
                vec![
                    snap_chapter("a", "fp-a", vec![say("A.")]),
                    snap_chapter("new", "fp-n", vec![say("N.")]),
                ],
            )],
        );
        let diff = diff_of(Some(&base), &head);
        assert_eq!(diff["aula"], serde_json::json!({"from": "0.38.0", "to": "0.39.0"}));
        let video = &diff["videos"][0];
        assert_eq!(video["state"], "changed");
        assert_eq!(video["head"], "same");
        assert_eq!(video["whole"], true);
        assert_eq!(
            video["chapters"],
            serde_json::json!([
                {"id": "a", "state": "changed", "timeline": null},
                {"id": "new", "state": "new"},
                {"id": "removed", "state": "removed"},
            ])
        );
    }

    #[test]
    fn a_diff_with_no_base_marks_every_video_new() {
        let head = snap_text(
            "0.38.0",
            vec![
                snap_video("one", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
                snap_video("two", "h", vec![snap_chapter("b", "fp-b", vec![say("B.")])]),
            ],
        );
        assert_eq!(
            diff_of(None, &head),
            serde_json::json!({
                "aula": null,
                "videos": [
                    {"id": "one", "state": "new"},
                    {"id": "two", "state": "new"},
                ],
            })
        );
    }

    #[test]
    fn a_malformed_snapshot_is_a_wrong_argument() {
        let good = snap_text("0.38.0", vec![]);
        let bad_json = "{";
        let no_videos = r#"{"aula":"0.38.0"}"#;
        let no_aula = r#"{"videos":[]}"#;
        let bad_video =
            r#"{"aula":"0.38.0","videos":[{"id":"v","title":"T","head":4,"chapters":[]}]}"#;
        let bad_chapter = r#"{"aula":"0.38.0","videos":[{"id":"v","title":"T","head":"h","chapters":[{"id":"a","heading":"H","fingerprint":"f","items":[{"kind":"say","text":"A.","seconds":"x"}]}]}]}"#;
        for text in [bad_json, no_videos, no_aula, bad_video, bad_chapter] {
            let error = diff_snapshots(Some(&good), text).expect_err("a bad snapshot fails");
            assert_eq!(error.code.as_deref(), Some("wrong-argument"));
            assert!(
                error.hint.as_deref().is_some_and(|hint| hint.contains("aula check --snapshot"))
            );
        }
        let error = diff_snapshots(Some(bad_json), &good).expect_err("a bad base fails");
        assert_eq!(error.code.as_deref(), Some("wrong-argument"));
    }
}
