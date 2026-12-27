//! The model of a check. The caller runs the chapters (the order pass, the clock and the timed runs) and gives what each pass
//! gives ([`ChapterFindings`]). This module joins them, counts them and the open moves, and writes the finding that no pass
//! makes (`show-open-move`).

use aula_contract::ItemKind;
use aula_diagnostic::{Diagnostic, Location, Severity};
use aula_narration::chapters::CheckedPasses;
use aula_narration::script::{Cue, Script};
use aula_narration::unclear::UnclearWord;
use aula_script::storyboard::{self, TimelineEntry};
use aula_stage::chapter::FPS;
use aula_stage::text::Move;
use aula_stage::timeline::{self, ChapterTimeline, Timed};
use aula_stage::{ChapterText, Clock};

use crate::types::{
    ChapterCheck, ChapterFindings, CheckOptions, CheckedChapter, CheckedItem, CheckedTimeline,
    CheckedVideo, ItemClip, Pace, VideoLength, WordNote,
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
    let is_error = |d: &&Diagnostic| matches!(d.severity, Severity::Error);
    let mut out = f.order.clone().unwrap_or_else(|| f.read.clone());
    out.extend(f.rules.iter().cloned());
    out.extend(f.timing.iter().filter(is_error).cloned());
    out.extend(f.unspoken.iter().cloned());
    out.extend(f.timing.iter().filter(|d| !is_error(d)).cloned());
    out
}

/// The open moves of a chapter text: each `show` with no move function.
fn open_moves(text: &ChapterText) -> impl Iterator<Item = &Move> {
    text.paragraphs.iter().flat_map(|p| &p.moves).filter(|m| !m.done)
}

/// The error `show-open-move` of the open move `m`: a video has no hold for a move that is not
/// written.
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

/// The number of open moves of chapters with these texts.
fn open_count<'a>(texts: impl Iterator<Item = &'a ChapterText>) -> u32 {
    texts.map(|text| open_moves(text).count() as u32).sum()
}

/// The errors and the warnings of `list`.
fn count(list: &[Diagnostic]) -> (u32, u32) {
    let errors = list.iter().filter(|d| matches!(d.severity, Severity::Error)).count() as u32;
    (errors, list.len() as u32 - errors)
}

/// What `order_check` gives.
pub(crate) struct OrderChecked {
    pub(crate) findings: Vec<Diagnostic>,
    pub(crate) errors: u32,
    pub(crate) warnings: u32,
    pub(crate) open_moves: u32,
}

