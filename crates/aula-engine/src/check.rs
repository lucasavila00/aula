//! The model of a check (`aula check`, `aula timeline`): each finding on its item, on its
//! chapter or on the video, the notes of the words whose reading is not clear, the seconds and
//! the pace of each timed chapter, and the counts. Then its texts: the lines of `aula check`, the
//! view of `aula timeline`, and their JSON.
//!
//! The host runs the chapters (the order pass, the clock and the timed runs) and gives what each
//! pass gives (`chapter-findings`); the engine joins them, counts them and the open moves, and
//! writes the findings that no pass makes (`cue-no-spoken`, `show-open-move`).

use sha2::{Digest, Sha256};

use crate::bindings::aula::engine::types::{ChapterText, Move};
use crate::bindings::aula::engine::types::{Diagnostic, Location, Severity};
use crate::bindings::exports::aula::engine::engine::{
    ChapterCheck, ChapterFindings, ChapterSource, CheckEnd, CheckLines, CheckOptions,
    CheckedChapter, CheckedItem, CheckedVideo, CueKind, DrawnTimeline, GuestCheckRun, ItemKind,
    NoteKind, OrderChecked, Pace, PaceStretch, RunVideo, ScriptCue, SnapshotChapter, SnapshotVideo,
    TimelineEntry, UnclearKind, UnclearWord, WordNote,
};
use aula_diagnostic as d;

// --- the findings ---------------------------------------------------------------------------

/// The findings of the passes of one chapter in one list: the order pass (else the read), the
/// rules of the text, the errors of the timed run, the cues with no spoken words, then the
/// warnings of the timed run.
fn joined(f: &ChapterFindings) -> Vec<Diagnostic> {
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
    crate::convert::diagnostic(
        &d::Diagnostic::error(format!("show: the move \"{}\" has no animation yet", m.note))
            .code("show-open-move")
            .at(crate::convert::place(&m.place))
            .hint("give the show its move, show`note``25%`((s) => { … }), or make it a hold, show`note``25%`(() => {})"),
    )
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

/// The number of open moves of `chapters`.
fn open_count(chapters: &[CheckedChapter]) -> u32 {
    chapters.iter().filter_map(|c| c.text.as_ref()).map(|t| open_moves(t).count() as u32).sum()
}

/// The errors and the warnings of `list`.
fn count(list: &[Diagnostic]) -> (u32, u32) {
    let errors = list.iter().filter(|d| matches!(d.severity, Severity::Error)).count() as u32;
    (errors, list.len() as u32 - errors)
}

/// The findings of a check with no model (see `order-check` in the WIT).
pub(crate) fn order_check(
    video: Vec<Diagnostic>,
    title_card: ChapterFindings,
    chapters: Vec<CheckedChapter>,
) -> OrderChecked {
    let mut findings = video;
    findings.extend(joined(&title_card));
    for c in &chapters {
        findings.extend(chapter_findings(c, false));
    }
    let (errors, warnings) = count(&findings);
    OrderChecked { findings, errors, warnings, open_moves: open_count(&chapters) }
}

/// The check of the file `path` for `used` (see `check-file` in the WIT).
pub(crate) fn check_file(used: &str, path: &str, found: bool) -> Result<(), Diagnostic> {
    let Some(given) = aula_media::FileUse::named(used) else {
        return Err(crate::convert::err_code(
            format!("no use of a file is named {used}"),
            None,
            "fault",
        ));
    };
    let (what, taken, path) = (given.what(), given.takes(path), quoted(path));
    if !taken {
        let message = format!("{used}: {path} is not {what}");
        return Err(crate::convert::err_code(
            message,
            Some(&format!("give {used} {what}")),
            "asset-kind",
        ));
    }
    if !found {
        let hint = "add the file, or correct the path of its import";
        return Err(crate::convert::err_code(
            format!("{used}: no file {path}"),
            Some(hint),
            "asset-missing",
        ));
    }
    Ok(())
}

/// The location of a script cue's `place` (`file:line`), when it has one.
fn cue_location(place: Option<&str>) -> Option<d::Location> {
    let (file, line) = place?.rsplit_once(':')?;
    if file.is_empty() {
        return None;
    }
    let line = if line.is_empty() { 0 } else { line.parse().ok()? };
    Some(d::Location::new(file, line, 0))
}

/// The error `cue-no-spoken` of `cue` of chapter `chapter` (see the WIT).
pub(crate) fn cue_no_spoken(cue: &ScriptCue, chapter: u32) -> Diagnostic {
    let kind = match cue.kind {
        CueKind::Title => "title",
        CueKind::Heading => "heading",
        CueKind::Paragraph => "paragraph",
    };
    crate::convert::diagnostic(
        &d::Diagnostic::error(format!(
            "cannot narrate {kind} in chapter {chapter}: {} has no spoken words",
            quoted(&cue.text)
        ))
        .code("cue-no-spoken")
        .at_opt(cue_location(cue.place.as_deref()))
        .hint(format!("give the {kind} words that the narrator can say")),
    )
}

// --- the model ------------------------------------------------------------------------------

/// The index of the item of `items` that owns a finding at `at`: the last item of its file whose
/// line is at or before its line. A move function is below its `show` line and before the next
/// item, so a finding inside it goes to its move.
fn item_at(items: &[TimelineEntry], at: Option<&Location>) -> Option<usize> {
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
fn note_place(note: &WordNote) -> Option<(&str, u32)> {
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

/// The length of a drawn chapter in seconds, on the frame grid of the video.
fn chapter_seconds(drawn: &DrawnTimeline) -> f64 {
    let timed = crate::convert::timed(ChapterSource::Drawn(drawn.clone()));
    aula_stage::timeline::video(&[timed], aula_stage::chapter::FPS).end.seconds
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
/// and the note has the form in lower case. A language with no data for the word notes
/// gets one `missing-data` note in their place.
fn word_notes(
    language: crate::bindings::aula::engine::types::NarrationLanguage,
    script: &[Vec<ScriptCue>],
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
                let kind = match kind {
                    UnclearKind::Ambiguous => NoteKind::Ambiguous,
                    UnclearKind::Unknown => NoteKind::Unknown,
                };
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
                            kind,
                            reading: reading.clone(),
                            uses: 1,
                            place: cue.place.clone(),
                        },
                    )),
                }
            }
        }
    }
    let mut out = missing_data(language, script, scope);
    out.extend(notes.0.into_iter().map(|(_, n)| n));
    out
}

/// The one `missing-data` note of a language with no data for the word notes: no ambiguous list,
/// and no dictionary for a word to miss. Its `uses` is the cues in the scope, its `place` the
/// first cue.
fn missing_data(
    language: crate::bindings::aula::engine::types::NarrationLanguage,
    script: &[Vec<ScriptCue>],
    scope: Option<&[u32]>,
) -> Vec<WordNote> {
    if crate::lexicon::FrontEnd::of(language.into()).has_word_data() {
        return vec![];
    }
    let cues: Vec<&ScriptCue> = script
        .iter()
        .enumerate()
        .filter(|(index, _)| in_scope(scope, *index))
        .flat_map(|(_, cues)| cues)
        .collect();
    let Some(first) = cues.first() else { return vec![] };
    vec![WordNote {
        word: aula_site::catalog::NarrationLanguage::from(language).tag().to_string(),
        kind: NoteKind::MissingData,
        reading: "no ambiguous list and no dictionary to miss".into(),
        uses: cues.len() as u32,
        place: first.place.clone(),
    }]
}

