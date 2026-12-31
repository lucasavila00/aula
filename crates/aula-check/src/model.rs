//! The model of a check. The caller runs the chapters (the order pass, the clock and the timed runs) and gives what each pass
//! gives ([`ChapterFindings`]). This module joins them, keeps each finding one time and only what the command asked for, and
//! writes the finding that no pass makes (`show-open-move`). It counts nothing: `run` counts what the command shows.

use aula_contract::ItemKind;
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::chapters::CheckedPasses;
use aula_narration::script::{Cue, Script};
use aula_narration::unclear::UnclearWord;
use aula_timing::ChapterText;
use aula_timing::FPS;
use aula_timing::text::Move;
use aula_timing::timeline::{self, ChapterTimeline, Timed};

use crate::items::{self, TimelineEntry};
use crate::targets::unique;
use crate::types::{
    ChapterCheck, ChapterFindings, CheckOptions, CheckedChapter, CheckedItem, CheckedVideo, Pace,
    VideoLength, WordNote,
};

impl ChapterFindings {
    /// What the passes of the check of a chapter gave, before its timed run, and the text of the chapter.
    ///
    /// # Errors
    ///
    /// The text is not one of a chapter.
    pub fn of(passes: CheckedPasses) -> serde_json::Result<(Self, Option<ChapterText>)> {
        let CheckedPasses { text, read, rules, order, unspoken, .. } = passes;
        let text = text.map(serde_json::from_value).transpose()?;
        Ok((Self { read, rules, order, timing: vec![], unspoken }, text))
    }
}

/// The findings of a video: `own`, those of its narrator, its fonts and its lexicon, and then those of `script`.
#[must_use]
pub fn video_findings(own: Vec<Diagnostic>, script: &Script) -> Vec<Diagnostic> {
    let title = script.texts.first().into_iter().flatten();
    own.into_iter().chain(script.lexicon.iter().chain(title).cloned()).collect()
}

/// The findings of the passes of one chapter in one list: the order pass (else the read), the
/// rules of the text, the errors of the timed run, the cues with no spoken words, then the
/// warnings of the timed run.
pub(crate) fn joined(f: &ChapterFindings) -> Vec<Diagnostic> {
    let mut out = f.order.clone().unwrap_or_else(|| f.read.clone());
    out.extend(f.rules.iter().cloned());
    out.extend(f.timing.iter().filter(|d| d.is_error()).cloned());
    out.extend(f.unspoken.iter().cloned());
    out.extend(f.timing.iter().filter(|d| !d.is_error()).cloned());
    out
}

/// The open moves of a chapter text: each `show` with no move function.
fn open_moves(text: &ChapterText) -> impl Iterator<Item = &Move> {
    text.paragraphs.iter().flat_map(|p| &p.moves).filter(|m| !m.done)
}

/// The error `show-open-move` of the open move `m`: the picture stands still while the voice speaks.
fn show_open_move(m: &Move) -> Diagnostic {
    Diagnostic::error(format!("show: the move \"{}\" has no animation yet", m.note))
        .code("show-open-move")
        .at(m.place.clone())
        .hint("give the show its move, show`note``25%`((s) => { … }), or make it a hold, show`note``25%`(() => {})")
}

/// The findings of `c` in one list, with a `show-open-move` for each open move when
/// `open_moves_are_errors`.
fn chapter_findings(c: &CheckedChapter, open_moves_are_errors: bool) -> Vec<Diagnostic> {
    let mut out = joined(&c.findings);
    if open_moves_are_errors && let Some(text) = &c.text {
        out.extend(open_moves(text).map(show_open_move));
    }
    out
}

/// The index of the item of `items` that owns a finding at `at`: the last item of its file whose
/// line is at or before its line. A move function is below its `show` line and before the next
/// item, so a finding inside it goes to its move.
pub(crate) fn item_at(items: &[TimelineEntry], at: Option<&Location>) -> Option<usize> {
    let at = at?;
    let mut found = None;
    let mut line = None;
    for (i, item) in items.iter().enumerate() {
        if let Some(place) = &item.place
            && place.file == at.file
            && place.line <= at.line
            && line.is_none_or(|l| place.line >= l)
        {
            found = Some(i);
            line = Some(place.line);
        }
    }
    found
}

/// The name of the still of an item in `preview`: `L0131` for a move, `E0020` for an `embed`.
fn still_name(item: &TimelineEntry) -> Option<String> {
    let line = item.place.as_ref().map_or(0, |p| p.line);
    match item.kind {
        ItemKind::Show | ItemKind::Open => Some(format!("L{line:04}")),
        ItemKind::Embed => Some(format!("E{line:04}")),
        _ => None,
    }
}

