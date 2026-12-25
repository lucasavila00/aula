//! Makes a build: the site with the build runner (`crates/aula-cloud-build`), what the store keeps of
//! it, and its audio.

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;
use std::{fs, io};

use aula_cloud_build::{Commit, Event, Failure, Say, Site, State, build, mix};
use aula_contract::{
    BuildBuilt, BuildVideo, BuildWarning, MIX_FOLDER, MissingSpeech, SPEECH_FOLDER,
};
use aula_diagnostic::plural;
use sha2::{Digest as _, Sha256};
use tokio::task::spawn_blocking;

use crate::builds::Order;
use crate::files::Files;
use crate::server::Server;
use crate::steps::Steps;
use crate::stored::{Audio, End, Said};
use crate::{players, sites, speech, starts};

/// The time between two looks at the speech that `aula narrate` made.
const KEEP: Duration = Duration::from_secs(1);

/// Makes the build of `order`. Everything that its players ask for is in the store when it passes.
/// `warnings` gets the warnings of its check.
pub async fn make(
    server: &Arc<Server>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<BuildWarning>,
) -> Result<End, Failure> {
    let work = server.files.work()?;
    let git = server.repositories.command(order.project.repository());
    let git = git.ok_or_else(|| stopped("the project has no git repository on the server"))?;
    let repository = server.repositories.read(order.project.repository())?;
    let commit = repository.map(|repository| repository.commit(&order.commit)).transpose()?;
    let message = commit.flatten().map(|commit| commit.message).unwrap_or_default();
    let subject = message.lines().next().unwrap_or_default();
    let commit = Commit { git, id: order.commit.as_str(), subject };
    steps.close();
    let report = build(&server.install, commit, work.path(), |event| match event {
        Event::Started(step) => steps.say(step.name()),
        Event::Line(line) => steps.log.line(line),
    });
    let report = report.await;
    steps.add(&report.steps);
    *warnings = report.warnings;
    let site = report.result?;
    speech::check(&site.metadata, &server.settings.language).map_err(failed)?;
    let speech = site.speech()?;

    steps.next("store");
    players::store(server, &site.metadata.aula, &mut |line| steps.log.line(line))
        .await
        .map_err(|failure| within("the player", failure))?;
    let id = sites::id(order.id().key());
    {
        let (files, id) = (server.files.clone(), id.clone());
        let (folder, metadata) = (site.folder.clone(), site.metadata.clone());
        let stills = format!("stills/{}", order.project.key());
        let kept = spawn_blocking(move || store(&files, &id, &folder, metadata, &stills));
        for line in kept.await.map_err(stopped)?? {
            steps.log.line(&line);
        }
    }

    steps.next("narration");
    let count = speech.len();
    let missing: Vec<_> =
        speech.into_iter().filter(|one| !server.files.has(&speech_file(&one.hash))).collect();
    let new = missing.len();
    steps.log.line(&format!(
        "{}: {new} to make, {} on the server",
        plural(count, "sentence", "sentences"),
        count - new
    ));
    if !missing.is_empty() {
        narrate(server, &site, &missing, &mut |line| steps.log.line(line)).await?;
    }

    steps.next("aula mix");
    let files = server.files.clone();
    let stored = move |name: &str| {
        files.read(&speech_file(name))?.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))
    };
    let mixed =
        mix(&server.install, &site, stored, &mut |line| steps.log.line(line)).await.result?;
    let (files, metadata) = (server.files.clone(), site.metadata);
    let said = spawn_blocking(move || -> io::Result<_> {
        starts::check(&metadata.snapshot, &mixed)?;
        for name in mixed.videos.values().flat_map(|mix| &mix.files) {
            files.write(&mix_file(name), &fs::read(mixed.folder.join(name))?)?;
        }
        let mut mixes = mixed.videos;
        let audio = metadata.videos.iter().filter_map(|BuildVideo { id, narrator, .. }| {
            let audio = Audio { narrator: narrator.clone(), mix: mixes.remove(id)? };
            Some((id.clone(), audio))
        });
        let audio = audio.collect();
        let videos = metadata.videos.into_iter().map(|video| video.id).collect();
        Ok((videos, Said { audio, snapshot: metadata.snapshot }))
    });
    let (videos, said) = said.await.map_err(stopped)??;
    Ok(End::Passed { site: id, videos, said })
}