/// The written word of a spoken word: the word of misaki's inline form (`[word](/phonemes/)`),
/// else the word with no marks around it and no possessive `'s`.
fn written_word(spoken: &str) -> String {
    if let Some(open) = (0..spoken.len()).filter(|&i| spoken.is_char_boundary(i)).find_map(|i| {
        let rest = &spoken[i..];
        let inner = rest.strip_prefix('[')?;
        let close = inner.find(']')?;
        let word = &inner[..close];
        if word.is_empty() || word.chars().any(char::is_whitespace) {
            return None;
        }
        let phonemes = inner[close + 1..].strip_prefix("(/")?;
        let end = phonemes.find('/')?;
        phonemes[end + 1..].starts_with(')').then_some(word)
    }) {
        return open.to_string();
    }
    let word = spoken.trim_start_matches(|c: char| !c.is_alphanumeric());
    let word = word.trim_end_matches(|c: char| !c.is_alphanumeric());
    word.strip_suffix("'s").or_else(|| word.strip_suffix("’s")).unwrap_or(word).to_string()
}

/// The notes of the two readers: one for each word that has a reading (`pronounce` or the
/// project lexicon) for one reader but none for the other, at its first use, naming the
/// reader with no reading.
fn reader_notes(script: &[Vec<ScriptCue>], scope: Option<&[u32]>) -> Vec<WordNote> {
    let mut notes = Notes::default();
    for (index, cues) in script.iter().enumerate() {
        if !in_scope(scope, index) {
            continue;
        }
        for cue in cues {
            for (i, spoken) in cue.words.iter().enumerate() {
                let Some(readers) = cue.readers.get(i) else { continue };
                if readers.is_empty() {
                    continue;
                }
                let word = written_word(spoken);
                for (reader, flag) in [
                    ("phonemes", crate::bindings::aula::engine::types::Readers::PHONEMES),
                    ("text", crate::bindings::aula::engine::types::Readers::TEXT),
                ] {
                    if readers.contains(flag) {
                        continue;
                    }
                    let key = format!("{reader} {word}");
                    match notes.find(&key) {
                        Some(note) => note.uses += 1,
                        None => notes.0.push((
                            key,
                            WordNote {
                                word: word.clone(),
                                kind: NoteKind::Reader,
                                reading: reader.into(),
                                uses: 1,
                                place: cue.place.clone(),
                            },
                        )),
                    }
                }
            }
        }
    }
    notes.0.into_iter().map(|(_, n)| n).collect()
}

/// The notes of the words of `script` (the word notes and the reader notes) in `scope`.
pub(crate) fn check_notes(
    language: crate::bindings::aula::engine::types::NarrationLanguage,
    script: Vec<Vec<ScriptCue>>,
    scope: Option<Vec<u32>>,
    unclear: Vec<Vec<Vec<UnclearWord>>>,
) -> Vec<WordNote> {
    let scope = scope.as_deref();
    let mut notes = word_notes(language, &script, scope, &unclear);
    notes.extend(reader_notes(&script, scope));
    notes
}

/// `d` as an error.
fn as_error(mut d: Diagnostic) -> Diagnostic {
    d.severity = Severity::Error;
    d
}