/// The model item of a timeline item, with no findings yet.
fn checked_item(item: &TimelineEntry) -> CheckedItem {
    let is_move = matches!(item.kind, ItemKind::Show | ItemKind::Open);
    CheckedItem {
        kind: item.kind,
        line: item.place.as_ref().map_or(0, |p| p.line),
        col: item.place.as_ref().map_or(0, |p| p.col),
        seconds: item.seconds,
        text: item.text.clone(),
        timing: is_move.then(|| item.timing.clone()),
        notes: matches!(item.kind, ItemKind::Paragraph).then(|| item.notes.clone()),
        clip: item.clip.clone(),
        still: still_name(item),
        findings: vec![],
        unclear: vec![],
    }
}

/// The length of a drawn chapter in seconds, on the frame grid of the video.
fn chapter_seconds(drawn: &ChapterTimeline) -> f64 {
    let timed = Timed::Drawn(drawn.clone());
    timeline::video(&[timed], FPS).end.seconds
}

/// The timeline of the whole video on the clock of the player and of `aula export`: the title card,
/// then `chapters`. None for a check of some chapters, or when one of them is not timed.
fn whole_video(chapters: &[CheckedChapter], o: &CheckOptions) -> Option<timeline::Video> {
    if o.scope.is_some() {
        return None;
    }
    let timed = std::iter::once(o.title_timeline.as_ref())
        .chain(chapters.iter().map(|c| c.timeline.as_ref()))
        .map(|t| t.map(|t| Timed::Drawn(t.clone())))
        .collect::<Option<Vec<_>>>()?;
    Some(timeline::video(&timed, FPS))
}

/// True when chapter `index` of the script is in `scope`.
fn in_scope(scope: Option<&[u32]>, index: usize) -> bool {
    scope.is_none_or(|s| s.contains(&(index as u32)))
}

/// `word` with its first letter in lower case.
fn lower_first(word: &str) -> String {
    let mut chars = word.chars();
    chars.next().map_or(String::new(), |c| c.to_lowercase().chain(chars).collect())
}

/// Notes in the order of their first use, one for each key.
#[derive(Default)]
struct Notes(Vec<(String, WordNote)>);

impl Notes {
    fn find(&mut self, key: &str) -> Option<&mut WordNote> {
        self.0.iter_mut().find(|(k, _)| k == key).map(|(_, n)| n)
    }
}

/// The notes of the words of `script` (the cues of each chapter, the title card first) in
/// `scope`: one note for each word, at its first use, in the order of the script. A word with a
/// capital first letter (the start of a sentence) and the same word in lower case are one word,
/// and the note has the form in lower case.
pub fn word_notes(
    script: &[Vec<Cue>],
    scope: Option<&[u32]>,
    unclear: &[Vec<Vec<UnclearWord>>],
) -> Vec<WordNote> {
    let mut notes = Notes::default();
    for (index, cues) in script.iter().enumerate() {
        if !in_scope(scope, index) {
            continue;
        }
        for (i, cue) in cues.iter().enumerate() {
            let words = unclear.get(index).and_then(|c| c.get(i)).map_or(&[][..], Vec::as_slice);
            for UnclearWord { word, kind, reading } in words {
                let lower = lower_first(word);
                let key = format!("{kind:?} {lower}");
                match notes.find(&key) {
                    Some(note) => {
                        note.uses += 1;
                        if *word == lower {
                            note.word = word.clone();
                        }
                    }
                    None => notes.0.push((
                        key,
                        WordNote {
                            word: word.clone(),
                            kind: *kind,
                            reading: reading.clone(),
                            uses: 1,
                            place: cue.place.clone(),
                        },
                    )),
                }
            }
        }
    }
    notes.0.into_iter().map(|(_, n)| n).collect()
}

/// The findings `own` of a video and those of each of its chapters, each one time. One that more than one chapter has, such as
/// the error of a file that they import, is of the video.
fn each_once(
    own: Vec<Diagnostic>,
    chapters: Vec<Vec<Diagnostic>>,
) -> (Vec<Diagnostic>, Vec<Vec<Diagnostic>>) {
    // The number of the chapter is not a part of what is wrong. With no place, it can be another thing in each chapter.
    let same = |a: &Diagnostic, b: &Diagnostic| {
        a.location.is_some()
            && a.location == b.location
            && Diagnostic { chapter: b.chapter, ..a.clone() } == *b
    };
    let has = |list: &[Diagnostic], d: &Diagnostic| list.iter().any(|one| same(one, d));
    let of_video = |at: usize, d: &Diagnostic| {
        let mut others = chapters.iter().enumerate().filter(|(other, _)| *other != at);
        has(&own, d) || others.any(|(_, list)| has(list, d))
    };
    let mut shared = own.clone();
    let mut rest = Vec::with_capacity(chapters.len());
    for (at, list) in chapters.iter().enumerate() {
        let (of_all, of_one): (Vec<_>, Vec<_>) =
            list.iter().cloned().partition(|d| of_video(at, d));
        for d in of_all {
            if !has(&shared, &d) {
                shared.push(Diagnostic { chapter: None, ..d });
            }
        }
        rest.push(unique(of_one.into_iter()));
    }
    (unique(shared.into_iter()), rest)
}

