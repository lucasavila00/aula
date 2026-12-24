//! Makes a build: the site with the build runner (`crates/aula-cloud-build`), what the store keeps of
//! it, and its audio.

use std::path::Path;
use std::sync::Arc;
use std::{fs, io};

use aula_cloud_build::{Commit, Failure, Site, State, build, mix};
use aula_contract::{BuildBuilt, Finding, MIX_FOLDER, MissingSpeech, SPEECH_FOLDER};
use futures_util::future::try_join_all;
use sha2::{Digest as _, Sha256};
use tokio::task::spawn_blocking;

use crate::builds::Order;
use crate::files::Files;
use crate::server::Server;
use crate::starts::starts;
use crate::steps::Steps;
use crate::stored::{End, Said};
use crate::{cdn, players, sites, speech};

/// Makes the build of `order`. Everything that its players ask for is in the store when it passes.
/// `warnings` gets the warnings of its check.
pub async fn make(
    server: &Arc<Server>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
) -> Result<End, Failure> {
    let work = server.files.work()?;
    let repository = server.settings.repositories.join(format!("{}.git", order.project.key()));
    let commit = Commit { repository: &repository, id: order.commit.as_str() };
    steps.close();
    let report = build(&server.install, commit, work.path(), |step| steps.say(step.name())).await;
    steps.add(&report.steps);
    *warnings = report.warnings;
    let site = report.result?;
    speech::check(&site.metadata, &server.settings.language).map_err(failed)?;
    let speech = site.speech()?;

    steps.next("hosted files");
    let files = site.metadata.cdn.iter();
    try_join_all(files.map(|file| cdn::mirror(server, &file.key, &file.sha256)))
        .await
        .map_err(|failure| within("hosted files", failure))?;

    steps.next("store");
    players::store(server, &site.metadata.aula)
        .await
        .map_err(|failure| within("the player", failure))?;
    let id = sites::id(order.id().key());
    {
        let (files, id) = (server.files.clone(), id.clone());
        let (folder, metadata) = (site.folder.clone(), site.metadata.clone());
        let stills = format!("stills/{}", order.project.key());
        spawn_blocking(move || store(&files, &id, &folder, metadata, &stills))
            .await
            .map_err(stopped)??;
    }

    steps.next("narration");
    let missing: Vec<_> =
        speech.into_iter().filter(|one| !server.files.has(&speech_file(&one.hash))).collect();
    if !missing.is_empty() {
        narrate(server, &site, missing).await?;
    }

    steps.next("aula mix");
    let files = server.files.clone();
    let stored = move |name: &str| {
        files.read(&speech_file(name))?.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))
    };
    let mixed = mix(&server.install, &site, stored).await.result?;
    let (files, metadata) = (server.files.clone(), site.metadata);
    let said = spawn_blocking(move || -> io::Result<_> {
        for name in &mixed.files {
            files.write(&mix_file(name), &fs::read(mixed.folder.join(name))?)?;
        }
        let narrators = speech::picks(&metadata, &mixed);
        let starts = starts(&metadata.snapshot, &mixed)?;
        let videos = metadata.videos.into_iter().map(|video| video.id).collect();
        Ok((videos, Said { narrators, snapshot: metadata.snapshot, starts }))
    });
    let (videos, said) = said.await.map_err(stopped)??;
    Ok(End::Passed { site: id, videos, said })
}

/// The key of the speech `name` of a sentence.
pub fn speech_file(name: &str) -> String {
    format!("{SPEECH_FOLDER}{name}")
}

/// The key of a file of `aula mix`: the final sound `name` of a chapter, or the times `name` of a video by a voice.
pub fn mix_file(name: &str) -> String {
    format!("{MIX_FOLDER}{name}")
}

/// Keeps the pictures and the site of a build. It blocks its thread.
fn store(
    files: &Files,
    id: &str,
    folder: &Path,
    mut metadata: BuildBuilt,
    stills: &str,
) -> Result<(), Failure> {
    for video in &mut metadata.videos {
        // `build` refuses a site that has a video with no thumbnail.
        let Some(thumbnail) = &mut video.thumbnail else { continue };
        let png = fs::read(&*thumbnail)?;
        let hash = format!("{:x}", Sha256::digest(&png));
        let name = format!("{}-{}.png", video.id, &hash[..8]);
        files.write(&format!("{stills}/{name}"), &png)?;
        *thumbnail = name;
    }
    sites::store(files, id, folder, metadata)
}

/// Makes the speech `missing` and keeps it.
async fn narrate(
    server: &Arc<Server>,
    site: &Site,
    missing: Vec<MissingSpeech>,
) -> Result<(), Failure> {
    let folder = speech::narrate(server, site, &missing).await?;
    let files = server.files.clone();
    let kept = spawn_blocking(move || {
        missing.iter().try_for_each(|MissingSpeech { hash, .. }| {
            files.write(&speech_file(hash), &fs::read(folder.join(hash))?)
        })
    });
    let kept: io::Result<()> = kept.await.map_err(stopped)?;
    Ok(kept?)
}

/// A failure of the repository.
pub fn failed(errors: impl Into<String>) -> Failure {
    Failure { state: State::Failed, errors: errors.into() }
}

/// A failure of the server or of its network.
pub fn stopped(error: impl std::fmt::Display) -> Failure {
    Failure { state: State::Stopped, errors: format!("the build stopped:\n{error}") }
}

/// `failure` with what failed in its first line.
fn within(what: &str, failure: Failure) -> Failure {
    Failure { errors: format!("{what} failed:\n{}", failure.errors), ..failure }
}