/// The model of a check of `chapters` (see `video-check` in the WIT).
pub(crate) fn video_check(
    chapters: Vec<CheckedChapter>,
    o: CheckOptions,
) -> Result<CheckedVideo, Diagnostic> {
    let front_end = crate::lexicon::FrontEnd::of(o.language.into());
    let unclear = match &o.unclear {
        Some(lists) => lists.clone(),
        None => o
            .script
            .iter()
            .enumerate()
            .map(|(index, cues)| {
                cues.iter()
                    .map(|cue| {
                        if in_scope(o.scope.as_deref(), index) {
                            crate::text::unclear_words(&cue.words, front_end)
                        } else {
                            Ok(vec![])
                        }
                    })
                    .collect::<Result<Vec<_>, _>>()
            })
            .collect::<Result<Vec<_>, _>>()?,
    };
    let notes = check_notes(o.language, o.script.clone(), o.scope.clone(), unclear.clone());
    let mut own = o.findings.clone();
    own.extend(joined(&o.title_card));
    let (mut errors, mut warnings) = count(&own);
    let mut video = CheckedVideo {
        name: o.name.clone(),
        title: o.title.clone(),
        storyboard: o.storyboard.clone(),
        voice: o.voice.clone(),
        errors: 0,
        warnings: 0,
        open_moves: open_count(&chapters),
        findings: own,
        notes: vec![],
        chapters: vec![],
        video: None,
    };
    // Each chapter of the targets once, with the timeline items its findings and notes go to.
    let mut built: Vec<(ChapterCheck, Vec<TimelineEntry>, Option<Location>)> = vec![];
    for c in &chapters {
        let items = c.text.clone().map_or(vec![], |text| {
            let drawn = c.timeline.as_ref();
            crate::text::timeline(
                drawn.map(|d| d.narration.clone()),
                text,
                drawn.map_or(vec![], |d| d.moves.clone()),
            )
        });
        let text = c.text.as_ref();
        let mut chapter = ChapterCheck {
            name: c.name.clone(),
            heading: text.map_or(String::new(), |t| t.heading.clone()),
            file: text.and_then(|t| t.place.as_ref()).map_or(String::new(), |p| p.file.clone()),
            metaphor: text.map_or(String::new(), |t| t.metaphor.clone()),
            camera: c.camera.clone(),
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
                    matches!(r.kind, ItemKind::Paragraph)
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
    let paces: Vec<aula_stage::Pace> = video
        .chapters
        .iter()
        .filter_map(|c| c.pace.as_ref())
        .map(crate::convert::engine_pace)
        .collect();
    video.video =
        (!paces.is_empty()).then(|| crate::convert::pace_record(&aula_stage::Pace::video(&paces)));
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
    Ok(video)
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
fn notes(v: &CheckedVideo) -> Vec<&WordNote> {
    let mut out: Vec<&WordNote> = v.notes.iter().collect();
    for c in &v.chapters {
        out.extend(&c.notes);
        for item in &c.items {
            out.extend(&item.unclear);
        }
    }
    out
}

// --- the text -------------------------------------------------------------------------------

/// `x` with `digits` decimals, as JavaScript's `toFixed` writes it: a tie goes away from zero.
pub(crate) fn fixed(x: f64, digits: usize) -> String {
    if !x.is_finite() || x.abs() >= 1e21 {
        return js_number(x);
    }
    let a = x.abs();
    let sign = if x < 0.0 { "-" } else { "" };
    let long = format!("{:.*}", digits + 40, a);
    let dot = long.find('.').unwrap_or(long.len());
    let tail = &long[dot + 1 + digits..];
    let tie = tail.starts_with('5') && tail[1..].bytes().all(|b| b == b'0');
    if !tie {
        return format!("{sign}{a:.digits$}");
    }
    // A tie: the decimals up to `digits`, plus one in the last place.
    let mut kept: Vec<u8> = long[..dot + 1 + digits].bytes().filter(|&b| b != b'.').collect();
    let mut i = kept.len();
    loop {
        if i == 0 {
            kept.insert(0, b'1');
            break;
        }
        i -= 1;
        if kept[i] == b'9' {
            kept[i] = b'0';
        } else {
            kept[i] += 1;
            break;
        }
    }
    let digits_text = String::from_utf8(kept).unwrap_or_default();
    let whole = digits_text.len() - digits;
    if digits == 0 {
        format!("{sign}{digits_text}")
    } else {
        format!("{sign}{}.{}", &digits_text[..whole], &digits_text[whole..])
    }
}

/// A number as JavaScript writes it (`String(x)`, `JSON.stringify`).
pub(crate) fn js_number(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x.is_infinite() {
        return if x > 0.0 { "Infinity".into() } else { "-Infinity".into() };
    }
    if x == 0.0 {
        return "0".into();
    }
    let a = x.abs();
    if (1e-6..1e21).contains(&a) {
        return format!("{x}");
    }
    let e = format!("{x:e}");
    match e.split_once('e') {
        Some((m, exp)) if !exp.starts_with('-') => format!("{m}e+{exp}"),
        _ => e,
    }
}

/// A length for a person: `12.4 s`, or `4 min 12 s` from a minute.
pub(crate) fn duration_text(seconds: f64) -> String {
    if seconds < 60.0 {
        return format!("{} s", fixed(seconds, 1));
    }
    let whole = (seconds + 0.5).floor() as u64;
    format!("{} min {} s", whole / 60, whole % 60)
}

/// The fix of a note.
const NOTE_FIX: &str = "give the word its reading with pronounce or in the video lexicon";

/// The last line of `check`, `timeline` and `preview`: the counts of the video.
pub(crate) fn count_line(
    name: &str,
    errors: u32,
    warnings: u32,
    open_moves: u32,
    notes: u32,
) -> String {
    format!("{name}: {errors} errors, {warnings} warnings, {open_moves} open moves, {notes} notes")
}

/// The code of a note: its kind.
fn note_kind_name(kind: NoteKind) -> &'static str {
    match kind {
        NoteKind::Ambiguous => "ambiguous",
        NoteKind::Unknown => "unknown",
        NoteKind::Reader => "reader",
        NoteKind::MissingData => "missing-data",
    }
}

/// The message of a note: the word and why its reading is not clear.
fn note_message(note: &WordNote) -> String {
    let r = &note.reading;
    let why = match note.kind {
        NoteKind::Ambiguous => {
            format!("the context decides its reading, and the lexicon says \"{r}\"")
        }
        NoteKind::Reader => match r.as_str() {
            "text" => "it has no say, so a voice that reads text says it as written".to_string(),
            _ => "it has no phonemes, so a voice that reads phonemes says its say".to_string(),
        },
        NoteKind::MissingData => format!(
            "aula has {r} for {}, so a word whose reading the context decides gets no note here",
            note.word
        ),
        NoteKind::Unknown => format!("no dictionary has it, and eSpeak NG says /{r}/"),
    };
    format!("{}: {why}", quoted(&note.word))
}

/// The line of a note as a finding of the severity `note`.
fn note_text(note: &WordNote) -> String {
    format!("note[{}]: {}", note_kind_name(note.kind), note_message(note))
}

/// The indent of a finding or a note under its item: the column of the text of the items.
const UNDER: &str = "              ";

/// One finding line of a report: its file (when it has one), its place prefix
/// (`line:col`, or `line` for a note), its text, its code and its fix.
struct Entry {
    file: Option<String>,
    prefix: String,
    text: String,
    code: Option<String>,
    fix: Option<String>,
}

/// The prefix of a location: `line:col`, or `line` without a column.
fn location_prefix(at: &Location) -> String {
    if at.col > 0 { format!("{}:{}", at.line, at.col) } else { at.line.to_string() }
}

/// The entry of a diagnostic.
fn diagnostic_entry(d: &Diagnostic) -> Entry {
    let location = d.location.as_ref();
    let file = location.map(|l| l.file.clone()).filter(|file| !file.is_empty());
    let prefix = location.map(location_prefix).unwrap_or_default();
    let severity = match d.severity {
        Severity::Error => "error",
        Severity::Warning => "warning",
    };
    let text = match &d.code {
        Some(code) => format!("{severity}[{code}]: {}", d.message),
        None => format!("{severity}: {}", d.message),
    };
    Entry { file, prefix, text, code: d.code.clone(), fix: d.hint.clone() }
}

/// The entry of a note.
fn note_entry(note: &WordNote) -> Entry {
    let place = note_place(note);
    let file = place.map(|(file, _)| file.to_string());
    let prefix = place.map(|(_, line)| line.to_string()).unwrap_or_default();
    let kind = note_kind_name(note.kind);
    Entry {
        file,
        prefix,
        text: note_text(note),
        code: Some(kind.to_string()),
        fix: Some(NOTE_FIX.to_string()),
    }
}

/// A finding line with its prefix, and with the indent of a file block when it has a file.
fn finding_line(file: Option<&str>, prefix: &str, text: &str) -> String {
    let body = if prefix.is_empty() { text.to_string() } else { format!("{prefix} {text}") };
    if file.is_some() { format!("  {body}") } else { body }
}

/// The lines of `entries`: findings of a file under one line with its path, a fix once below the
/// first finding that has it, and at most 5 lines of each code of the video `video_id` when
/// `cap` (then one line with the rest). The fixes already printed are in `seen_fixes`.
fn render_entries(
    entries: &[Entry],
    video_id: Option<&str>,
    cap: bool,
    seen_fixes: &mut std::collections::HashSet<String>,
) -> Vec<String> {
    let capped = cap && video_id.is_some();
    let mut totals: Vec<(String, usize)> = Vec::new();
    if capped {
        for e in entries {
            if let Some(code) = e.code.as_deref() {
                if let Some((_, count)) = totals.iter_mut().find(|(each, _)| each == code) {
                    *count += 1;
                } else {
                    totals.push((code.to_string(), 1));
                }
            }
        }
    }
    let mut seen_count: Vec<(String, usize)> = Vec::new();
    let mut printable = Vec::with_capacity(entries.len());
    for e in entries {
        if capped && let Some(code) = e.code.as_deref() {
            let count = match seen_count.iter_mut().find(|(each, _)| each == code) {
                Some((_, count)) => {
                    *count += 1;
                    *count
                }
                None => {
                    seen_count.push((code.to_string(), 1));
                    1
                }
            };
            printable.push(count <= 5);
        } else {
            printable.push(true);
        }
    }
    let mut groups: Vec<(Option<String>, Vec<usize>)> = Vec::new();
    for (index, e) in entries.iter().enumerate().filter(|(index, _)| printable[*index]) {
        match groups.iter().position(|(file, _)| file.as_deref() == e.file.as_deref()) {
            Some(at) => groups[at].1.push(index),
            None => groups.push((e.file.clone(), vec![index])),
        }
    }
    let mut out = Vec::new();
    for (file, indexes) in groups {
        if let Some(file) = &file {
            out.push(file.clone());
        }
        for index in indexes {
            let e = &entries[index];
            out.push(finding_line(file.as_deref(), &e.prefix, &e.text));
            if let Some(fix) = &e.fix
                && seen_fixes.insert(fix.clone())
            {
                let base = if file.is_some() { 2 } else { 0 };
                let extra = e.prefix.chars().count() + usize::from(!e.prefix.is_empty());
                out.push(format!("{}fix: {fix}", " ".repeat(base + extra)));
            }
        }
    }
    if capped && let Some(id) = video_id {
        for (code, total) in totals {
            if total > 5 {
                out.push(format!(
                    "… {} more {code}: aula check --video {id} --json gives all",
                    total - 5
                ));
            }
        }
    }
    out
}

/// The entries of a checked video: its findings, then its notes.
fn video_entries(v: &CheckedVideo) -> Vec<Entry> {
    let findings = findings(v);
    let mut entries: Vec<Entry> = findings.iter().map(diagnostic_entry).collect();
    entries.extend(notes(v).into_iter().map(note_entry));
    entries
}

/// The lines of `diagnostics`, with their fixes once each. With `video_id`, at most 5 lines of
/// each code and one line with the rest.
pub(crate) fn render_diagnostics(
    diagnostics: &[Diagnostic],
    video_id: Option<&str>,
    cap: bool,
) -> Vec<String> {
    let entries: Vec<Entry> = diagnostics.iter().map(diagnostic_entry).collect();
    let mut seen_fixes = std::collections::HashSet::new();
    render_entries(&entries, video_id, cap, &mut seen_fixes)
}

/// The text of `diagnostics` as the top-level errors print: one finding per file block, each fix
/// one time.
pub(crate) fn render_diagnostics_text(diagnostics: &[Diagnostic]) -> String {
    let lines = render_diagnostics(diagnostics, None, false);
    if lines.is_empty() { String::new() } else { format!("{}\n", lines.join("\n")) }
}

/// The report of a check run of `videos` (the checked videos, in order), `skipped` drafts and the
/// findings of the series checks. In a run of more than one video, a clean video prints no line
/// and the last line gives the totals. A run that is not clean ends with one `next:` line, unless
/// it is the report of `aula site`.
pub(crate) fn check_report(
    label: &str,
    videos: &[CheckedVideo],
    skipped: u32,
    series: &[Diagnostic],
    site: bool,
) -> String {
    let repository_run = videos.len() + skipped as usize > 1;
    let mut seen_fixes = std::collections::HashSet::new();
    let mut lines: Vec<String> = Vec::new();
    let (mut errors, mut warnings, mut open_moves, mut notes_count) = (0u32, 0u32, 0u32, 0u32);
    let mut first_non_clean: Option<String> = None;
    for v in videos {
        let count = notes(v).len() as u32;
        let clean = v.errors == 0 && v.warnings == 0 && v.open_moves == 0 && count == 0;
        errors += v.errors;
        warnings += v.warnings;
        open_moves += v.open_moves;
        notes_count += count;
        if !clean && first_non_clean.is_none() {
            first_non_clean = Some(v.name.clone());
        }
        if !repository_run || !clean {
            let entries = video_entries(v);
            lines.extend(render_entries(&entries, Some(&v.name), true, &mut seen_fixes));
            lines.push(count_line(&v.name, v.errors, v.warnings, v.open_moves, count));
        }
    }
    if !series.is_empty() {
        let entries: Vec<Entry> = series.iter().map(diagnostic_entry).collect();
        lines.extend(render_entries(&entries, None, false, &mut seen_fixes));
        for d in series {
            match d.severity {
                Severity::Error => errors += 1,
                Severity::Warning => warnings += 1,
            }
        }
        if first_non_clean.is_none() {
            first_non_clean = videos.first().map(|v| v.name.clone());
        }
    }
    if repository_run {
        let mut total = format!(
            "{label}: {} videos, {errors} errors, {warnings} warnings, {open_moves} open moves, {notes_count} notes",
            videos.len()
        );
        if skipped > 0 {
            total.push_str(&format!(", {skipped} draft skipped"));
        }
        lines.push(total);
    }
    let not_clean = errors > 0 || warnings > 0 || open_moves > 0 || notes_count > 0;
    if !site && not_clean {
        let id = first_non_clean
            .or_else(|| videos.first().map(|v| v.name.clone()))
            .unwrap_or_else(|| label.to_string());
        if errors > 0 {
            lines.push(format!(
                "next: fix the first error of each file, then run aula check --video {id}"
            ));
        } else {
            lines.push(format!("next: aula timeline --video {id}"));
        }
    }
    if lines.is_empty() { String::new() } else { format!("{}\n", lines.join("\n")) }
}

/// Adds a fix line below a timeline finding, aligned to the text after its `prefix`, when that
/// fix text was not printed yet.
fn add_fix(
    out: &mut Vec<String>,
    prefix: &str,
    fix: Option<&str>,
    seen_fixes: &mut std::collections::HashSet<String>,
) {
    if let Some(fix) = fix
        && seen_fixes.insert(fix.to_string())
    {
        let extra = prefix.chars().count() + usize::from(!prefix.is_empty());
        out.push(format!("{UNDER}{}fix: {fix}", " ".repeat(extra)));
    }
}

/// The findings and the notes under an item (`item_line`), a chapter or the video.
fn under(
    findings: &[Diagnostic],
    notes: &[WordNote],
    item_line: Option<u32>,
    seen_fixes: &mut std::collections::HashSet<String>,
) -> Vec<String> {
    let mut out = Vec::new();
    for d in findings {
        let prefix = match d.location.as_ref() {
            Some(at) if Some(at.line) != item_line => location_prefix(at),
            _ => String::new(),
        };
        let line = finding_line(None, &prefix, &diagnostic_entry(d).text);
        out.push(format!("{UNDER}{line}"));
        add_fix(&mut out, &prefix, d.hint.as_deref(), seen_fixes);
    }
    for note in notes {
        let prefix = match note_place(note) {
            Some((_, line)) if Some(line) != item_line => line.to_string(),
            _ => String::new(),
        };
        let line = finding_line(None, &prefix, &note_text(note));
        out.push(format!("{UNDER}{line}"));
        add_fix(&mut out, &prefix, Some(NOTE_FIX), seen_fixes);
    }
    out
}

/// The second column of an item: `  12.5s`, or `      -` when the chapter is not timed.
fn seconds_text(seconds: Option<f64>) -> String {
    seconds.map_or("      -".into(), |s| format!("{:>6}s", fixed(s, 1)))
}

/// The lines of one item: its line, its second, its kind and its text, and the notes of a
/// paragraph.
fn item_lines(item: &CheckedItem) -> Vec<String> {
    let head = format!("{:>5} {}", item.line, seconds_text(item.seconds));
    match item.kind {
        ItemKind::Paragraph => std::iter::once(format!("{head} paragraph"))
            .chain(
                item.notes
                    .iter()
                    .flatten()
                    .map(|n| format!("        {}: {}", n.key, n.values.join(", "))),
            )
            .collect(),
        ItemKind::Say => vec![format!("{head}   say  {}", item.text)],
        ItemKind::Embed => {
            let (path, length) =
                item.clip.as_ref().map_or(("", ""), |c| (c.path.as_str(), c.length.as_str()));
            vec![format!("{head}   embed {} ({path}, {length})", item.text)]
        }
        ItemKind::Show | ItemKind::Open => {
            let kind = if matches!(item.kind, ItemKind::Show) { "show" } else { "open" };
            vec![format!(
                "{head}   {kind} {} ({})",
                item.text,
                item.timing.as_deref().unwrap_or("")
            )]
        }
    }
}

/// The view of one chapter: `## name`, its metaphor, its camera mode, the chapter line, the
/// findings and notes of the chapter, and each item with its findings and notes under it. A
/// chapter that did not load has only its `##` line and its findings.
fn chapter_text(c: &ChapterCheck, seen_fixes: &mut std::collections::HashSet<String>) -> String {
    let mut lines = vec![format!("## {}", c.name)];
    let loaded = !c.file.is_empty() || !c.items.is_empty();
    if loaded {
        let length = c.seconds.map_or(String::new(), |s| {
            format!(" ({} s)", fixed((s * 10.0 + 0.5).floor() / 10.0, 1))
        });
        lines.push(format!("Metaphor: {}", c.metaphor));
        lines.push(format!("Camera: {}", c.camera));
        lines.push(format!("{}{length}  {}", c.heading, c.file));
    }
    lines.extend(under(&c.findings, &c.notes, None, seen_fixes));
    if loaded {
        for item in &c.items {
            lines.extend(item_lines(item));
            lines.extend(under(&item.findings, &item.unclear, Some(item.line), seen_fixes));
        }
    }
    format!("{}\n", lines.join("\n"))
}

/// A place of a pace: `  file:line`, or nothing.
fn place_text(place: Option<&Location>) -> String {
    place.map_or(String::new(), |p| format!("  {}:{}", p.file, p.line))
}

fn stretch_text(stretch: Option<&PaceStretch>) -> String {
    stretch.map_or("none".into(), |s| {
        format!("{} s at {} s{}", fixed(s.seconds, 1), fixed(s.at, 1), place_text(s.place.as_ref()))
    })
}

/// The pace report of a chapter or of the video.
fn pace_text(pace: Option<&Pace>) -> String {
    let Some(p) = pace else {
        return "Pace: none (the narrator did not count the words)\n".into();
    };
    let longest = p.longest_paragraph.as_ref().map_or("none".into(), |l| {
        format!("{} words, {} s{}", l.words, fixed(l.seconds, 1), place_text(l.place.as_ref()))
    });
    let shot =
        p.mean_shot.map_or("none".into(), |m| format!("{} s ({} shots)", fixed(m, 1), p.shots));
    let lines = [
        format!(
            "Pace: {} words a minute ({} words in {})",
            fixed(p.words_a_minute, 0),
            p.words,
            duration_text(p.seconds)
        ),
        format!("  Longest paragraph: {longest}"),
        format!("  Silence: {}% ({} s)", fixed(p.silence_share * 100.0, 0), fixed(p.silence, 1)),
        format!("  Longest silence: {}", stretch_text(p.longest_silence.as_ref())),
        format!("  Longest still picture: {}", stretch_text(p.longest_still.as_ref())),
        format!("  Mean shot length: {shot}"),
        format!("  Waits: {} ({} s)", p.waits, fixed(p.wait_seconds, 1)),
    ];
    format!("{}\n", lines.join("\n"))
}

/// `aula timeline`: the storyboard header with the findings and notes of the video, then each
/// chapter with its items, the findings under them, and its pace; then the pace of the video
/// when the video has more than one timed chapter, and the count line. With no timing or with
/// only one paragraph, there is no pace.
pub(crate) fn timeline_text(v: &CheckedVideo) -> String {
    let body = v.storyboard.trim();
    let mut out = if body.is_empty() {
        format!("# {}\n", v.title)
    } else {
        format!("# {}\n\n{body}\n", v.title)
    };
    let mut seen_fixes = std::collections::HashSet::new();
    let head = under(&v.findings, &v.notes, None, &mut seen_fixes);
    if !head.is_empty() {
        out.push_str(&head.join("\n"));
        out.push('\n');
    }
    let has_pace = |c: &ChapterCheck| c.seconds.is_some() && c.line.is_none();
    for c in &v.chapters {
        out.push('\n');
        out.push_str(&chapter_text(c, &mut seen_fixes));
        if has_pace(c) {
            out.push('\n');
            out.push_str(&pace_text(c.pace.as_ref()));
        }
    }
    if v.chapters.iter().filter(|c| has_pace(c)).count() > 1 {
        out.push_str("\n## Pace of the video\n");
        out.push_str(&pace_text(v.video.as_ref()));
    }
    out.push('\n');
    out.push_str(&count_line(&v.name, v.errors, v.warnings, v.open_moves, notes(v).len() as u32));
    out.push('\n');
    out
}

/// The line of a series check before a video starts.
fn check_progress_line(index: u32, total: u32, label: &str) -> String {
    format!("checking {index}/{total} {label}")
}

// --- the result of a check run --------------------------------------------------------------

/// The lines of a step of a check.
fn check_lines(out: Vec<String>, err: Vec<String>) -> CheckLines {
    CheckLines { out, err }
}

/// The synthetic model of a check with no chapters (`aula check --json` of the series checks or
/// of a failure that stopped a video).
fn findings_model(name: &str, findings: Vec<Diagnostic>) -> CheckedVideo {
    let errors = findings.iter().filter(|d| matches!(d.severity, Severity::Error)).count() as u32;
    let warnings = findings.len() as u32 - errors;
    CheckedVideo {
        name: name.to_string(),
        title: String::new(),
        storyboard: String::new(),
        voice: String::new(),
        errors,
        warnings,
        open_moves: 0,
        findings,
        notes: vec![],
        chapters: vec![],
        video: None,
    }
}

/// The JSON object of a check with no chapters and `findings`, without its last newline.
fn findings_json(name: &str, findings: Vec<Diagnostic>) -> String {
    check_json(&findings_model(name, findings)).trim_end().to_string()
}

/// One JSON object with the finding `findings` of the video `name` (`check-error-json`).
pub(crate) fn check_error_json(name: String, findings: Vec<Diagnostic>) -> String {
    findings_json(&name, findings)
}

/// The outcome of one video of a check run.
enum CheckOutcome {
    Pending,
    Checked(Box<CheckedVideo>),
    Failed(Vec<Diagnostic>),
    Skipped,
}

/// The result of a `check-run`: the videos of the run, their outcomes and the exit sense.
struct CheckRun {
    label: String,
    videos: Vec<RunVideo>,
    outcomes: Vec<CheckOutcome>,
    json: bool,
    warnings_are_errors: bool,
    site: bool,
    series_name: String,
    series: Vec<Diagnostic>,
    skipped: u32,
    ok: bool,
}

impl CheckRun {
    fn total(&self) -> u32 {
        self.videos.len() as u32
    }

    fn label(&self, index: u32) -> &str {
        self.videos.get(index as usize).map_or("", |video| video.id.as_str())
    }

    fn started(&self, index: u32) -> CheckLines {
        let err = if self.videos.len() > 1 {
            vec![check_progress_line(index + 1, self.total(), self.label(index))]
        } else {
            vec![]
        };
        check_lines(vec![], err)
    }

    fn checked(&mut self, index: u32, v: CheckedVideo) -> CheckLines {
        if v.errors > 0 {
            self.ok = false;
        }
        if let Some(slot) = self.outcomes.get_mut(index as usize) {
            *slot = CheckOutcome::Checked(Box::new(v));
        }
        check_lines(vec![], vec![])
    }

    fn failed(
        &mut self,
        index: u32,
        findings: Vec<Diagnostic>,
    ) -> Result<CheckLines, Vec<Diagnostic>> {
        if self.videos.len() == 1 {
            return Err(findings);
        }
        let findings: Vec<Diagnostic> = if self.warnings_are_errors {
            findings.into_iter().map(as_error).collect()
        } else {
            findings
        };
        self.ok = false;
        if let Some(slot) = self.outcomes.get_mut(index as usize) {
            *slot = CheckOutcome::Failed(findings);
        }
        Ok(check_lines(vec![], vec![]))
    }

    fn skipped(&mut self, index: u32) -> CheckLines {
        if let Some(slot) = self.outcomes.get_mut(index as usize) {
            *slot = CheckOutcome::Skipped;
        }
        self.skipped += 1;
        check_lines(vec![], vec![])
    }

    fn series(&mut self, name: &str, findings: Vec<Diagnostic>) -> CheckLines {
        if findings.is_empty() {
            return check_lines(vec![], vec![]);
        }
        let findings: Vec<Diagnostic> = if self.warnings_are_errors {
            findings.into_iter().map(as_error).collect()
        } else {
            findings
        };
        if findings.iter().any(|d| matches!(d.severity, Severity::Error)) {
            self.ok = false;
        }
        self.series_name = name.to_string();
        self.series = findings;
        check_lines(vec![], vec![])
    }

    fn thumbnails(&self) -> bool {
        !self.site
    }

    fn ok(&self) -> bool {
        self.ok
    }

    fn end(&mut self) -> CheckEnd {
        let mut videos: Vec<CheckedVideo> = Vec::new();
        let ids: Vec<String> = self.videos.iter().map(|video| video.id.clone()).collect();
        for (index, outcome) in self.outcomes.iter_mut().enumerate() {
            let outcome = std::mem::replace(outcome, CheckOutcome::Pending);
            match outcome {
                CheckOutcome::Checked(v) => videos.push(*v),
                CheckOutcome::Failed(findings) => {
                    videos
                        .push(findings_model(ids.get(index).map_or("", String::as_str), findings));
                }
                CheckOutcome::Skipped | CheckOutcome::Pending => {}
            }
        }
        let out = if self.json {
            let mut lines: Vec<String> =
                videos.iter().map(|v| check_json(v).trim_end().to_string()).collect();
            if !self.series.is_empty() {
                lines.push(findings_json(&self.series_name, self.series.clone()));
            }
            lines
        } else {
            let report = check_report(&self.label, &videos, self.skipped, &self.series, self.site);
            if report.is_empty() {
                vec![]
            } else {
                report.trim_end().split('\n').map(str::to_string).collect()
            }
        };
        CheckEnd { lines: check_lines(out, vec![]), ok: self.ok }
    }
}

/// The `check-run` resource: the result of a check run.
pub(crate) struct CheckRunRes(std::cell::RefCell<CheckRun>);

impl GuestCheckRun for CheckRunRes {
    fn new(
        label: String,
        videos: Vec<RunVideo>,
        json: bool,
        warnings_are_errors: bool,
        site: bool,
    ) -> Self {
        let outcomes = videos.iter().map(|_| CheckOutcome::Pending).collect();
        CheckRunRes(std::cell::RefCell::new(CheckRun {
            label: label.clone(),
            videos,
            outcomes,
            json,
            warnings_are_errors,
            site,
            series_name: label,
            series: vec![],
            skipped: 0,
            ok: true,
        }))
    }

    fn thumbnails(&self) -> bool {
        self.0.borrow().thumbnails()
    }

    fn ok(&self) -> bool {
        self.0.borrow().ok()
    }

    fn started(&self, index: u32) -> CheckLines {
        self.0.borrow().started(index)
    }

    fn checked(&self, index: u32, v: CheckedVideo) -> CheckLines {
        self.0.borrow_mut().checked(index, v)
    }

    fn failed(&self, index: u32, findings: Vec<Diagnostic>) -> Result<CheckLines, Vec<Diagnostic>> {
        self.0.borrow_mut().failed(index, findings)
    }

    fn skipped(&self, index: u32) -> CheckLines {
        self.0.borrow_mut().skipped(index)
    }

    fn series(&self, name: String, findings: Vec<Diagnostic>) -> CheckLines {
        self.0.borrow_mut().series(&name, findings)
    }

    fn end(&self) -> CheckEnd {
        self.0.borrow_mut().end()
    }
}

// --- the JSON -------------------------------------------------------------------------------

/// A JSON value with its keys in order, written as `JSON.stringify(value, null, 2)` writes it.
enum J {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<J>),
    Obj(Vec<(&'static str, J)>),
}

impl J {
    fn write(&self, out: &mut String, depth: usize) {
        let pad = |out: &mut String, depth: usize| {
            out.push('\n');
            out.push_str(&"  ".repeat(depth));
        };
        match self {
            J::Null => out.push_str("null"),
            J::Bool(value) => out.push_str(if *value { "true" } else { "false" }),
            J::Num(x) if x.is_finite() => out.push_str(&js_number(*x)),
            J::Num(_) => out.push_str("null"),
            J::Str(s) => out.push_str(&quoted(s)),
            J::Arr(items) if items.is_empty() => out.push_str("[]"),
            J::Arr(items) => {
                out.push('[');
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    pad(out, depth + 1);
                    item.write(out, depth + 1);
                }
                pad(out, depth);
                out.push(']');
            }
            J::Obj(fields) if fields.is_empty() => out.push_str("{}"),
            J::Obj(fields) => {
                out.push('{');
                for (i, (key, value)) in fields.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    pad(out, depth + 1);
                    out.push_str(&quoted(key));
                    out.push_str(": ");
                    value.write(out, depth + 1);
                }
                pad(out, depth);
                out.push('}');
            }
        }
    }

    fn text(&self) -> String {
        let mut out = String::new();
        self.write(&mut out, 0);
        out.push('\n');
        out
    }
}

/// An object with the fields of `fields` that are there (an optional field that is none is left
/// out, as `JSON.stringify` leaves out `undefined`).
fn obj(fields: Vec<(&'static str, Option<J>)>) -> J {
    J::Obj(fields.into_iter().filter_map(|(k, v)| v.map(|v| (k, v))).collect())
}

fn s(x: &str) -> J {
    J::Str(x.to_string())
}

fn n(x: impl Into<f64>) -> J {
    J::Num(x.into())
}

fn location_json(l: &Location) -> J {
    obj(vec![("file", Some(s(&l.file))), ("line", Some(n(l.line))), ("col", Some(n(l.col)))])
}

fn diagnostic_json(d: &Diagnostic) -> J {
    let severity = match d.severity {
        Severity::Error => "error",
        Severity::Warning => "warning",
    };
    obj(vec![
        ("severity", Some(s(severity))),
        ("code", d.code.as_deref().map(s)),
        ("message", Some(s(&d.message))),
        ("location", d.location.as_ref().map(location_json)),
        ("source", d.source.as_deref().map(s)),
        (
            "stack",
            Some(J::Arr(
                d.stack
                    .iter()
                    .map(|f| {
                        obj(vec![
                            ("function", Some(s(&f.function))),
                            ("location", Some(location_json(&f.location))),
                        ])
                    })
                    .collect(),
            )),
        ),
        ("hint", d.hint.as_deref().map(s)),
        (
            "related",
            Some(J::Arr(
                d.related
                    .iter()
                    .map(|r| {
                        obj(vec![
                            ("label", Some(s(&r.label))),
                            ("location", Some(location_json(&r.location))),
                        ])
                    })
                    .collect(),
            )),
        ),
    ])
}

fn diagnostics_json(list: &[Diagnostic]) -> J {
    J::Arr(list.iter().map(diagnostic_json).collect())
}

fn note_json(note: &WordNote) -> J {
    let kind = match note.kind {
        NoteKind::Ambiguous => "ambiguous",
        NoteKind::Unknown => "unknown",
        NoteKind::Reader => "reader",
        NoteKind::MissingData => "missing-data",
    };
    obj(vec![
        ("word", Some(s(&note.word))),
        ("kind", Some(s(kind))),
        ("reading", Some(s(&note.reading))),
        ("uses", Some(n(note.uses))),
        ("place", Some(note.place.as_deref().map_or(J::Null, s))),
    ])
}

fn notes_json(list: &[WordNote]) -> J {
    J::Arr(list.iter().map(note_json).collect())
}

fn stretch_json(x: &PaceStretch) -> J {
    obj(vec![
        ("seconds", Some(n(x.seconds))),
        ("at", Some(n(x.at))),
        ("place", x.place.as_ref().map(location_json)),
    ])
}

fn pace_json(p: Option<&Pace>) -> J {
    let Some(p) = p else { return J::Null };
    obj(vec![
        ("seconds", Some(n(p.seconds))),
        ("words", Some(n(p.words))),
        ("wordsAMinute", Some(n(p.words_a_minute))),
        ("silence", Some(n(p.silence))),
        ("silenceShare", Some(n(p.silence_share))),
        (
            "longestParagraph",
            p.longest_paragraph.as_ref().map(|l| {
                obj(vec![
                    ("words", Some(n(l.words))),
                    ("seconds", Some(n(l.seconds))),
                    ("place", l.place.as_ref().map(location_json)),
                ])
            }),
        ),
        ("longestSilence", p.longest_silence.as_ref().map(stretch_json)),
        ("longestStill", p.longest_still.as_ref().map(stretch_json)),
        ("shots", Some(n(p.shots))),
        ("shotSeconds", Some(n(p.shot_seconds))),
        ("meanShot", p.mean_shot.map(n)),
        ("waits", Some(n(p.waits))),
        ("waitSeconds", Some(n(p.wait_seconds))),
    ])
}

fn item_json(item: &CheckedItem) -> J {
    let kind = match item.kind {
        ItemKind::Paragraph => "paragraph",
        ItemKind::Say => "say",
        ItemKind::Show => "show",
        ItemKind::Open => "open",
        ItemKind::Embed => "embed",
    };
    obj(vec![
        ("kind", Some(s(kind))),
        ("line", Some(n(item.line))),
        ("col", Some(n(item.col))),
        ("seconds", Some(item.seconds.map_or(J::Null, n))),
        ("text", Some(s(&item.text))),
        ("timing", item.timing.as_deref().map(s)),
        (
            "notes",
            item.notes.as_ref().map(|notes| {
                J::Arr(
                    notes
                        .iter()
                        .map(|note| {
                            J::Arr(vec![
                                s(&note.key),
                                J::Arr(note.values.iter().map(|v| s(v)).collect()),
                            ])
                        })
                        .collect(),
                )
            }),
        ),
        (
            "clip",
            item.clip
                .as_ref()
                .map(|c| obj(vec![("path", Some(s(&c.path))), ("length", Some(s(&c.length)))])),
        ),
        ("still", item.still.as_deref().map(s)),
        ("findings", Some(diagnostics_json(&item.findings))),
        ("unclear", Some(notes_json(&item.unclear))),
    ])
}

fn chapter_json(c: &ChapterCheck) -> J {
    obj(vec![
        ("name", Some(s(&c.name))),
        ("heading", Some(s(&c.heading))),
        ("file", Some(s(&c.file))),
        ("metaphor", Some(s(&c.metaphor))),
        ("camera", Some(s(&c.camera))),
        ("seconds", Some(c.seconds.map_or(J::Null, n))),
        ("findings", Some(diagnostics_json(&c.findings))),
        ("notes", Some(notes_json(&c.notes))),
        ("items", Some(J::Arr(c.items.iter().map(item_json).collect()))),
        ("pace", Some(pace_json(c.pace.as_ref()))),
        ("line", c.line.map(n)),
    ])
}

/// `aula check --json`: the counts, the findings and the notes.
pub(crate) fn check_json(v: &CheckedVideo) -> String {
    obj(vec![
        ("name", Some(s(&v.name))),
        ("errors", Some(n(v.errors))),
        ("warnings", Some(n(v.warnings))),
        ("openMoves", Some(n(v.open_moves))),
        ("findings", Some(diagnostics_json(&findings(v)))),
        ("notes", Some(J::Arr(notes(v).into_iter().map(note_json).collect()))),
    ])
    .text()
}

/// `aula timeline --json`: the model.
pub(crate) fn timeline_json(v: &CheckedVideo) -> String {
    obj(vec![
        ("name", Some(s(&v.name))),
        ("title", Some(s(&v.title))),
        ("storyboard", Some(s(&v.storyboard))),
        ("voice", Some(s(&v.voice))),
        ("errors", Some(n(v.errors))),
        ("warnings", Some(n(v.warnings))),
        ("openMoves", Some(n(v.open_moves))),
        ("findings", Some(diagnostics_json(&v.findings))),
        ("notes", Some(notes_json(&v.notes))),
        ("chapters", Some(J::Arr(v.chapters.iter().map(chapter_json).collect()))),
        ("video", Some(pace_json(v.video.as_ref()))),
    ])
    .text()
}

/// `s` as a JSON string (`JSON.stringify`).
pub(crate) fn quoted(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_default()
}

// --- the snapshot ---------------------------------------------------------------------------

/// `bytes` in lowercase hexadecimal.
fn digest_hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        out.push(char::from(DIGITS[usize::from(byte >> 4)]));
        out.push(char::from(DIGITS[usize::from(byte & 0x0f)]));
    }
    out
}

