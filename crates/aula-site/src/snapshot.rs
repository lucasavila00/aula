//! The diff of two snapshots of `aula check --snapshot` (`aula diff`): what changed from a base
//! snapshot to a head snapshot, for each video and chapter, with the narration of each chapter as
//! paragraphs and the changed words. The engine (`diff-snapshots`) and aula-cloud both give it.

use aula_contract::{
    ChangeSpan, ChangeState, ItemKind, Snapshot, SnapshotChapter, SnapshotItem, SnapshotVideo,
    SpanChange,
};
use aula_diagnostic::Diagnostic;
use serde::Serialize;

/// What changed from a base snapshot to a head snapshot. `aula diff` prints it as JSON.
#[derive(Debug, Serialize)]
pub struct SnapshotDiff {
    /// The versions of aula. `null`: the two snapshots have the same version, or there is no base.
    pub aula: Option<VersionDiff>,
    /// Each video of the head in its order, then the removed videos.
    pub videos: Vec<VideoDiff>,
}

/// The versions of aula of two snapshots.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct VersionDiff {
    /// The version of the base.
    pub from: String,
    /// The version of the head.
    pub to: String,
}

/// What changed in a video.
#[derive(Debug, Serialize)]
pub struct VideoDiff {
    /// Its id.
    pub id: String,
    /// What the change does to it.
    pub state: ChangeState,
    /// Its title card, its thumbnail or its settings changed. A new or a removed video has `false`.
    pub head: bool,
    /// It changed, and none of its chapters is the same.
    pub whole: bool,
    /// Each chapter of the head in its order, then the removed chapters.
    pub chapters: Vec<ChapterDiff>,
}

/// What changed in a chapter.
#[derive(Debug, Serialize)]
pub struct ChapterDiff {
    /// Its id.
    pub id: String,
    /// What the change does to it.
    pub state: ChangeState,
    /// Its length in seconds.
    pub seconds: f64,
    /// Its narration changed. A new or a removed chapter has `false`.
    pub narration: bool,
    /// Its picture changed. A new or a removed chapter has `false`.
    pub picture: bool,
    /// Its narration. An unchanged chapter has none.
    pub paragraphs: Vec<ParagraphDiff>,
}

/// One paragraph of the narration of a chapter in a diff.
#[derive(Debug, Serialize)]
pub struct ParagraphDiff {
    /// What the change does to it.
    pub state: ChangeState,
    /// Its time in the chapter, in seconds.
    pub seconds: f64,
    /// Its words.
    pub text: Vec<ChangeSpan>,
}

/// One paragraph of narration: the `say` items between two `paragraph` items, joined.
struct Paragraph {
    seconds: f64,
    text: String,
}

/// The error of a snapshot with `message`.
fn snapshot_error(message: String) -> Diagnostic {
    Diagnostic::error(message)
        .code("wrong-argument")
        .hint("give a snapshot file written by `aula check --snapshot`")
}

/// The snapshot `text` of the side `side` ("base" or "head").
pub fn parse_snapshot(text: &str, side: &str) -> Result<Snapshot, Diagnostic> {
    serde_json::from_str(text)
        .map_err(|error| snapshot_error(format!("the {side} snapshot is wrong: {error}")))
}

/// The paragraphs of narration of `items`: the `say` items between two `paragraph` items are one
/// paragraph. The `show`, `open` and `embed` items are not in the diff.
///
/// The stored starts and the comments have the numbers of this count, and each player counts in the same way: it never
/// changes ("The command" of docs/contracts/build-play.md).
fn paragraphs_of(items: &[SnapshotItem]) -> Vec<Paragraph> {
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
        match item.kind {
            ItemKind::Paragraph => {
                flush(&mut current, &mut paragraphs);
                current = Some(Paragraph { seconds: item.seconds, text: String::new() });
            }
            ItemKind::Say => {
                let paragraph =
                    current.get_or_insert(Paragraph { seconds: item.seconds, text: String::new() });
                if !paragraph.text.is_empty() {
                    paragraph.text.push(' ');
                }
                paragraph.text.push_str(item.text.trim());
            }
            ItemKind::Show | ItemKind::Open | ItemKind::Embed => {}
        }
    }
    flush(&mut current, &mut paragraphs);
    paragraphs
}

