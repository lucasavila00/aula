//! Makes a build: the site with the build runner (`crates/aula-cloud-build`), what the store keeps of
//! it, and its audio.

use std::path::Path;
use std::sync::Arc;
use std::{fs, io};

use aula_cloud_build::{Commit, Event, Failure, Say, Site, State, Work, build, mix};
use aula_contract::{
    BuildBuilt, BuildVideo, BuildWarning, MIX_FOLDER, MissingSpeech, SPEECH_FOLDER,
};
use aula_diagnostic::plural;
use sha2::{Digest as _, Sha256};

use crate::builds::Order;
use crate::files::Files;
use crate::server::Server;
use crate::steps::Steps;
use crate::stored::{Audio, End, Said};
use crate::{players, sites, speech, starts};

/// Makes the build of `order`. Everything that its players ask for is in the store when it passes.
/// `warnings` gets the warnings of its check. The queue can drop it at any moment: its programs end, and it waits for no
/// file step.
pub async fn make(
    server: &Arc<Server>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<BuildWarning>,
) -> Result<End, Failure> {
    let work = Work::new(server.files.work()?)?;
    let git = server.repositories.command(order.project.repository());
    let git = git.ok_or_else(|| stopped("the project has no git repository on the server"))?;
    let (repositories, project, id) =
        (server.repositories.clone(), order.project.clone(), order.commit.clone());
    let message = work.blocking(move || {
        let repository = repositories.read(project.repository())?;
        let commit = repository.map(|repository| repository.commit(&id)).transpose()?;
        Ok(commit.flatten().map(|commit| commit.message).unwrap_or_default())
    });
    let message = message.await?;
    let subject = message.lines().next().unwrap_or_default();
    let commit = Commit { git, id: order.commit.as_str(), subject };
    steps.close();
    let report = build(&server.install, commit, &work, |event| match event {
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
        let kept = work.blocking(move || store(&files, &id, &folder, metadata, &stills));
        for line in kept.await? {
            steps.log.line(&line);
        }
    }

    steps.next("narration");
    let count = speech.len();
    let files = server.files.clone();
    let missing = work.blocking(move || {
        let missing = speech.into_iter().filter(|one| !files.has(&speech_file(&one.hash)));
        Ok(missing.collect::<Vec<_>>())
    });
    let missing = missing.await?;
    let new = missing.len();
    steps.log.line(&format!(
        "{}: {new} to make, {} on the server",
        plural(count, "sentence", "sentences"),
        count - new
    ));
    if !missing.is_empty() {
        narrate(server, &site, missing, &mut |line| steps.log.line(line)).await?;
    }

    steps.next("aula mix");
    let files = server.files.clone();
    let stored = move |name: &str| {
        files.read(&speech_file(name))?.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))
    };
    let mixed =
        mix(&server.install, &site, stored, &mut |line| steps.log.line(line)).await.result?;
    let (files, metadata) = (server.files.clone(), site.metadata);
    let said = work.blocking(move || {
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
    let (videos, said) = said.await?;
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

/// Makes the speech `missing` and keeps it.
async fn narrate(
    server: &Arc<Server>,
    site: &Site,
    missing: Vec<MissingSpeech>,
    say: Say<'_>,
) -> Result<(), Failure> {
    let folder = speech::narrate(server, site, &missing, say).await?;
    let files = server.files.clone();
    let kept = site.work().blocking(move || {
        for MissingSpeech { hash, .. } in missing {
            files.write(&speech_file(&hash), &fs::read(folder.join(&hash))?)?;
        }
        Ok(())
    });
    kept.await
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