/// Adds `bytes` to `hash`, with their length so that two lists of parts cannot collide.
fn hash_bytes(hash: &mut Sha256, bytes: &[u8]) {
    hash.update((bytes.len() as u64).to_le_bytes());
    hash.update(bytes);
}

fn hash_str(hash: &mut Sha256, text: &str) {
    hash_bytes(hash, text.as_bytes());
}

fn hash_opt_str(hash: &mut Sha256, text: Option<&str>) {
    match text {
        Some(text) => {
            hash.update([1]);
            hash_str(hash, text);
        }
        None => hash.update([0]),
    }
}

fn hash_u32(hash: &mut Sha256, n: u32) {
    hash.update(n.to_le_bytes());
}

fn hash_f64(hash: &mut Sha256, x: f64) {
    hash.update(x.to_bits().to_le_bytes());
}

fn hash_bool(hash: &mut Sha256, value: bool) {
    hash.update([u8::from(value)]);
}

/// Adds the narration script of a chapter to `hash`: each cue's words and timing, without its
/// source line (`place`).
fn hash_script(hash: &mut Sha256, cues: &[ScriptCue]) {
    hash_u32(hash, cues.len() as u32);
    for cue in cues {
        hash.update([match cue.kind {
            CueKind::Title => 0,
            CueKind::Heading => 1,
            CueKind::Paragraph => 2,
        }]);
        hash_str(hash, &cue.text);
        hash_u32(hash, cue.words.len() as u32);
        for word in &cue.words {
            hash_str(hash, word);
        }
        hash_f64(hash, cue.pause);
        hash_u32(hash, cue.plain.len() as u32);
        for word in &cue.plain {
            hash_str(hash, word);
        }
        hash_u32(hash, cue.readers.len() as u32);
        for readers in &cue.readers {
            hash_bool(
                hash,
                readers.contains(crate::bindings::aula::engine::types::Readers::PHONEMES),
            );
            hash_bool(hash, readers.contains(crate::bindings::aula::engine::types::Readers::TEXT));
        }
        hash_u32(hash, cue.sentences.len() as u32);
        for sentence in &cue.sentences {
            hash_u32(hash, *sentence);
        }
        hash_f64(hash, cue.sentence_pause);
    }
}