/// The place of a paragraph in the narration of a video.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    /// The index of its chapter.
    pub chapter: usize,
    /// Its number in the chapter. The first is 1.
    pub number: usize,
    /// Its time in the chapter.
    pub seconds: f64,
}

/// The text of the paragraph `number` of the chapter `chapter`.
#[must_use]
pub fn paragraph_at(video: &SnapshotVideo, chapter: &str, number: usize) -> Option<String> {
    let chapter = video.chapters.iter().find(|one| one.id == chapter)?;
    let paragraph = paragraphs_of(&chapter.items).into_iter().nth(number.checked_sub(1)?)?;
    Some(paragraph.text)
}

/// The paragraphs of the narration of a video, in order: the place and the text of each.
#[must_use]
pub fn paragraphs(video: &SnapshotVideo) -> Vec<(Place, String)> {
    let mut all = Vec::new();
    for (chapter, one) in video.chapters.iter().enumerate() {
        for (index, Paragraph { seconds, text }) in
            paragraphs_of(&one.items).into_iter().enumerate()
        {
            all.push((Place { chapter, number: index + 1, seconds }, text));
        }
    }
    all
}

/// The place in `video` of a paragraph that was the paragraph `number` of the chapter `chapter`: the
/// paragraph with the same text, in the same chapter first. The closest number wins, then the first one.
#[must_use]
pub fn find_paragraph(
    video: &SnapshotVideo,
    chapter: &str,
    number: usize,
    text: &str,
) -> Option<Place> {
    let found = paragraphs(video).into_iter().filter(|(_, said)| said == text);
    found.map(|(place, _)| place).min_by_key(|place| {
        (video.chapters[place.chapter].id != chapter, place.number.abs_diff(number))
    })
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
fn push_span(spans: &mut Vec<ChangeSpan>, text: &str, change: Option<SpanChange>) {
    if text.is_empty() {
        return;
    }
    if let Some(last) = spans.last_mut()
        && last.change == change
    {
        last.text.push_str(text);
        return;
    }
    spans.push(ChangeSpan { text: text.to_string(), change });
}

/// The spans of `before` and `after`: a longest common subsequence of words.
fn word_spans(before: &str, after: &str) -> Vec<ChangeSpan> {
    let old = words_of(before);
    let new = words_of(after);
    let diff = similar::TextDiff::from_slices(&old, &new);
    let mut spans = Vec::new();
    for change in diff.iter_all_changes() {
        match change.tag() {
            similar::ChangeTag::Equal => push_span(&mut spans, change.value(), None),
            similar::ChangeTag::Delete => {
                push_span(&mut spans, change.value(), Some(SpanChange::Removed))
            }
            similar::ChangeTag::Insert => {
                push_span(&mut spans, change.value(), Some(SpanChange::Added))
            }
        }
    }
    spans
}

/// The words of a paragraph that one side has, or that the two sides have (`None`).
fn plain_spans(text: &str, change: Option<SpanChange>) -> Vec<ChangeSpan> {
    let mut spans = Vec::new();
    push_span(&mut spans, text, change);
    spans
}

/// One paragraph that has one state for all its words.
fn whole_paragraph(paragraph: &Paragraph, state: ChangeState) -> ParagraphDiff {
    let change = (state == ChangeState::Removed).then_some(SpanChange::Removed);
    let text = plain_spans(&paragraph.text, change);
    ParagraphDiff { state, seconds: paragraph.seconds, text }
}

/// The paragraphs of a chapter that is new, removed, or whose narration did not change.
fn whole_paragraphs(paragraphs: &[Paragraph], state: ChangeState) -> Vec<ParagraphDiff> {
    paragraphs.iter().map(|paragraph| whole_paragraph(paragraph, state)).collect()
}

/// The paragraphs of a changed narration: the same, the changed words, a new paragraph or a
/// removed paragraph.
fn changed_paragraphs(before: &[Paragraph], after: &[Paragraph]) -> Vec<ParagraphDiff> {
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
            paragraphs.push(ParagraphDiff {
                state: ChangeState::Changed,
                seconds: new.seconds,
                text: word_spans(&old.text, &new.text),
            });
            at += 2;
            continue;
        }
        paragraphs.push(match tag {
            similar::ChangeTag::Equal => whole_paragraph(&after[new_at], ChangeState::Same),
            similar::ChangeTag::Delete => whole_paragraph(&before[old_at], ChangeState::Removed),
            similar::ChangeTag::Insert => whole_paragraph(&after[new_at], ChangeState::New),
        });
        at += 1;
    }
    paragraphs
}

