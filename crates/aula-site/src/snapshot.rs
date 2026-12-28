//! The diff of a video of two builds: what changed from the base to the head, for each chapter, with the narration of
//! each chapter as paragraphs: the old and the new text of each, with the changed words. aula-cloud shows it.

use aula_contract::{
    ChangeSpan, ChangeState, ItemKind, SnapshotChapter, SnapshotItem, SnapshotVideo,
};
#[cfg(test)]
use serde::Serialize;

/// What changed in a video.
#[derive(Debug)]
#[cfg_attr(test, derive(Serialize))]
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
#[derive(Debug)]
#[cfg_attr(test, derive(Serialize))]
pub struct ChapterDiff {
    /// Its id.
    pub id: String,
    /// What the change does to it.
    pub state: ChangeState,
    /// Its narration changed. A new or a removed chapter has `false`.
    pub narration: bool,
    /// Its picture changed. A new or a removed chapter has `false`.
    pub picture: bool,
    /// Its narration. An unchanged chapter has none.
    pub paragraphs: Vec<ParagraphDiff>,
}

/// One paragraph of the narration of a chapter in a diff.
#[derive(Debug)]
#[cfg_attr(test, derive(Serialize))]
pub struct ParagraphDiff {
    /// What the change does to it.
    pub state: ChangeState,
    /// Its words in the base. A new paragraph has none.
    pub before: Option<Vec<ChangeSpan>>,
    /// Its words in the head. A removed paragraph has none.
    pub after: Option<Vec<ChangeSpan>>,
}

/// The paragraphs of narration of `items`: the `say` items between two `paragraph` items, joined, are one
/// paragraph. The `show`, `open` and `embed` items are not in the diff.
///
/// The stored starts and the issues have the numbers of this count, and each player counts in the same way: it never
/// changes ("The files of a build" of docs/contracts/build-play.md).
fn paragraphs_of(items: &[SnapshotItem]) -> Vec<String> {
    let mut paragraphs = vec![String::new()];
    for item in items {
        match item.kind {
            ItemKind::Paragraph => paragraphs.push(String::new()),
            ItemKind::Say => {
                let paragraph = paragraphs.last_mut().expect("the list starts with one");
                if !paragraph.is_empty() {
                    paragraph.push(' ');
                }
                paragraph.push_str(item.text.trim());
            }
            ItemKind::Show | ItemKind::Open | ItemKind::Embed => {}
        }
    }
    paragraphs.retain(|paragraph| !paragraph.is_empty());
    paragraphs
}

/// The place of a paragraph in the narration of a video.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    /// The index of its chapter.
    pub chapter: usize,
    /// Its number in the chapter. The first is 1.
    pub number: usize,
}

/// The text of the paragraph `number` of the chapter `chapter`.
#[must_use]
pub fn paragraph_at(video: &SnapshotVideo, chapter: &str, number: usize) -> Option<String> {
    let chapter = video.chapters.iter().find(|one| one.id == chapter)?;
    paragraphs_of(&chapter.items).into_iter().nth(number.checked_sub(1)?)
}