/// The fingerprint of a chapter: the SHA-256 of its scene, its narration script and the SHA-256 of
/// each file that it shows (the pictures and the clips).
fn chapter_fingerprint(scene: &[u8], cues: &[ScriptCue], files: &[Vec<u8>]) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"chapter");
    hash_bytes(&mut hash, scene);
    hash_script(&mut hash, cues);
    let mut digests: Vec<[u8; 32]> =
        files.iter().map(|bytes| Sha256::digest(bytes).into()).collect();
    digests.sort_unstable();
    digests.dedup();
    hash_u32(&mut hash, digests.len() as u32);
    for digest in digests {
        hash.update(digest);
    }
    digest_hex(&hash.finalize())
}

/// The head of a video: the SHA-256 of its manifest data (its title, description, narrator and
/// music), the scene of its title card and the scene of its thumbnail.
fn head_fingerprint(v: &SnapshotVideo) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, b"head");
    hash_str(&mut hash, &v.checked.title);
    hash_opt_str(&mut hash, v.description.as_deref());
    hash_str(&mut hash, &v.narrator);
    match &v.music {
        Some(music) => {
            hash.update([1]);
            hash_str(&mut hash, &music.track);
            hash_str(&mut hash, &music.seed);
        }
        None => hash.update([0]),
    }
    hash_bytes(&mut hash, &v.title_card);
    hash_bytes(&mut hash, &v.thumbnail);
    digest_hex(&hash.finalize())
}