/// The paragraph of `head` in the place of the paragraph `place` of `base`: the one that the diff pairs with it.
/// `None`: the diff has it as removed.
#[must_use]
pub fn paragraph_instead(
    base: &SnapshotVideo,
    place: Place,
    head: &SnapshotVideo,
) -> Option<(Place, String)> {
    let old = &base.chapters[place.chapter];
    let chapter = head.chapters.iter().position(|one| one.id == old.id)?;
    let after = paragraphs_of(&head.chapters[chapter].items);
    let (mut olds, mut news) = (0, 0);
    let states = changed_paragraphs(&paragraphs_of(&old.items), &after);
    let state = states.into_iter().map(|paragraph| paragraph.state).find(|state| {
        olds += usize::from(*state != ChangeState::New);
        news += usize::from(*state != ChangeState::Removed);
        olds == place.number
    })?;
    if state == ChangeState::Removed {
        return None;
    }
    let Paragraph { seconds, text } = after.into_iter().nth(news - 1)?;
    Some((Place { chapter, number: news, seconds }, text))
}

/// True when the narration of `before` and `after` differs.
fn narration_changed(before: &[SnapshotItem], after: &[SnapshotItem]) -> bool {
    let old = paragraphs_of(before);
    let new = paragraphs_of(after);
    old.iter()
        .map(|paragraph| paragraph.text.as_str())
        .ne(new.iter().map(|paragraph| paragraph.text.as_str()))
}

/// One chapter that is in the head snapshot only, or in the base snapshot only.
fn whole_chapter(chapter: &SnapshotChapter, state: ChangeState) -> ChapterDiff {
    ChapterDiff {
        id: chapter.id.clone(),
        state,
        seconds: chapter.seconds,
        narration: false,
        picture: false,
        paragraphs: whole_paragraphs(&paragraphs_of(&chapter.items), state),
    }
}

/// One chapter of the diff of `base` to `head`, when the version of aula is `version_changed`.
fn chapter_diff(
    base: &SnapshotChapter,
    head: &SnapshotChapter,
    version_changed: bool,
) -> ChapterDiff {
    let changed = version_changed || base.fingerprint != head.fingerprint;
    let narration = changed && narration_changed(&base.items, &head.items);
    let paragraphs = if narration {
        changed_paragraphs(&paragraphs_of(&base.items), &paragraphs_of(&head.items))
    } else if changed {
        whole_paragraphs(&paragraphs_of(&head.items), ChangeState::Same)
    } else {
        Vec::new()
    };
    ChapterDiff {
        id: head.id.clone(),
        state: if changed { ChangeState::Changed } else { ChangeState::Same },
        seconds: head.seconds,
        narration,
        picture: changed && base.picture != head.picture,
        paragraphs,
    }
}

