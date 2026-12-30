//! `aula music`: the tracks of aula's music, and a file of the mix that each seed picks. It needs no project and runs no
//! JavaScript.

use std::collections::BTreeMap;
use std::path::Path;

use aula_cdn::{hosted_file, pinned_file};
use aula_command::Command;
use aula_contract::PinnedFile;
use aula_diagnostic::Diagnostic;
use aula_music_library::{CREDIT, LICENSE, Track, pick, tracks};
use aula_project_rules::paths::resolve;
use aula_sound::music::MAJOR_107;
use aula_sounds_page::{SoundFile, SoundList};
use aula_timing::SAMPLE_RATE;
use serde::Serialize;

use crate::chapters::Failed;
use crate::checking::{bed_of, music_error, problems};
use crate::hosted::get_all_alone;
use crate::player::write_in;
use crate::sounds::write_page;
use crate::{Files, Host};

/// The seed of a mix when the command names none.
const SEED: &str = "aula";

/// The gain of each file, in decibels: a person hears the music well alone, and no mix is over the largest sample.
const GAIN_DB: f64 = 6.0;

/// The answer of `aula music --json`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Library {
    license: &'static str,
    license_url: String,
    notice_url: String,
    credit: &'static str,
    tracks: Vec<TrackFacts>,
    /// Only with `<out>`.
    #[serde(skip_serializing_if = "Option::is_none")]
    files: Option<Vec<MixFile>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TrackFacts {
    id: &'static str,
    key: &'static str,
    bpm: f64,
    loop_seconds: f64,
    mood: &'static str,
    good_for: &'static str,
    instruments: Vec<InstrumentFacts>,
}

#[derive(Serialize)]
struct InstrumentFacts {
    name: &'static str,
    takes: Vec<TakeFacts>,
}

#[derive(Serialize)]
struct TakeFacts {
    name: String,
    url: String,
    bytes: u32,
    sha256: String,
}

/// A file of `aula music <out>`.
#[derive(Serialize)]
struct MixFile {
    path: String,
    track: &'static str,
    seed: String,
    takes: Vec<String>,
}

/// The URL of `file`.
fn url_of(file: &PinnedFile) -> String {
    hosted_file(file, None).url
}

fn facts(track: &Track) -> TrackFacts {
    let take = |name: &str, at: usize, file: PinnedFile| TakeFacts {
        name: format!("{name}-{at}"),
        url: url_of(&file),
        bytes: file.bytes,
        sha256: file.sha256,
    };
    let instruments = track.instruments.iter().map(|one| {
        let takes = one.takes.iter().map(pinned_file).enumerate();
        InstrumentFacts {
            name: one.name,
            takes: takes.map(|(at, file)| take(one.name, at, file)).collect(),
        }
    });
    TrackFacts {
        id: track.id,
        key: track.key,
        bpm: track.bpm,
        loop_seconds: track.loop_seconds(),
        mood: track.mood,
        good_for: track.good_for,
        instruments: instruments.collect(),
    }
}