/// One item of a snapshot: its kind, second, text and, for a move, its timing. No source line, no
/// finding and no note.
fn snapshot_item_json(item: &CheckedItem) -> J {
    let kind = match item.kind {
        ItemKind::Paragraph => "paragraph",
        ItemKind::Say => "say",
        ItemKind::Show => "show",
        ItemKind::Open => "open",
        ItemKind::Embed => "embed",
    };
    obj(vec![
        ("kind", Some(s(kind))),
        ("seconds", Some(item.seconds.map_or(J::Null, n))),
        ("text", Some(s(&item.text))),
        ("timing", item.timing.as_deref().filter(|timing| !timing.is_empty()).map(s)),
    ])
}

/// One chapter of a snapshot: its id (`name` of the checked chapter), heading, fingerprint and
/// items.
fn snapshot_chapter_json(c: &ChapterCheck, extra: Option<&SnapshotChapter>) -> J {
    let fingerprint = extra.map_or_else(
        || chapter_fingerprint(&[], &[], &[]),
        |extra| chapter_fingerprint(&extra.scene, &extra.script, &extra.files),
    );
    obj(vec![
        ("id", Some(s(&c.name))),
        ("heading", Some(s(&c.heading))),
        ("fingerprint", Some(s(&fingerprint))),
        ("items", Some(J::Arr(c.items.iter().map(snapshot_item_json).collect()))),
    ])
}