/// One video that is in both snapshots.
fn video_diff(base: &SnapshotVideo, head: &SnapshotVideo, version_changed: bool) -> VideoDiff {
    let head_changed = base.head != head.head;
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
            chapters.push(whole_chapter(chapter, ChangeState::New));
        }
        if base.chapters.get(index).is_none_or(|old| old.id != chapter.id) {
            all_same = false;
        }
    }
    for (index, chapter) in base.chapters.iter().enumerate() {
        if !seen[index] {
            all_same = false;
            chapters.push(whole_chapter(chapter, ChangeState::Removed));
        }
    }
    let same = !version_changed && !head_changed && all_same;
    VideoDiff {
        id: head.id.clone(),
        state: if same { ChangeState::Same } else { ChangeState::Changed },
        head: head_changed,
        whole: !same && (version_changed || !has_same),
        chapters,
    }
}

/// One video that is new or removed: its chapters in the same shape as a changed video.
fn whole_video(video: &SnapshotVideo, state: ChangeState) -> VideoDiff {
    VideoDiff {
        id: video.id.clone(),
        state,
        head: false,
        whole: false,
        chapters: video.chapters.iter().map(|chapter| whole_chapter(chapter, state)).collect(),
    }
}

/// The diff of the snapshots `base` (when given) and `head`.
#[must_use]
pub fn diff_snapshots(base: Option<&Snapshot>, head: &Snapshot) -> SnapshotDiff {
    let aula = base
        .filter(|base| base.aula != head.aula)
        .map(|base| VersionDiff { from: base.aula.clone(), to: head.aula.clone() });
    let version_changed = aula.is_some();
    let mut videos = Vec::new();
    let mut seen = vec![false; base.map_or(0, |base| base.videos.len())];
    for video in &head.videos {
        let old = base.and_then(|base| base.videos.iter().position(|old| old.id == video.id));
        match (base, old) {
            (Some(base), Some(index)) => {
                seen[index] = true;
                videos.push(video_diff(&base.videos[index], video, version_changed));
            }
            _ => videos.push(whole_video(video, ChangeState::New)),
        }
    }
    if let Some(base) = base {
        for (index, video) in base.videos.iter().enumerate() {
            if !seen[index] {
                videos.push(whole_video(video, ChangeState::Removed));
            }
        }
    }
    SnapshotDiff { aula, videos }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One item of a snapshot for the diff tests.
    fn snap_item(kind: &str, text: &str, seconds: f64, timing: Option<&str>) -> serde_json::Value {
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
        serde_json::json!({"id": id, "title": "Title", "head": head, "titleSeconds": 2.5, "chapters": chapters})
    }

    /// A snapshot for the diff tests as JSON text.
    fn snap_text(aula: &str, videos: Vec<serde_json::Value>) -> String {
        serde_json::json!({"aula": aula, "videos": videos}).to_string()
    }

    /// The JSON of `diff_snapshots`.
    fn diff_of(base: Option<&str>, head: &str) -> serde_json::Value {
        let base = base.map(|text| parse_snapshot(text, "base").expect("a snapshot"));
        let head = parse_snapshot(head, "head").expect("a snapshot");
        serde_json::to_value(diff_snapshots(base.as_ref(), &head)).expect("the diff is JSON")
    }

    /// One item line of the snapshot, with a `say`.
    fn say(text: &str) -> serde_json::Value {
        snap_item("say", text, 1.0, None)
    }

    fn paragraph(text: &str, seconds: f64) -> serde_json::Value {
        snap_item("paragraph", text, seconds, None)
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
                        vec![snap_item("say", "A square.", 2.0, None)],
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
        assert_eq!(video["head"], false);
        let chapters = video["chapters"].as_array().expect("chapters");
        assert_eq!(chapters[0]["state"], "same");
        assert_eq!(chapters[0]["paragraphs"], serde_json::json!([]));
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
                        snap_item("show", "the formula", 1.0, Some("25%")),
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
                        snap_item("show", "the formula", 1.0, Some("50%")),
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
        assert_eq!(videos[0]["state"], "same");
        assert_eq!(videos[0]["head"], false);
        assert_eq!(videos[0]["whole"], false);
        assert_eq!(videos[0]["chapters"][0]["state"], "same");
        let head_change = &videos[1];
        assert_eq!(head_change["state"], "changed");
        assert_eq!(head_change["head"], true);
        assert_eq!(head_change["whole"], false);
        let changed = &videos[2];
        assert_eq!(changed["state"], "changed");
        assert_eq!(changed["head"], false);
        assert_eq!(changed["whole"], false);
        assert_eq!(changed["chapters"][0]["state"], "same");
        assert_eq!(changed["chapters"][1]["id"], "b");
        assert_eq!(changed["chapters"][1]["narration"], true);
        let whole = &videos[3];
        assert_eq!(whole["state"], "changed");
        assert_eq!(whole["head"], false);
        assert_eq!(whole["whole"], true);
        let order = &videos[4];
        assert_eq!(order["state"], "changed");
        assert_eq!(order["head"], false);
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
        assert_eq!(video["head"], false);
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
    fn a_paragraph_is_found_by_its_text() {
        let chapter = |id: &str, texts: &[&str]| {
            let texts = texts.iter().flat_map(|text| [paragraph("Plan", 3.0), say(text)]);
            snap_chapter(id, "fp", "pic", texts.collect())
        };
        let video = |chapters| {
            let text = snap_text("0.38.0", vec![snap_video("v", "h", chapters)]);
            parse_snapshot(&text, "head").expect("a snapshot").videos.remove(0)
        };
        let v = video(vec![
            chapter("a", &["Same.", "One.", "Two."]),
            chapter("b", &["Same.", "Other.", "Same.", "Other.", "Same."]),
        ]);
        assert_eq!(paragraph_at(&v, "a", 2).as_deref(), Some("One."));
        for (chapter, number) in [("a", 0), ("a", 4), ("none", 1)] {
            assert_eq!(paragraph_at(&v, chapter, number), None);
        }
        let find = |chapter, number, text| {
            find_paragraph(&v, chapter, number, text).map(|place| (place.chapter, place.number))
        };
        // The number changed.
        assert_eq!(find("a", 9, "Two."), Some((0, 3)));
        // The same chapter wins, also when another chapter has a closer number.
        assert_eq!(find("a", 3, "Same."), Some((0, 1)));
        // The closest number wins, then the first one.
        assert_eq!(find("b", 6, "Same."), Some((1, 5)));
        assert_eq!(find("b", 2, "Same."), Some((1, 1)));
        // The chapter has another id, or the paragraph moved to another chapter.
        assert_eq!(find("gone", 4, "Same."), Some((1, 3)));
        assert_eq!(find("b", 1, "One."), Some((0, 2)));
        // The words changed.
        assert_eq!(find("a", 2, "One"), None);
    }

    #[test]
    fn a_malformed_snapshot_is_a_wrong_argument() {
        let bad_json = "{";
        let no_videos = r#"{"aula":"0.38.0"}"#;
        let no_aula = r#"{"videos":[]}"#;
        let bad_video =
            r#"{"aula":"0.38.0","videos":[{"id":"v","title":"T","head":4,"chapters":[]}]}"#;
        let bad_chapter = r#"{"aula":"0.38.0","videos":[{"id":"v","title":"T","head":"h","chapters":[{"id":"a","heading":"H","fingerprint":"f","picture":"p","items":[{"kind":"say","text":"A.","seconds":"x"}]}]}]}"#;
        for text in [bad_json, no_videos, no_aula, bad_video, bad_chapter] {
            let error = parse_snapshot(text, "head").expect_err("a bad snapshot fails");
            assert_eq!(error.code.as_deref(), Some("wrong-argument"));
            assert!(
                error.hint.as_deref().is_some_and(|hint| hint.contains("aula check --snapshot"))
            );
        }
    }
}