/// The text of `aula music`.
fn list(library: &Library) -> String {
    let line = |track: &Track| {
        let Track { id, key, bpm, .. } = track;
        let (seconds, words) = (track.loop_seconds(), track.words());
        format!("{id:<9}  {key}, {bpm} beats a minute, a loop of {seconds} s. {words}")
    };
    let mut lines: Vec<_> = tracks().iter().map(line).collect();
    let Library { license, license_url, notice_url, credit, .. } = library;
    lines.push(format!(
        "
License: {license}, {license_url}
Notice: {notice_url}
Credit: {credit}

Make a sound file of each track, with the mix of a seed: aula music <out> --seed <text>
A video chooses its music with two fields. The default track is {MAJOR_107}.
  the track, in its theme module: music: {{ track: \"minor-94\" }}
  the mix, in aula.json:          \"music\": {{ \"seed\": \"<text>\" }}"
    ));
    lines.join("\n")
}

/// The tracks that `command` names: all of them, or the one of `--track`.
fn wanted(command: &Command) -> Result<Vec<&'static Track>, Diagnostic> {
    let Some(id) = &command.track else { return Ok(tracks().iter().collect()) };
    let track = aula_music_library::track(id).ok_or_else(|| {
        let ids: Vec<_> = tracks().iter().map(|track| track.id).collect();
        Diagnostic::error(format!("--track: the music of aula has no track \"{id}\""))
            .code("track-unknown")
            .hint(format!(
                "give one of the tracks {}. aula music says what each one is",
                ids.join(", ")
            ))
    })?;
    Ok(vec![track])
}

/// `aula music`: the text to print. `page` is the built page of the sounds.
///
/// # Errors
///
/// The library has no such track, a file does not download, or the command cannot write a file.
pub fn music(
    host: &mut dyn Host,
    page: &Path,
    command: &Command,
) -> Result<String, Vec<Diagnostic>> {
    made(host, page, command).map_err(problems)
}

fn made(host: &mut dyn Host, page: &Path, command: &Command) -> Result<String, Failed> {
    let mut library = Library {
        license: LICENSE,
        license_url: aula_music_library::license_url(),
        notice_url: aula_music_library::notice_url(),
        credit: CREDIT,
        tracks: tracks().iter().map(facts).collect(),
        files: None,
    };
    let mut lines = match command.positional.first() {
        None => vec![list(&library)],
        Some(out) => {
            let out = resolve(&host.env().cwd, out);
            let (files, lines) = write_mixes(host, page, Path::new(&out), command)?;
            library.files = Some(files);
            lines
        }
    };
    if command.json {
        let json = serde_json::to_string_pretty(&library);
        lines = vec![json.map_err(|error| Failed::Isolate(error.to_string()))?];
    }
    Ok(lines.join("\n"))
}

/// Writes a file of each track and seed of `command` into `out`, and their page: the files, and the lines to print.
fn write_mixes(
    host: &mut dyn Host,
    page: &Path,
    out: &Path,
    command: &Command,
) -> Result<(Vec<MixFile>, Vec<String>), Failed> {
    let own = [SEED.to_owned()];
    let seeds = if command.seeds.is_empty() { &own[..] } else { &command.seeds };
    let mut mixes = Vec::new();
    for track in wanted(command)? {
        for seed in seeds {
            mixes.push((track, seed, pick(track.id, seed).map_err(music_error)?));
        }
    }
    // Mixes share takes: each file is one time in the list.
    let takes: BTreeMap<_, _> = mixes
        .iter()
        .flat_map(|(_, _, pick)| &pick.files)
        .map(|file| (file.sha256.clone(), hosted_file(file, None)))
        .collect();
    let (hashes, takes): (Vec<_>, Vec<_>) = takes.into_iter().unzip();
    let paths: BTreeMap<_, _> = hashes.into_iter().zip(get_all_alone(host, takes)?).collect();
    let files = host.files();
    let files: &dyn Files = &*files;
    let (mut made, mut lines, mut sounds) = (Vec::new(), Vec::new(), Vec::<SoundFile>::new());
    for (track, seed, pick) in mixes {
        let file = format!("{}/{}.wav", track.id, pick.takes.join("-"));
        let from = format!("seed \"{seed}\"");
        let path = out.join(&file).display().to_string();
        lines.push(format!("{path}  {}, {from}", track.id));
        // Two seeds can pick the same mix: it is one file.
        if let Some(sound) = sounds.iter_mut().find(|sound| sound.file == file) {
            sound.from = sound.from.take().map(|other| format!("{other}, {from}"));
        } else {
            let path_of = |file: PinnedFile| {
                let path = paths[&file.sha256].clone();
                (file, path)
            };
            let stems: Vec<_> = pick.files.into_iter().map(path_of).collect();
            let bed = bed_of(files, track.id, &stems)?;
            let samples = bed.alone(GAIN_DB).into_iter();
            let sound: Vec<_> = samples.map(|one| (one * 32_768.0).round() as i16).collect();
            write_in(files, out, &file, &aula_media::pcm_wav(&sound, SAMPLE_RATE as u32, 1))?;
            sounds.push(SoundFile {
                file,
                name: track.id.to_owned(),
                text: track.words(),
                from: Some(from),
                seconds: track.loop_seconds(),
            });
        }
        made.push(MixFile { path, track: track.id, seed: seed.clone(), takes: pick.takes });
    }
    lines.push(write_page(files, page, out, &SoundList { title: "Music".to_owned(), sounds })?);
    Ok((made, lines))
}