/// The number of the paragraph (1 is the first) of each of `items`.
fn paragraphs_of(items: &[TimelineEntry]) -> Vec<u32> {
    let next = |at: &mut u32, item: &TimelineEntry| {
        *at += u32::from(matches!(item.kind, ItemKind::Paragraph));
        Some(*at)
    };
    items.iter().scan(0, next).collect()
}

/// The model of a check of `chapters` of the video `o`. A chapter with a `part` has the items of those paragraphs. Its errors
/// are all there, because one of them can stop the time of the whole chapter. The warnings and the notes of its other
/// paragraphs are not.
pub fn video_check(chapters: Vec<CheckedChapter>, o: CheckOptions) -> CheckedVideo {
    let notes = word_notes(&o.script, o.scope.as_deref(), &o.unclear);
    let mut own = o.findings.clone();
    own.extend(joined(&o.title_card));
    let found = chapters.iter().map(|c| chapter_findings(c, o.open_moves_are_errors)).collect();
    let (own, found) = each_once(own, found);
    let whole = whole_video(&chapters, &o);
    let mut video = CheckedVideo {
        title: o.title.clone(),
        length: whole
            .as_ref()
            .map(|v| VideoLength { seconds: v.end.seconds, title_card: v.chapters[0].end.seconds }),
        ..CheckedVideo::of_findings(o.local_id.clone(), own)
    };
    // Each chapter, with the timeline items its findings and notes go to.
    let mut built: Vec<(ChapterCheck, Vec<TimelineEntry>, Option<Location>)> = vec![];
    for (i, (c, findings)) in chapters.iter().zip(found).enumerate() {
        let items = c.text.as_ref().map_or(vec![], |text| {
            let drawn = c.timeline.as_ref();
            let starts = drawn.map_or(&[][..], |d| &d.moves);
            items::timeline(drawn.map(|d| &d.narration), text, starts)
        });
        let text = c.text.as_ref();
        let mut chapter = ChapterCheck {
            number: c.number,
            name: c.name.clone(),
            heading: text.map_or(String::new(), |t| t.heading.clone()),
            file: text.and_then(|t| t.place.as_ref()).map_or(String::new(), |p| p.file.clone()),
            metaphor: text.map_or(String::new(), |t| t.metaphor.clone()),
            ambient_motion: c.ambient_motion.clone(),
            start: whole.as_ref().map(|v| v.chapters[i + 1].start.seconds),
            seconds: c.timeline.as_ref().map(chapter_seconds),
            findings: vec![],
            notes: vec![],
            items: items.iter().map(checked_item).collect(),
            pace: c.pace.as_ref().filter(|_| c.part.is_none()).map(Pace::from),
            line: c.part.as_ref().map(|part| part.line),
        };
        let paragraphs = paragraphs_of(&items);
        let asked = |at: usize| {
            c.part.as_ref().is_none_or(|part| part.paragraphs.contains(&paragraphs[at]))
        };
        for d in findings {
            match item_at(&items, d.location.as_ref()) {
                Some(at) if asked(at) => chapter.items[at].findings.push(d),
                Some(_) if !d.is_error() => {}
                _ => chapter.findings.push(d),
            }
        }
        built.push((chapter, items, text.and_then(|t| t.place.clone())));
    }
    for note in notes {
        let owner = note.place.as_ref().and_then(|at| {
            let same = |p: &Location| p.file == at.file && p.line == at.line;
            built.iter_mut().find_map(|(chapter, items, place)| {
                if place.as_ref().is_some_and(same) {
                    return Some(&mut chapter.notes);
                }
                let at = items.iter().position(|r| {
                    matches!(r.kind, ItemKind::Paragraph) && r.place.as_ref().is_some_and(same)
                })?;
                Some(&mut chapter.items[at].unclear)
            })
        });
        match owner {
            Some(list) => list.push(note),
            None => video.notes.push(note),
        }
    }
    for ((mut chapter, items, _), c) in built.into_iter().zip(&chapters) {
        if let Some(part) = &c.part {
            let items = chapter.items.into_iter().zip(paragraphs_of(&items));
            let asked = items.filter(|(_, paragraph)| part.paragraphs.contains(paragraph));
            chapter.items = asked.map(|(item, _)| item).collect();
        }
        video.chapters.push(chapter);
    }
    let whole = chapters.iter().filter(|c| c.part.is_none());
    let paces: Vec<_> = whole.filter_map(|c| c.pace.clone()).collect();
    video.video = (!paces.is_empty()).then(|| Pace::from(&aula_timing::Pace::video(&paces)));
    video
}