/// The paragraphs of the narration of a video, in order: the place and the text of each.
#[must_use]
pub fn paragraphs(video: &SnapshotVideo) -> Vec<(Place, String)> {
    let mut all = Vec::new();
    for (chapter, one) in video.chapters.iter().enumerate() {
        for (index, text) in paragraphs_of(&one.items).into_iter().enumerate() {
            all.push((Place { chapter, number: index + 1 }, text));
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

/// Join neighbour spans that are both changed, or both not changed.
fn push_span(spans: &mut Vec<ChangeSpan>, text: &str, changed: bool) {
    if let Some(last) = spans.last_mut()
        && last.changed == changed
    {
        last.text.push_str(text);
        return;
    }
    spans.push(ChangeSpan { text: text.to_owned(), changed });
}

/// The spans of `before` and those of `after`: the words out of their longest common subsequence are changed.
fn word_spans(before: &str, after: &str) -> (Vec<ChangeSpan>, Vec<ChangeSpan>) {
    let old = words_of(before);
    let new = words_of(after);
    let diff = similar::TextDiff::from_slices(&old, &new);
    let (mut old, mut new) = (Vec::new(), Vec::new());
    for change in diff.iter_all_changes() {
        match change.tag() {
            similar::ChangeTag::Equal => {
                push_span(&mut old, change.value(), false);
                push_span(&mut new, change.value(), false);
            }
            similar::ChangeTag::Delete => push_span(&mut old, change.value(), true),
            similar::ChangeTag::Insert => push_span(&mut new, change.value(), true),
        }
    }
    (old, new)
}

/// One paragraph whose words did not change, or that only one side has.
fn whole_paragraph(text: &str, state: ChangeState) -> ParagraphDiff {
    let spans = || vec![ChangeSpan { text: text.to_owned(), changed: false }];
    ParagraphDiff {
        state,
        before: (state != ChangeState::New).then(spans),
        after: (state != ChangeState::Removed).then(spans),
    }
}

/// The paragraphs of a chapter that is new, removed, or whose narration did not change.
fn whole_paragraphs(paragraphs: &[String], state: ChangeState) -> Vec<ParagraphDiff> {
    paragraphs.iter().map(|paragraph| whole_paragraph(paragraph, state)).collect()
}

/// The paragraphs of a changed narration: the same, changed, new or removed.
fn changed_paragraphs(before: &[String], after: &[String]) -> Vec<ParagraphDiff> {
    let old: Vec<&str> = before.iter().map(String::as_str).collect();
    let new: Vec<&str> = after.iter().map(String::as_str).collect();
    let diff = similar::TextDiff::from_slices(&old, &new);
    let mut paragraphs = Vec::new();
    // The paragraphs of the block between two that are the same.
    let (mut removed, mut added) = (Vec::new(), Vec::new());
    for change in diff.iter_all_changes() {
        match change.tag() {
            similar::ChangeTag::Delete => removed.push(change.value()),
            similar::ChangeTag::Insert => added.push(change.value()),
            similar::ChangeTag::Equal => {
                paragraphs.append(&mut paired(&removed, &added));
                removed.clear();
                added.clear();
                paragraphs.push(whole_paragraph(change.value(), ChangeState::Same));
            }
        }
    }
    paragraphs.append(&mut paired(&removed, &added));
    paragraphs
}

/// The paragraphs of a block that changed: the first removed one goes with the first added one, the second with the second,
/// and so on. What is left over is removed or new.
fn paired(removed: &[&str], added: &[&str]) -> Vec<ParagraphDiff> {
    let pairs = removed.iter().zip(added).map(|(old, new)| {
        let (before, after) = word_spans(old, new);
        ParagraphDiff { state: ChangeState::Changed, before: Some(before), after: Some(after) }
    });
    let gone = removed.iter().skip(added.len());
    let gone = gone.map(|text| whole_paragraph(text, ChangeState::Removed));
    let more = added.iter().skip(removed.len());
    let more = more.map(|text| whole_paragraph(text, ChangeState::New));
    pairs.chain(gone).chain(more).collect()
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
    Some((Place { chapter, number: news }, after.into_iter().nth(news - 1)?))
}

/// True when the narration of `before` and `after` differs.
fn narration_changed(before: &[SnapshotItem], after: &[SnapshotItem]) -> bool {
    paragraphs_of(before) != paragraphs_of(after)
}

/// One chapter that is in the head snapshot only, or in the base snapshot only.
fn whole_chapter(chapter: &SnapshotChapter, state: ChangeState) -> ChapterDiff {
    ChapterDiff {
        id: chapter.id.clone(),
        state,
        narration: false,
        picture: false,
        paragraphs: whole_paragraphs(&paragraphs_of(&chapter.items), state),
    }
}

/// One chapter of the diff of `base` to `head`.
fn chapter_diff(base: &SnapshotChapter, head: &SnapshotChapter) -> ChapterDiff {
    let changed = base.fingerprint != head.fingerprint;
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
        narration,
        picture: changed && base.picture != head.picture,
        paragraphs,
    }
}

/// What changed in a video that the two builds have. The two are not the same.
#[must_use]
pub fn video_diff(base: &SnapshotVideo, head: &SnapshotVideo) -> VideoDiff {
    let chapters = head.chapters.iter().map(|chapter| {
        let old = base.chapters.iter().find(|old| old.id == chapter.id);
        old.map_or_else(
            || whole_chapter(chapter, ChangeState::New),
            |old| chapter_diff(old, chapter),
        )
    });
    let removed =
        base.chapters.iter().filter(|old| head.chapters.iter().all(|one| one.id != old.id));
    let removed = removed.map(|chapter| whole_chapter(chapter, ChangeState::Removed));
    let chapters: Vec<_> = chapters.chain(removed).collect();
    VideoDiff {
        id: head.id.clone(),
        state: ChangeState::Changed,
        head: base.head != head.head,
        whole: chapters.iter().all(|chapter| chapter.state != ChangeState::Same),
        chapters,
    }
}

/// One video that is new or removed: its chapters in the same shape as a changed video.
#[must_use]
pub fn whole_video(video: &SnapshotVideo, state: ChangeState) -> VideoDiff {
    VideoDiff {
        id: video.id.clone(),
        state,
        head: false,
        whole: false,
        chapters: video.chapters.iter().map(|chapter| whole_chapter(chapter, state)).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One item of a snapshot for the diff tests.
    fn snap_item(kind: &str, text: &str) -> serde_json::Value {
        serde_json::json!({"kind": kind, "text": text})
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
            "items": items
        })
    }

    /// One video of a snapshot for the diff tests.
    fn snap_video(id: &str, head: &str, chapters: Vec<serde_json::Value>) -> serde_json::Value {
        serde_json::json!({"id": id, "title": "Title", "head": head, "chapters": chapters})
    }

    /// The JSON of the diff of two videos.
    fn diff_of(base: &serde_json::Value, head: &serde_json::Value) -> serde_json::Value {
        let video = |json: &serde_json::Value| serde_json::from_value(json.clone()).unwrap();
        serde_json::to_value(video_diff(&video(base), &video(head))).unwrap()
    }

    /// One item line of the snapshot, with a `say`.
    fn say(text: &str) -> serde_json::Value {
        snap_item("say", text)
    }

    fn paragraph(text: &str) -> serde_json::Value {
        snap_item("paragraph", text)
    }

    #[test]
    fn a_diff_gives_each_chapter_state_and_its_narration() {
        let base = snap_video(
            "v",
            "head",
            vec![
                snap_chapter("same", "fp-same", "pic-same", vec![say("A square.")]),
                snap_chapter("changed", "fp-1", "pic-1", vec![say("Interest is a fee.")]),
                snap_chapter("picture", "fp-3", "pic-3", vec![say("A square.")]),
                snap_chapter("removed", "fp-6", "pic-6", vec![say("Gone.")]),
            ],
        );
        let head = snap_video(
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
                snap_chapter("picture", "fp-4", "pic-4", vec![say("A square.")]),
                snap_chapter("new", "fp-5", "pic-5", vec![say("New.")]),
            ],
        );
        let diff = diff_of(&base, &head);
        let video = diff;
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
        let changed = &chapters[1]["paragraphs"][0];
        assert_eq!(marked(&changed["before"]), "Interest is [a] [fee.]");
        assert_eq!(marked(&changed["after"]), "Interest is [the price of] [money.]");
        assert_eq!(chapters[2]["id"], "picture");
        assert_eq!(chapters[2]["narration"], false);
        assert_eq!(chapters[2]["picture"], true);
        assert_eq!(chapters[3]["state"], "new");
        assert_eq!(chapters[4]["state"], "removed");
    }

    #[test]
    fn a_changed_sentence_does_not_set_picture_and_a_changed_scene_does() {
        let base = snap_video(
            "v",
            "head",
            vec![snap_chapter("c", "fp-1", "pic-1", vec![say("A square.")])],
        );
        let spoken = snap_video(
            "v",
            "head",
            vec![snap_chapter("c", "fp-2", "pic-1", vec![say("A circle.")])],
        );
        let pictured = snap_video(
            "v",
            "head",
            vec![snap_chapter("c", "fp-3", "pic-2", vec![say("A square.")])],
        );
        let spoken_diff = diff_of(&base, &spoken);
        assert_eq!(spoken_diff["chapters"][0]["narration"], true);
        assert_eq!(spoken_diff["chapters"][0]["picture"], false);
        let pictured_diff = diff_of(&base, &pictured);
        assert_eq!(pictured_diff["chapters"][0]["narration"], false);
        assert_eq!(pictured_diff["chapters"][0]["picture"], true);
    }

    #[test]
    fn the_say_items_between_two_paragraphs_are_one_paragraph() {
        let base = snap_video(
            "v",
            "head",
            vec![snap_chapter(
                "c",
                "fp-1",
                "pic-1",
                vec![
                    paragraph("Plan one"),
                    say("Hello."),
                    say("World."),
                    snap_item("show", "the formula"),
                    paragraph("Plan two"),
                    say("Next."),
                ],
            )],
        );
        let head = snap_video(
            "v",
            "head",
            vec![snap_chapter(
                "c",
                "fp-2",
                "pic-1",
                vec![
                    paragraph("Plan one"),
                    say("Hello."),
                    say("Earth."),
                    snap_item("show", "the formula"),
                    paragraph("Plan two"),
                    say("Next."),
                ],
            )],
        );
        let chapter = &diff_of(&base, &head)["chapters"][0];
        assert_eq!(chapter["narration"], true);
        assert_eq!(chapter["picture"], false);
        let paragraphs = chapter["paragraphs"].as_array().expect("paragraphs");
        assert_eq!(paragraphs.len(), 2);
        assert_eq!(paragraphs[0]["state"], "changed");
        assert_eq!(marked(&paragraphs[0]["before"]), "Hello. [World.]");
        assert_eq!(marked(&paragraphs[0]["after"]), "Hello. [Earth.]");
        assert_eq!(paragraphs[1]["state"], "same");
        assert_eq!(marked(&paragraphs[1]["after"]), "Next.");
    }

    /// The text of `side` of a paragraph, with its changed words in brackets. "-": it does not have this side.
    fn marked(side: &serde_json::Value) -> String {
        let Some(spans) = side.as_array() else { return "-".to_owned() };
        let spans = spans.iter().map(|span| {
            let text = span["text"].as_str().unwrap();
            if span["changed"] == true { format!("[{text}]") } else { text.to_owned() }
        });
        spans.collect()
    }

    /// A video with one chapter of the paragraphs `texts`.
    fn one_chapter(texts: &[&str]) -> serde_json::Value {
        let items = texts.iter().flat_map(|text| [paragraph("Plan"), say(text)]);
        snap_video("v", "h", vec![snap_chapter("c", &texts.join("|"), "pic", items.collect())])
    }

    #[test]
    fn the_paragraphs_of_a_changed_block_are_compared_in_their_order() {
        let (one, two) = ("The bank keeps a part.", "The rest is a loan.");
        let (one_now, two_now) = ("The bank keeps ten percent.", "The rest is a large loan.");
        let old_one = "The bank keeps [a] [part.]";
        let new_one = "The bank keeps [ten] [percent.]";
        let new_two = "The rest is a [large ]loan.";
        // The paragraphs before and after, then each row with its state, its old text and its new text. Then the number
        // that the second paragraph has after the change.
        let cases: [(&[&str], &[&str], &[[&str; 3]], Option<usize>); 6] = [
            (
                &[one, two],
                &[one_now, two_now],
                &[["changed", old_one, new_one], ["changed", two, new_two]],
                Some(2),
            ),
            (
                &[one, two, "End."],
                &[one_now, two_now, "It comes back.", "End."],
                &[
                    ["changed", old_one, new_one],
                    ["changed", two, new_two],
                    ["new", "-", "It comes back."],
                    ["same", "End.", "End."],
                ],
                Some(2),
            ),
            (
                &[one, two],
                &[one_now],
                &[["changed", old_one, new_one], ["removed", two, "-"]],
                None,
            ),
            (&["A.", two], &["A."], &[["same", "A.", "A."], ["removed", two, "-"]], None),
            (
                &["A.", two],
                &["New.", "A.", two],
                &[["new", "-", "New."], ["same", "A.", "A."], ["same", two, two]],
                Some(3),
            ),
            (
                &["A.", "Keep this. Drop that."],
                &["A.", "Keep this."],
                &[["same", "A.", "A."], ["changed", "Keep this.[ Drop that.]", "Keep this."]],
                Some(2),
            ),
        ];
        for (before, after, rows, second) in cases {
            let (base, head) = (one_chapter(before), one_chapter(after));
            let diff = diff_of(&base, &head);
            let shown = diff["chapters"][0]["paragraphs"].as_array().unwrap().iter().map(|row| {
                [
                    row["state"].as_str().unwrap().to_owned(),
                    marked(&row["before"]),
                    marked(&row["after"]),
                ]
            });
            assert_eq!(shown.collect::<Vec<_>>(), rows);
            // An issue on the second paragraph moves with it.
            let video = |json: serde_json::Value| -> SnapshotVideo {
                serde_json::from_value(json).unwrap()
            };
            let place = Place { chapter: 0, number: 2 };
            let instead = paragraph_instead(&video(base), place, &video(head));
            let expected =
                second.map(|number| (Place { chapter: 0, number }, after[number - 1].to_owned()));
            assert_eq!(instead, expected, "{before:?} {after:?}");
        }
    }

    #[test]
    fn a_diff_says_if_the_head_changed_and_if_no_chapter_is_the_same() {
        let a = || snap_chapter("a", "fp-a", "pic-a", vec![say("A.")]);
        let b = || snap_chapter("b", "fp-b", "pic-b", vec![say("B.")]);
        let base = snap_video("v", "h", vec![a(), b()]);
        let diff = |head: &str, chapters| diff_of(&base, &snap_video("v", head, chapters));
        let states = |diff: &serde_json::Value| {
            let chapters = diff["chapters"].as_array().unwrap().iter();
            chapters
                .map(|chapter| chapter["state"].as_str().unwrap().to_owned())
                .collect::<Vec<_>>()
        };

        let head = diff("h2", vec![a(), b()]);
        assert_eq!([&head["head"], &head["whole"]], [true, false]);
        assert_eq!(states(&head), ["same", "same"]);

        let order = diff("h", vec![b(), a()]);
        assert_eq!([&order["head"], &order["whole"]], [false, false]);
        assert_eq!(order["state"], "changed");

        let whole = diff("h", vec![snap_chapter("a", "fp-a2", "pic-a2", vec![say("A.")])]);
        assert_eq!([&whole["head"], &whole["whole"]], [false, true]);
        assert_eq!(states(&whole), ["changed", "removed"]);
    }

    #[test]
    fn a_paragraph_is_found_by_its_text() {
        let chapter = |id: &str, texts: &[&str]| {
            let texts = texts.iter().flat_map(|text| [paragraph("Plan"), say(text)]);
            snap_chapter(id, "fp", "pic", texts.collect())
        };
        let video = |chapters| -> SnapshotVideo {
            serde_json::from_value(snap_video("v", "h", chapters)).unwrap()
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
}