/// The key of the speech `name` of a sentence.
pub fn speech_file(name: &str) -> String {
    format!("{SPEECH_FOLDER}{name}")
}

/// The key of the file `name` of `aula mix`.
pub fn mix_file(name: &str) -> String {
    format!("{MIX_FOLDER}{name}")
}

/// Keeps the pictures and the site of a build. It gives the lines of the log, and blocks its thread.
fn store(
    files: &Files,
    id: &str,
    folder: &Path,
    mut metadata: BuildBuilt,
    stills: &str,
) -> Result<[String; 2], Failure> {
    let (mut count, mut bytes) = (0, 0);
    for video in &mut metadata.videos {
        // `build` refuses a site that has a video with no thumbnail.
        let Some(thumbnail) = &mut video.thumbnail else { continue };
        let png = fs::read(&*thumbnail)?;
        let hash = format!("{:x}", Sha256::digest(&png));
        let name = format!("{}-{}.png", video.id, &hash[..8]);
        files.write(&format!("{stills}/{name}"), &png)?;
        *thumbnail = name;
        count += 1;
        bytes += png.len() as u64;
    }
    let thumbnails =
        format!("the thumbnails: {}, {}", plural(count, "file", "files"), size_text(bytes));
    Ok([thumbnails, sites::store(files, id, folder, metadata)?])
}

/// A size as people read it: `640 kB`, `12.3 MB`.
pub fn size_text(bytes: u64) -> String {
    if bytes < 1_000_000 {
        return format!("{} kB", bytes.div_ceil(1000));
    }
    let tenths = bytes / 100_000;
    format!("{}.{} MB", tenths / 10, tenths % 10)
}

/// Makes the speech `missing`, and keeps each one when it is made.
async fn narrate(
    server: &Arc<Server>,
    site: &Site,
    missing: &[MissingSpeech],
    say: Say<'_>,
) -> Result<(), Failure> {
    let folder = server.files.work()?;
    let made = folder.path().to_owned();
    let files = server.files.clone();
    let mut left: Vec<_> = missing.iter().map(|one| one.hash.clone()).collect();
    // The end of the command drops `runs`, and so does a stop of the build, which drops this function. Then the thread
    // looks one more time and removes the folder.
    let (runs, ended) = mpsc::channel::<()>();
    let keeper = spawn_blocking(move || {
        loop {
            let last = ended.recv_timeout(KEEP) == Err(RecvTimeoutError::Disconnected);
            // The next look tries a file again that the store did not take.
            let kept = keep(&files, folder.path(), &mut left);
            if last {
                return kept;
            }
        }
    });
    let spoken = speech::narrate(server, site, missing, &made, say).await;
    drop(runs);
    let kept = keeper.await.map_err(stopped)?;
    spoken?;
    Ok(kept?)
}

/// Keeps each speech of `left` that `folder` has, and takes it out of `left`. It blocks its thread.
fn keep(files: &Files, folder: &Path, left: &mut Vec<String>) -> io::Result<()> {
    let mut kept = Ok(());
    left.retain(|hash| {
        let file = folder.join(hash);
        if kept.is_err() || !file.is_file() {
            return true;
        }
        kept = fs::read(file).and_then(|speech| files.write(&speech_file(hash), &speech));
        kept.is_err()
    });
    kept
}

/// A failure of the repository.
pub fn failed(errors: impl Into<String>) -> Failure {
    Failure { state: State::Failed, errors: errors.into(), printed: false }
}

/// A failure of the server or of its network.
pub fn stopped(error: impl std::fmt::Display) -> Failure {
    Failure {
        state: State::Stopped,
        errors: format!("the build stopped:\n{error}"),
        printed: false,
    }
}

/// `failure` with what failed in its first line.
fn within(what: &str, failure: Failure) -> Failure {
    Failure { errors: format!("{what} failed:\n{}", failure.errors), ..failure }
}
