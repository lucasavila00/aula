//! The diff of two snapshots of `aula check --snapshot` (`aula diff`): what changed from a base
//! snapshot to a head snapshot, for each video and chapter, with the narration of each chapter as
//! paragraphs and the changed words. The engine (`diff-snapshots`) and the cloud component of the
//! aula-cloud Worker both give it.

use aula_diagnostic::Diagnostic;
use serde_json::{Value, json};

/// One item of a snapshot, for the diff: its kind, text, second and the timing of a move.
struct DiffItem {
    kind: String,
    text: String,
    seconds: Option<f64>,
}

/// One chapter of a snapshot, for the diff.
struct DiffChapter {
    id: String,
    fingerprint: String,
    picture: String,
    seconds: Option<f64>,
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

/// One paragraph of narration: the `say` items between two `paragraph` items, joined.
struct Paragraph {
    seconds: Option<f64>,
    text: String,
}

/// One span of a paragraph: the same words, or the words that one side has.
struct Span {
    text: String,
    change: Option<&'static str>,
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
    let seconds = match object.get("seconds") {
        None | Some(serde_json::Value::Null) => None,
        Some(value) => Some(value.as_f64().ok_or_else(|| {
            snapshot_error(format!("the {side} snapshot has an item with a bad seconds"))
        })?),
    };
    match object.get("timing") {
        None | Some(serde_json::Value::Null) | Some(serde_json::Value::String(_)) => {}
        Some(_) => {
            return Err(snapshot_error(format!(
                "the {side} snapshot has an item with a bad timing"
            )));
        }
    }
    Ok(DiffItem { kind, text, seconds })
}

/// One chapter of the snapshot `side`, for the diff.
fn parse_diff_chapter(value: &serde_json::Value, side: &str) -> Result<DiffChapter, Diagnostic> {
    let object = value.as_object().ok_or_else(|| {
        snapshot_error(format!("the {side} snapshot has a chapter that is not an object"))
    })?;
    let id = snapshot_str(object, "id", side)?;
    let _heading = snapshot_str(object, "heading", side)?;
    let fingerprint = snapshot_str(object, "fingerprint", side)?;
    let picture = snapshot_str(object, "picture", side)?;
    let seconds = match object.get("seconds") {
        None | Some(serde_json::Value::Null) => None,
        Some(value) => Some(value.as_f64().ok_or_else(|| {
            snapshot_error(format!("the {side} snapshot has a chapter with a bad seconds"))
        })?),
    };
    let items = snapshot_array(object, "items", side)?
        .iter()
        .map(|item| parse_diff_item(item, side))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(DiffChapter { id, fingerprint, picture, seconds, items })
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

/// The paragraphs of narration of `items`: the `say` items between two `paragraph` items are one
/// paragraph. The `show`, `open` and `embed` items are not in the diff.
fn paragraphs_of(items: &[DiffItem]) -> Vec<Paragraph> {
    let mut paragraphs = Vec::new();
    let mut current: Option<Paragraph> = None;
    let flush = |current: &mut Option<Paragraph>, paragraphs: &mut Vec<Paragraph>| {
        if let Some(paragraph) = current.take()
            && !paragraph.text.is_empty()
        {
            paragraphs.push(paragraph);
        }
    };
    for item in items {
        match item.kind.as_str() {
            "paragraph" => {
                flush(&mut current, &mut paragraphs);
                current = Some(Paragraph { seconds: item.seconds, text: String::new() });
            }
            "say" => {
                let paragraph =
                    current.get_or_insert(Paragraph { seconds: item.seconds, text: String::new() });
                if paragraph.seconds.is_none() {
                    paragraph.seconds = item.seconds;
                }
                if !paragraph.text.is_empty() {
                    paragraph.text.push(' ');
                }
                paragraph.text.push_str(item.text.trim());
            }
            _ => {}
        }
    }
    flush(&mut current, &mut paragraphs);
    paragraphs
}

/// The words of `text`, with the spaces kept as their own tokens.
fn words_of(text: &str) -> Vec<&str> {
    let mut words = Vec::new();
    let mut start = 0;
    let mut space = None;
    for (at, ch) in text.char_indices() {
        let is_space = ch.is_whitespace();
        match space {
            None => space = Some(is_space),
            Some(was) if was != is_space => {
                words.push(&text[start..at]);
                start = at;
                space = Some(is_space);
            }
            Some(_) => {}
        }
    }
    if start < text.len() {
        words.push(&text[start..]);
    }
    words
}

/// Join neighbour spans that have the same change.
fn push_span(spans: &mut Vec<Span>, text: &str, change: Option<&'static str>) {
    if text.is_empty() {
        return;
    }
    if let Some(last) = spans.last_mut()
        && last.change == change
    {
        last.text.push_str(text);
        return;
    }
    spans.push(Span { text: text.to_string(), change });
}

/// The spans of `before` and `after`: a longest common subsequence of words.
fn word_spans(before: &str, after: &str) -> Vec<Span> {
    let old = words_of(before);
    let new = words_of(after);
    let diff = similar::TextDiff::from_slices(&old, &new);
    let mut spans = Vec::new();
    for change in diff.iter_all_changes() {
        match change.tag() {
            similar::ChangeTag::Equal => push_span(&mut spans, change.value(), None),
            similar::ChangeTag::Delete => push_span(&mut spans, change.value(), Some("removed")),
            similar::ChangeTag::Insert => push_span(&mut spans, change.value(), Some("added")),
        }
    }
    spans
}

/// The JSON of `spans`.
fn spans_json(spans: &[Span]) -> Value {
    Value::Array(
        spans
            .iter()
            .map(|span| match span.change {
                Some(change) => json!({ "text": span.text, "change": change }),
                None => json!({ "text": span.text }),
            })
            .collect(),
    )
}

/// The JSON of one paragraph with `state`, `seconds` and `text`.
fn paragraph_json(state: &str, seconds: Option<f64>, spans: &[Span]) -> Value {
    json!({ "state": state, "seconds": seconds, "text": spans_json(spans) })
}

/// The unmarked spans of `text`.
fn plain_spans(text: &str) -> Vec<Span> {
    if text.is_empty() { Vec::new() } else { vec![Span { text: text.to_string(), change: None }] }
}

/// The spans of a removed paragraph: every word is removed.
fn removed_spans(text: &str) -> Vec<Span> {
    if text.is_empty() {
        Vec::new()
    } else {
        vec![Span { text: text.to_string(), change: Some("removed") }]
    }
}

/// The paragraphs of a chapter that is new, removed, or whose narration did not change.
fn whole_paragraphs(paragraphs: &[Paragraph], state: &str) -> Value {
    Value::Array(
        paragraphs
            .iter()
            .map(|paragraph| {
                let spans = if state == "removed" {
                    removed_spans(&paragraph.text)
                } else {
                    plain_spans(&paragraph.text)
                };
                paragraph_json(
                    if state == "same" { "same" } else { state },
                    paragraph.seconds,
                    &spans,
                )
            })
            .collect(),
    )
}

/// The paragraphs of a changed narration: the same, the changed words, a new paragraph or a
/// removed paragraph.
fn changed_paragraphs(before: &[Paragraph], after: &[Paragraph]) -> Value {
    let old: Vec<&str> = before.iter().map(|paragraph| paragraph.text.as_str()).collect();
    let new: Vec<&str> = after.iter().map(|paragraph| paragraph.text.as_str()).collect();
    let diff = similar::TextDiff::from_slices(&old, &new);
    let mut before_at = 0;
    let mut after_at = 0;
    let mut rows: Vec<(similar::ChangeTag, usize, usize)> = Vec::new();
    for change in diff.iter_all_changes() {
        match change.tag() {
            similar::ChangeTag::Equal => {
                rows.push((similar::ChangeTag::Equal, before_at, after_at));
                before_at += 1;
                after_at += 1;
            }
            similar::ChangeTag::Delete => {
                rows.push((similar::ChangeTag::Delete, before_at, after_at));
                before_at += 1;
            }
            similar::ChangeTag::Insert => {
                rows.push((similar::ChangeTag::Insert, before_at, after_at));
                after_at += 1;
            }
        }
    }
    let mut paragraphs = Vec::new();
    let mut at = 0;
    while at < rows.len() {
        let (tag, old_at, new_at) = rows[at];
        if tag == similar::ChangeTag::Delete
            && rows.get(at + 1).is_some_and(|(next, _, _)| *next == similar::ChangeTag::Insert)
        {
            let old = &before[old_at];
            let new = &after[rows[at + 1].2];
            paragraphs.push(paragraph_json(
                "changed",
                new.seconds.or(old.seconds),
                &word_spans(&old.text, &new.text),
            ));
            at += 2;
            continue;
        }
        match tag {
            similar::ChangeTag::Equal => {
                let paragraph = &after[new_at];
                paragraphs.push(paragraph_json(
                    "same",
                    paragraph.seconds,
                    &plain_spans(&paragraph.text),
                ));
            }
            similar::ChangeTag::Delete => {
                let paragraph = &before[old_at];
                paragraphs.push(paragraph_json(
                    "removed",
                    paragraph.seconds,
                    &removed_spans(&paragraph.text),
                ));
            }
            similar::ChangeTag::Insert => {
                let paragraph = &after[new_at];
                paragraphs.push(paragraph_json(
                    "new",
                    paragraph.seconds,
                    &plain_spans(&paragraph.text),
                ));
            }
        }
        at += 1;
    }
    Value::Array(paragraphs)
}

/// True when the narration of `before` and `after` differs.
fn narration_changed(before: &[DiffItem], after: &[DiffItem]) -> bool {
    let old = paragraphs_of(before);
    let new = paragraphs_of(after);
    old.iter()
        .map(|paragraph| paragraph.text.as_str())
        .ne(new.iter().map(|paragraph| paragraph.text.as_str()))
}

/// One chapter that is in the head snapshot only, or in the base snapshot only.
fn whole_chapter(chapter: &DiffChapter, state: &str) -> Value {
    json!({
        "id": chapter.id,
        "state": state,
        "seconds": chapter.seconds,
        "paragraphs": whole_paragraphs(&paragraphs_of(&chapter.items), state),
    })
}

/// One chapter of the diff of `base` to `head`, when the version of aula is `version_changed`.
fn chapter_diff(base: &DiffChapter, head: &DiffChapter, version_changed: bool) -> Value {
    let changed = version_changed || base.fingerprint != head.fingerprint;
    if !changed {
        return json!({"id": head.id, "state": "same"});
    }
    let narration = narration_changed(&base.items, &head.items);
    let picture = base.picture != head.picture;
    let paragraphs = if narration {
        changed_paragraphs(&paragraphs_of(&base.items), &paragraphs_of(&head.items))
    } else {
        whole_paragraphs(&paragraphs_of(&head.items), "same")
    };
    json!({
        "id": head.id,
        "state": "changed",
        "seconds": head.seconds,
        "narration": narration,
        "picture": picture,
        "paragraphs": paragraphs,
    })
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
            chapters.push(whole_chapter(chapter, "new"));
        }
        if base.chapters.get(index).is_none_or(|old| old.id != chapter.id) {
            all_same = false;
        }
    }
    for (index, chapter) in base.chapters.iter().enumerate() {
        if !seen[index] {
            all_same = false;
            chapters.push(whole_chapter(chapter, "removed"));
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

/// One video that is new or removed: its chapters in the same shape as a changed video.
fn whole_video(video: &DiffVideo, state: &str) -> Value {
    json!({
        "id": video.id,
        "state": state,
        "chapters": video.chapters.iter().map(|chapter| whole_chapter(chapter, state)).collect::<Vec<_>>(),
    })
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
            _ => videos.push(whole_video(video, "new")),
        }
    }
    if let Some(base) = &base {
        for (index, video) in base.videos.iter().enumerate() {
            if !seen[index] {
                videos.push(whole_video(video, "removed"));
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
        picture: &str,
        items: Vec<serde_json::Value>,
    ) -> serde_json::Value {
        serde_json::json!({
            "id": id,
            "heading": "Heading",
            "fingerprint": fingerprint,
            "picture": picture,
            "seconds": 12.0,
            "items": items
        })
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

    fn paragraph(text: &str, seconds: f64) -> serde_json::Value {
        snap_item("paragraph", text, Some(seconds), None)
    }

    #[test]
    fn a_diff_gives_each_chapter_state_and_its_narration() {
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![
                    snap_chapter("same", "fp-same", "pic-same", vec![say("A square.")]),
                    snap_chapter("changed", "fp-1", "pic-1", vec![say("Interest is a fee.")]),
                    snap_chapter("picture", "fp-3", "pic-3", vec![say("A square.")]),
                    snap_chapter("removed", "fp-6", "pic-6", vec![say("Gone.")]),
                ],
            )],
        );
        let head = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![
                    snap_chapter("same", "fp-same", "pic-same", vec![say("A square.")]),
                    snap_chapter(
                        "changed",
                        "fp-2",
                        "pic-1",
                        vec![say("Interest is the price of money.")],
                    ),
                    snap_chapter(
                        "picture",
                        "fp-4",
                        "pic-4",
                        vec![snap_item("say", "A square.", Some(2.0), None)],
                    ),
                    snap_chapter("new", "fp-5", "pic-5", vec![say("New.")]),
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
        assert_eq!(chapters[1]["id"], "changed");
        assert_eq!(chapters[1]["state"], "changed");
        assert_eq!(chapters[1]["narration"], true);
        assert_eq!(chapters[1]["picture"], false);
        assert_eq!(
            chapters[1]["paragraphs"][0]["text"],
            serde_json::json!([
                { "text": "Interest is " },
                { "text": "a", "change": "removed" },
                { "text": "the price of", "change": "added" },
                { "text": " " },
                { "text": "fee.", "change": "removed" },
                { "text": "money.", "change": "added" },
            ])
        );
        assert_eq!(chapters[2]["id"], "picture");
        assert_eq!(chapters[2]["narration"], false);
        assert_eq!(chapters[2]["picture"], true);
        assert_eq!(chapters[3]["state"], "new");
        assert_eq!(chapters[4]["state"], "removed");
    }

    #[test]
    fn a_changed_sentence_does_not_set_picture_and_a_changed_scene_does() {
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter("c", "fp-1", "pic-1", vec![say("A square.")])],
            )],
        );
        let spoken = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter("c", "fp-2", "pic-1", vec![say("A circle.")])],
            )],
        );
        let pictured = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter("c", "fp-3", "pic-2", vec![say("A square.")])],
            )],
        );
        let spoken_diff = diff_of(Some(&base), &spoken);
        assert_eq!(spoken_diff["videos"][0]["chapters"][0]["narration"], true);
        assert_eq!(spoken_diff["videos"][0]["chapters"][0]["picture"], false);
        let pictured_diff = diff_of(Some(&base), &pictured);
        assert_eq!(pictured_diff["videos"][0]["chapters"][0]["narration"], false);
        assert_eq!(pictured_diff["videos"][0]["chapters"][0]["picture"], true);
    }

    #[test]
    fn the_say_items_between_two_paragraphs_are_one_paragraph() {
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter(
                    "c",
                    "fp-1",
                    "pic-1",
                    vec![
                        paragraph("Plan one", 0.0),
                        say("Hello."),
                        say("World."),
                        snap_item("show", "the formula", Some(1.0), Some("25%")),
                        paragraph("Plan two", 4.0),
                        say("Next."),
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
                    "pic-1",
                    vec![
                        paragraph("Plan one", 0.0),
                        say("Hello."),
                        say("Earth."),
                        snap_item("show", "the formula", Some(1.0), Some("50%")),
                        paragraph("Plan two", 4.0),
                        say("Next."),
                    ],
                )],
            )],
        );
        let chapter = &diff_of(Some(&base), &head)["videos"][0]["chapters"][0];
        assert_eq!(chapter["narration"], true);
        assert_eq!(chapter["picture"], false);
        let paragraphs = chapter["paragraphs"].as_array().expect("paragraphs");
        assert_eq!(paragraphs.len(), 2);
        assert_eq!(paragraphs[0]["state"], "changed");
        assert_eq!(paragraphs[0]["seconds"], 0.0);
        assert_eq!(
            paragraphs[0]["text"],
            serde_json::json!([
                { "text": "Hello. " },
                { "text": "World.", "change": "removed" },
                { "text": "Earth.", "change": "added" },
            ])
        );
        assert_eq!(paragraphs[1]["state"], "same");
        assert_eq!(paragraphs[1]["text"], serde_json::json!([{ "text": "Next." }]));
    }

    #[test]
    fn a_removed_sentence_is_struck_at_its_place() {
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter("c", "fp-1", "pic-1", vec![say("Keep this. Drop that.")])],
            )],
        );
        let head = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "head",
                vec![snap_chapter("c", "fp-2", "pic-1", vec![say("Keep this.")])],
            )],
        );
        assert_eq!(
            diff_of(Some(&base), &head)["videos"][0]["chapters"][0]["paragraphs"][0]["text"],
            serde_json::json!([
                { "text": "Keep this." },
                { "text": " Drop that.", "change": "removed" },
            ])
        );
    }

    #[test]
    fn a_diff_gives_each_video_state_head_and_whole() {
        let base = snap_text(
            "0.38.0",
            vec![
                snap_video(
                    "untouched",
                    "h",
                    vec![snap_chapter("a", "fp-a", "pic-a", vec![say("A.")])],
                ),
                snap_video(
                    "head-change",
                    "h",
                    vec![snap_chapter("a", "fp-a", "pic-a", vec![say("A.")])],
                ),
                snap_video(
                    "changed",
                    "h",
                    vec![
                        snap_chapter("a", "fp-a", "pic-a", vec![say("A.")]),
                        snap_chapter("b", "fp-b", "pic-b", vec![say("B.")]),
                    ],
                ),
                snap_video("whole", "h", vec![snap_chapter("a", "fp-a", "pic-a", vec![say("A.")])]),
                snap_video(
                    "order",
                    "h",
                    vec![
                        snap_chapter("a", "fp-a", "pic-a", vec![say("A.")]),
                        snap_chapter("b", "fp-b", "pic-b", vec![say("B.")]),
                    ],
                ),
                snap_video(
                    "removed",
                    "h",
                    vec![snap_chapter("a", "fp-a", "pic-a", vec![say("A.")])],
                ),
            ],
        );
        let head = snap_text(
            "0.38.0",
            vec![
                snap_video(
                    "untouched",
                    "h",
                    vec![snap_chapter("a", "fp-a", "pic-a", vec![say("A.")])],
                ),
                snap_video(
                    "head-change",
                    "h2",
                    vec![snap_chapter("a", "fp-a", "pic-a", vec![say("A.")])],
                ),
                snap_video(
                    "changed",
                    "h",
                    vec![
                        snap_chapter("a", "fp-a", "pic-a", vec![say("A.")]),
                        snap_chapter("b", "fp-b2", "pic-b", vec![say("B changed.")]),
                    ],
                ),
                snap_video(
                    "whole",
                    "h",
                    vec![snap_chapter("a", "fp-a2", "pic-a2", vec![say("A.")])],
                ),
                snap_video(
                    "order",
                    "h",
                    vec![
                        snap_chapter("b", "fp-b", "pic-b", vec![say("B.")]),
                        snap_chapter("a", "fp-a", "pic-a", vec![say("A.")]),
                    ],
                ),
                snap_video("new", "h", vec![snap_chapter("a", "fp-a", "pic-a", vec![say("A.")])]),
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
        assert_eq!(changed["chapters"][0], serde_json::json!({"id": "a", "state": "same"}));
        assert_eq!(changed["chapters"][1]["id"], "b");
        assert_eq!(changed["chapters"][1]["narration"], true);
        let whole = &videos[3];
        assert_eq!(whole["state"], "changed");
        assert_eq!(whole["head"], "same");
        assert_eq!(whole["whole"], true);
        let order = &videos[4];
        assert_eq!(order["state"], "changed");
        assert_eq!(order["head"], "same");
        assert_eq!(order["whole"], false);
        assert_eq!(videos[5]["id"], "new");
        assert_eq!(videos[5]["state"], "new");
        assert_eq!(videos[5]["chapters"][0]["state"], "new");
        assert_eq!(videos[6]["id"], "removed");
        assert_eq!(videos[6]["state"], "removed");
        assert_eq!(videos[6]["chapters"][0]["state"], "removed");
    }

    #[test]
    fn a_new_aula_version_changes_every_chapter_and_makes_every_video_whole() {
        let base = snap_text(
            "0.38.0",
            vec![snap_video(
                "v",
                "h",
                vec![
                    snap_chapter("a", "fp-a", "pic-a", vec![say("A.")]),
                    snap_chapter("removed", "fp-r", "pic-r", vec![say("R.")]),
                ],
            )],
        );
        let head = snap_text(
            "0.39.0",
            vec![snap_video(
                "v",
                "h",
                vec![
                    snap_chapter("a", "fp-a", "pic-a", vec![say("A.")]),
                    snap_chapter("new", "fp-n", "pic-n", vec![say("N.")]),
                ],
            )],
        );
        let diff = diff_of(Some(&base), &head);
        assert_eq!(diff["aula"], serde_json::json!({"from": "0.38.0", "to": "0.39.0"}));
        let video = &diff["videos"][0];
        assert_eq!(video["state"], "changed");
        assert_eq!(video["head"], "same");
        assert_eq!(video["whole"], true);
        assert_eq!(video["chapters"][0]["id"], "a");
        assert_eq!(video["chapters"][0]["state"], "changed");
        assert_eq!(video["chapters"][0]["narration"], false);
        assert_eq!(video["chapters"][0]["picture"], false);
        assert_eq!(video["chapters"][1]["state"], "new");
        assert_eq!(video["chapters"][2]["state"], "removed");
    }

    #[test]
    fn a_diff_with_no_base_marks_every_video_new() {
        let head = snap_text(
            "0.38.0",
            vec![
                snap_video("one", "h", vec![snap_chapter("a", "fp-a", "pic-a", vec![say("A.")])]),
                snap_video("two", "h", vec![snap_chapter("b", "fp-b", "pic-b", vec![say("B.")])]),
            ],
        );
        let diff = diff_of(None, &head);
        assert_eq!(diff["aula"], serde_json::Value::Null);
        assert_eq!(diff["videos"][0]["id"], "one");
        assert_eq!(diff["videos"][0]["state"], "new");
        assert_eq!(diff["videos"][1]["id"], "two");
        assert_eq!(diff["videos"][1]["state"], "new");
    }

    #[test]
    fn a_malformed_snapshot_is_a_wrong_argument() {
        let good = snap_text("0.38.0", vec![]);
        let bad_json = "{";
        let no_videos = r#"{"aula":"0.38.0"}"#;
        let no_aula = r#"{"videos":[]}"#;
        let bad_video =
            r#"{"aula":"0.38.0","videos":[{"id":"v","title":"T","head":4,"chapters":[]}]}"#;
        let bad_chapter = r#"{"aula":"0.38.0","videos":[{"id":"v","title":"T","head":"h","chapters":[{"id":"a","heading":"H","fingerprint":"f","picture":"p","items":[{"kind":"say","text":"A.","seconds":"x"}]}]}]}"#;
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