/// One video of a snapshot: its id, title, head and chapters.
fn snapshot_video_json(v: &SnapshotVideo) -> J {
    let chapters: Vec<J> = v
        .checked
        .chapters
        .iter()
        .enumerate()
        .map(|(i, c)| snapshot_chapter_json(c, v.chapters.get(i)))
        .collect();
    obj(vec![
        ("id", Some(s(&v.checked.name))),
        ("title", Some(s(&v.checked.title))),
        ("head", Some(s(&head_fingerprint(v)))),
        ("chapters", Some(J::Arr(chapters))),
    ])
}

/// `aula check --snapshot`: the JSON of `videos`, made by aula version `aula`.
pub(crate) fn snapshot(aula: &str, videos: &[SnapshotVideo]) -> String {
    obj(vec![
        ("aula", Some(s(aula))),
        ("videos", Some(J::Arr(videos.iter().map(snapshot_video_json).collect()))),
    ])
    .text()
}

#[cfg(test)]
mod tests;

// --- the diff ------------------------------------------------------------------------------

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
    crate::convert::err_code(
        message,
        Some("give a snapshot file written by `aula check --snapshot`"),
        "wrong-argument",
    )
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
fn chapter_diff(base: &DiffChapter, head: &DiffChapter, version_changed: bool) -> J {
    let changed = version_changed || base.fingerprint != head.fingerprint;
    if !changed {
        return obj(vec![("id", Some(s(&head.id))), ("state", Some(s("same")))]);
    }
    obj(vec![
        ("id", Some(s(&head.id))),
        ("state", Some(s("changed"))),
        ("timeline", Some(item_diff(&base.items, &head.items).map_or(J::Null, |diff| s(&diff)))),
    ])
}