/// The findings of a check with no model (`aula preview`, whose drawing of a chapter is its `timing`) and their counts:
/// `video`, the title card, then each chapter of `chapters`, each joined as `video_check` joins it.
pub(crate) fn order_check(
    video: Vec<Diagnostic>,
    title_card: ChapterFindings,
    chapters: &[(ChapterFindings, Option<ChapterText>)],
) -> OrderChecked {
    let mut findings = video;
    findings.extend(joined(&title_card));
    for (one, _) in chapters {
        findings.extend(joined(one));
    }
    let (errors, warnings) = count(&findings);
    let open_moves = open_count(chapters.iter().filter_map(|(_, text)| text.as_ref()));
    OrderChecked { findings, errors, warnings, open_moves }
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

/// The place of a note (`file:line`), or None for the title.
pub(crate) fn note_place(note: &WordNote) -> Option<(&str, u32)> {
    let place = note.place.as_deref()?;
    let (file, line) = place.rsplit_once(':')?;
    if file.is_empty() {
        return None;
    }
    let line = if line.is_empty() { 0 } else { line.parse().ok()? };
    Some((file, line))
}

/// The name of the still of an item in `preview`: `L0131` for a move, `E0020` for an `embed`.
fn still_name(item: &TimelineEntry) -> Option<String> {
    let line = item.place.as_ref().map_or(0, |p| p.line);
    match item.kind {
        storyboard::ItemKind::Show | storyboard::ItemKind::Open => Some(format!("L{line:04}")),
        storyboard::ItemKind::Embed => Some(format!("E{line:04}")),
        _ => None,
    }
}

/// The kind of a timeline item, as the JSON gives it.
fn item_kind(kind: storyboard::ItemKind) -> ItemKind {
    match kind {
        storyboard::ItemKind::Paragraph => ItemKind::Paragraph,
        storyboard::ItemKind::Say => ItemKind::Say,
        storyboard::ItemKind::Show => ItemKind::Show,
        storyboard::ItemKind::Open => ItemKind::Open,
        storyboard::ItemKind::Embed => ItemKind::Embed,
    }
}

/// The model item of a timeline item, with no findings yet.
fn checked_item(item: &TimelineEntry) -> CheckedItem {
    let is_move = matches!(item.kind, storyboard::ItemKind::Show | storyboard::ItemKind::Open);
    CheckedItem {
        kind: item_kind(item.kind),
        line: item.place.as_ref().map_or(0, |p| p.line),
        col: item.place.as_ref().map_or(0, |p| p.col),
        seconds: item.seconds,
        text: item.text.clone(),
        timing: is_move.then(|| item.timing.clone()),
        notes: matches!(item.kind, storyboard::ItemKind::Paragraph).then(|| item.notes.clone()),
        clip: item
            .clip
            .as_ref()
            .map(|c| ItemClip { path: c.path.clone(), length: c.length.clone() }),
        still: still_name(item),
        findings: vec![],
        unclear: vec![],
    }
}

/// The items of paragraph `cue` (1 is the first) of `items`: from its paragraph item to the next.
fn paragraph_items(items: &[CheckedItem], cue: u32) -> Vec<CheckedItem> {
    let mut k = 0;
    items
        .iter()
        .filter(|item| {
            if matches!(item.kind, ItemKind::Paragraph) {
                k += 1;
            }
            k == cue
        })
        .cloned()
        .collect()
}

/// The timeline `drawn` for the clock of the video, which gives only the places of the chapters: it has no cues and no clips.
fn timeline_of(drawn: &CheckedTimeline) -> ChapterTimeline {
    ChapterTimeline {
        clock: Clock { rate: drawn.sample_rate, fps: FPS },
        samples: drawn.samples.into(),
        frames: drawn.frames.into(),
        narration: drawn.narration.clone(),
        cues: vec![],
        clips: vec![],
        moves: vec![],
        lights: vec![],
    }
}

/// The length of a drawn chapter in seconds, on the frame grid of the video.
fn chapter_seconds(drawn: &CheckedTimeline) -> f64 {
    let timed = Timed::Drawn(timeline_of(drawn));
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
        .map(|t| t.map(|t| Timed::Drawn(timeline_of(t))))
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

/// `d` as an error.
pub(crate) fn as_error(mut d: Diagnostic) -> Diagnostic {
    d.severity = Severity::Error;
    d
}

/// The model of a check of `chapters` of the video `o`.
pub fn video_check(chapters: Vec<CheckedChapter>, o: CheckOptions) -> CheckedVideo {
    let notes = word_notes(&o.script, o.scope.as_deref(), &o.unclear);
    let mut own = o.findings.clone();
    own.extend(joined(&o.title_card));
    let (mut errors, mut warnings) = count(&own);
    let whole = whole_video(&chapters, &o);
    let mut video = CheckedVideo {
        name: o.name.clone(),
        title: o.title.clone(),
        storyboard: o.storyboard.clone(),
        voice: o.voice.clone(),
        errors: 0,
        warnings: 0,
        open_moves: open_count(chapters.iter().filter_map(|c| c.text.as_ref())),
        findings: own,
        notes: vec![],
        chapters: vec![],
        video: None,
        length: whole
            .as_ref()
            .map(|v| VideoLength { seconds: v.end.seconds, title_card: v.chapters[0].end.seconds }),
    };
    // Each chapter of the targets once, with the timeline items its findings and notes go to.
    let mut built: Vec<(ChapterCheck, Vec<TimelineEntry>, Option<Location>)> = vec![];
    for (i, c) in chapters.iter().enumerate() {
        let items = c.text.as_ref().map_or(vec![], |text| {
            let drawn = c.timeline.as_ref();
            let starts: Vec<i64> =
                drawn.map_or(vec![], |d| d.moves.iter().copied().map(i64::from).collect());
            storyboard::timeline(drawn.map(|d| &d.narration), text, &starts)
        });
        let text = c.text.as_ref();
        let mut chapter = ChapterCheck {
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
            pace: c.pace.clone(),
            line: None,
        };
        let findings = chapter_findings(c, o.open_moves_are_errors);
        let (e, w) = count(&findings);
        errors += e;
        warnings += w;
        for d in findings {
            match item_at(&items, d.location.as_ref()) {
                Some(at) => chapter.items[at].findings.push(d),
                None => chapter.findings.push(d),
            }
        }
        built.push((chapter, items, text.and_then(|t| t.place.clone())));
    }
    for note in notes {
        let owner = note_place(&note).and_then(|(file, line)| {
            built.iter_mut().find_map(|(chapter, items, place)| {
                if place.as_ref().is_some_and(|p| p.file == file && p.line == line) {
                    return Some(&mut chapter.notes);
                }
                let at = items.iter().position(|r| {
                    matches!(r.kind, storyboard::ItemKind::Paragraph)
                        && r.place.as_ref().is_some_and(|p| p.file == file && p.line == line)
                })?;
                Some(&mut chapter.items[at].unclear)
            })
        });
        match owner {
            Some(list) => list.push(note),
            None => video.notes.push(note),
        }
    }
    for target in &o.targets {
        let Some((chapter, _, _)) = built.get(target.chapter as usize) else { continue };
        match (target.line, target.cue, &chapters[target.chapter as usize].text) {
            (Some(line), Some(cue), Some(_)) => video.chapters.push(ChapterCheck {
                items: paragraph_items(&chapter.items, cue),
                pace: None,
                line: Some(line),
                ..chapter.clone()
            }),
            _ => video.chapters.push(chapter.clone()),
        }
    }
    let paces: Vec<aula_stage::Pace> =
        video.chapters.iter().filter_map(|c| c.pace.as_ref()).map(aula_stage::Pace::from).collect();
    video.video = (!paces.is_empty()).then(|| Pace::from(&aula_stage::Pace::video(&paces)));
    video.errors = errors;
    video.warnings = warnings;
    if o.warnings_are_errors {
        video.errors += video.warnings;
        video.warnings = 0;
        video.findings = video.findings.into_iter().map(as_error).collect();
        for chapter in &mut video.chapters {
            chapter.findings =
                std::mem::take(&mut chapter.findings).into_iter().map(as_error).collect();
            for item in &mut chapter.items {
                item.findings =
                    std::mem::take(&mut item.findings).into_iter().map(as_error).collect();
            }
        }
    }
    video
}

/// The findings of the model as one list, in the order of the timeline: the video's, then for
/// each chapter its own and those of its items.
pub(crate) fn findings(v: &CheckedVideo) -> Vec<Diagnostic> {
    let mut out = v.findings.clone();
    for c in &v.chapters {
        out.extend(c.findings.iter().cloned());
        for item in &c.items {
            out.extend(item.findings.iter().cloned());
        }
    }
    out
}

/// The notes of the model as one list, in the order of the timeline.
pub(crate) fn notes(v: &CheckedVideo) -> Vec<&WordNote> {
    let mut out: Vec<&WordNote> = v.notes.iter().collect();
    for c in &v.chapters {
        out.extend(&c.notes);
        for item in &c.items {
            out.extend(&item.unclear);
        }
    }
    out
}
