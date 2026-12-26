//! `host.checks`: the check of a video, from `aula-check`. JavaScript gives the arguments of a function and gets its value
//! as JSON. `Checks` of packages/aula-video/src/check.ts lists the functions.

use aula_check::types::{
    ChapterBytes, CheckOptions, CheckRun, CheckedChapter, CheckedVideo, PreviewCheck,
    PreviewTiming, SnapshotBytes, SnapshotVideo,
};
use aula_check::{model, preview, run, snapshot, text};
use aula_diagnostic::Diagnostic;
use aula_narration::script::Cue;
use aula_narration::unclear::UnclearWord;

use crate::host::{Args, Return, Scope};
use crate::run::string;
use crate::site::{answer, arguments};
use crate::web::{contents, method, throw_type};

/// Makes `host.checks`.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let check = v8::Object::new(scope);
    method(scope, check, "model", video_model);
    method(scope, check, "end", end);
    method(scope, check, "errorJson", error_json);
    method(scope, check, "timelineText", timeline_text);
    method(scope, check, "timelineJson", timeline_json);
    method(scope, check, "wordNotes", word_notes);
    method(scope, check, "previewEnd", preview_end);
    method(scope, check, "snapshot", video_snapshot);
    check
}

/// `model(chapters, options)`: the model of a check of a video.
fn video_model(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (Vec<CheckedChapter>, CheckOptions);
    let Some((chapters, options)) = arguments::<Input>(scope, &args, 2, "checks.model") else {
        return;
    };
    answer(scope, given, &model::video_check(chapters, options));
}

/// `end(run)`: the lines of a check of videos, and whether it passed.
fn end(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some((checked,)) = arguments::<(CheckRun,)>(scope, &args, 1, "checks.end") else { return };
    answer(scope, given, &run::end(checked));
}

/// `errorJson(name, findings)`: the JSON of an error that stops a command.
fn error_json(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let input = arguments::<(String, Vec<Diagnostic>)>(scope, &args, 2, "checks.errorJson");
    let Some((name, findings)) = input else { return };
    given.set(string(scope, &run::check_error_json(&name, findings)).into());
}

/// `timelineText(model)`: what `aula timeline` prints.
fn timeline_text(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let input = arguments::<(CheckedVideo,)>(scope, &args, 1, "checks.timelineText");
    let Some((video,)) = input else { return };
    given.set(string(scope, &text::timeline_text(&video)).into());
}

/// `timelineJson(model)`: what `aula timeline --json` prints.
fn timeline_json(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let input = arguments::<(CheckedVideo,)>(scope, &args, 1, "checks.timelineJson");
    let Some((video,)) = input else { return };
    given.set(string(scope, &run::timeline_json(&video)).into());
}

/// `wordNotes(script, scope, unclear)`: the notes of the words of a script.
fn word_notes(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (Vec<Vec<Cue>>, Option<Vec<u32>>, Vec<Vec<Vec<UnclearWord>>>);
    let input = arguments::<Input>(scope, &args, 3, "checks.wordNotes");
    let Some((script, only, unclear)) = input else { return };
    answer(scope, given, &model::word_notes(&script, only.as_deref(), &unclear));
}

/// `previewEnd(checked, timing, written, thumbnail, notes)`: the last lines of a preview, and whether it passed.
fn preview_end(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (PreviewCheck, Vec<PreviewTiming>, Vec<String>, Option<String>, u32);
    let input = arguments::<Input>(scope, &args, 5, "checks.previewEnd");
    let Some((checked, timing, written, thumbnail, notes)) = input else { return };
    answer(scope, given, &preview::preview_end(checked, timing, written, thumbnail, notes));
}

/// `snapshot(aula, videos, bytes)`: the JSON of a snapshot. `bytes` has the arrays of each video: the scenes of its title card
/// and of its thumbnail, then, for each chapter, its scene and the files that it shows.
fn video_snapshot<'s>(scope: Scope<'_, 's, '_>, args: Args<'s>, mut given: Return<'_>) {
    let input = arguments::<(String, Vec<SnapshotVideo>)>(scope, &args, 2, "checks.snapshot");
    let Some((aula, videos)) = input else { return };
    let bytes = each(scope, args.get(2), video_bytes);
    let Some(bytes) = bytes else {
        return throw_type(scope, "checks.snapshot: give the Uint8Arrays of each video");
    };
    let videos: Vec<_> = videos.into_iter().zip(bytes).collect();
    given.set(string(scope, &snapshot::snapshot(&aula, &videos)).into());
}

/// The bytes of one video of `snapshot`.
fn video_bytes<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    video: v8::Local<'s, v8::Value>,
) -> Option<SnapshotBytes> {
    let parts = each(scope, video, |scope, part| each(scope, part, |_, one| contents(one)))?;
    let mut parts = parts.into_iter();
    let [title_card, thumbnail] = parts.next()?.try_into().ok()?;
    let chapter = |part: Vec<Vec<u8>>| {
        let mut part = part.into_iter();
        Some(ChapterBytes { scene: part.next()?, files: part.collect() })
    };
    Some(SnapshotBytes {
        title_card,
        thumbnail,
        chapters: parts.map(chapter).collect::<Option<_>>()?,
    })
}

/// What `read` makes of each value of the array `list`.
fn each<'s, 'i, T>(
    scope: &mut v8::PinScope<'s, 'i>,
    list: v8::Local<'s, v8::Value>,
    read: impl Fn(&mut v8::PinScope<'s, 'i>, v8::Local<'s, v8::Value>) -> Option<T>,
) -> Option<Vec<T>> {
    let list = v8::Local::<v8::Array>::try_from(list).ok()?;
    (0..list.length())
        .map(|i| {
            let one = list.get_index(scope, i)?;
            read(scope, one)
        })
        .collect()
}