/// One video that is in both snapshots: its state, head, whole and chapters.
fn video_diff(base: &DiffVideo, head: &DiffVideo, version_changed: bool) -> J {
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
            chapters.push(obj(vec![("id", Some(s(&chapter.id))), ("state", Some(s("new")))]));
        }
        if base.chapters.get(index).is_none_or(|old| old.id != chapter.id) {
            all_same = false;
        }
    }
    for (index, chapter) in base.chapters.iter().enumerate() {
        if !seen[index] {
            all_same = false;
            chapters.push(obj(vec![("id", Some(s(&chapter.id))), ("state", Some(s("removed")))]));
        }
    }
    let same = !version_changed && head_state == "same" && all_same;
    let state = if same { "same" } else { "changed" };
    let whole = if state == "changed" { Some(J::Bool(version_changed || !has_same)) } else { None };
    obj(vec![
        ("id", Some(s(&head.id))),
        ("state", Some(s(state))),
        ("whole", whole),
        ("head", Some(s(head_state))),
        ("chapters", Some(J::Arr(chapters))),
    ])
}

/// `aula diff`: the JSON text of the diff of the snapshots `base` (when given) and `head`.
pub(crate) fn diff_snapshots(base: Option<&str>, head: &str) -> Result<String, Diagnostic> {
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
            _ => videos.push(obj(vec![("id", Some(s(&video.id))), ("state", Some(s("new")))])),
        }
    }
    if let Some(base) = &base {
        for (index, video) in base.videos.iter().enumerate() {
            if !seen[index] {
                videos.push(obj(vec![("id", Some(s(&video.id))), ("state", Some(s("removed")))]));
            }
        }
    }
    let aula = if version_changed {
        let base = base.as_ref().map(|base| base.aula.as_str()).unwrap_or("");
        obj(vec![("from", Some(s(base))), ("to", Some(s(&head.aula)))])
    } else {
        J::Null
    };
    Ok(obj(vec![("aula", Some(aula)), ("videos", Some(J::Arr(videos)))]).text())
}
