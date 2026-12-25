//! Makes a build: the site with the build runner (`crates/aula-cloud-build`), its audio, and the files of the two in the
//! bucket.

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;
use std::{fs, io};

use aula_cloud_build::{Commit, Event, Failure, Say, Site, Work, build, mix};
use aula_cloud_store::log::NARRATION;
use aula_cloud_store::new_build::Order;
use aula_cloud_store::random_bytes;
use aula_cloud_store::stored::End;
use aula_contract::{BuildBuilt, BuildVideo, Finding, MissingSpeech, SPEECH_FOLDER};
use aula_diagnostic::{Diagnostic, plural};
use aula_site::link_id::{self, LinkedVideo};

use crate::files::Files;
use crate::sites::NewSite;
use crate::steps::Steps;
use crate::{GitBuild, players, sites, speech, starts};

/// The time between two looks at the speech that `aula narrate` made.
const KEEP: Duration = Duration::from_secs(1);

/// Makes the build of `order`: its end, and the rows of its site. Everything that its players ask for is in the bucket
/// then.
/// `warnings` gets the warnings of its check. The queue can drop it at any moment: its programs end, and it waits for no
/// file step. When `stop` ends, the narration starts no other sentence.
pub async fn make(
    server: &Arc<GitBuild>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
    stop: impl Future<Output = ()>,
) -> Result<(End, NewSite), Failure> {
    let work = Work::new(server.files.work()?)?;
    let git = server.repositories.command(order.project.repository());
    let git =
        git.ok_or_else(|| Failure::stopped("the project has no git repository on the server"))?;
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
    speech::check(&site.metadata, server.settings.video_language)
        .map_err(|error| Failure::check(vec![error]))?;
    check_links(&site.metadata)?;
    let speech = site.speech()?;

    steps.next("store");
    players::store(server, &site.metadata.aula, &mut |line| steps.log.line(line))
        .await
        .map_err(|failure| failure.within("the player"))?;
    let (folder, metadata) = (site.folder.clone(), site.metadata.clone());
    let folders = sites::send_folders(server, &work, folder, metadata).await?;
    steps.log.line(&folders.line);

    steps.next(NARRATION);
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
        narrate(server, &site, &missing, stop, &mut |line| steps.log.line(line)).await?;
    }

    steps.next("aula mix");
    let files = server.files.clone();
    let stored = move |name: &str| {
        files.read(&speech_file(name))?.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))
    };
    let mixed =
        mix(&server.install, &site, stored, &mut |line| steps.log.line(line)).await.result?;
    starts::check(&site.metadata.snapshot, &mixed)?;
    let id = sites::id(order.id().key());
    let new = sites::send_mix(server, &work, id.clone(), folders, site.metadata, mixed).await?;
    Ok((End::Passed { site: id }, new))
}

/// The key of the speech `name` of a sentence.
pub fn speech_file(name: &str) -> String {
    format!("{SPEECH_FOLDER}{name}")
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
    server: &Arc<GitBuild>,
    site: &Site,
    missing: &[MissingSpeech],
    stop: impl Future<Output = ()>,
    say: Say<'_>,
) -> Result<(), Failure> {
    let folder = Work::new(server.files.work()?)?;
    let made = folder.path().to_owned();
    let files = server.files.clone();
    let mut left: Vec<_> = missing.iter().map(|one| one.hash.clone()).collect();
    // The end of the command drops `runs`, and so does a stop of the build, which drops this function. Then the thread
    // looks one more time. It has the folder until its end.
    let (runs, ended) = mpsc::channel::<()>();
    let keeper = folder.blocking(move || {
        loop {
            let last = ended.recv_timeout(KEEP) == Err(RecvTimeoutError::Disconnected);
            // The next look tries a file again that the store did not take.
            let kept = keep(&files, &made, &mut left);
            if last {
                return Ok(kept?);
            }
        }
    });
    let spoken = speech::narrate(server, site, missing, &folder, stop, say).await;
    drop(runs);
    let kept = keeper.await;
    spoken?;
    kept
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

/// Refuses a video with no good link id. `aula check` gives the same errors: the code of the video can write another
/// metadata file.
fn check_links(metadata: &BuildBuilt) -> Result<(), Failure> {
    let videos = metadata.videos.iter().map(|BuildVideo { id, link_id, .. }| LinkedVideo {
        id: id.clone(),
        link_id: link_id.clone(),
        place: None,
    });
    let videos: Vec<_> = videos.collect();
    let problems = link_id::problems(&videos, true, random_bytes)
        .map_err(|error| Failure::stopped(error.to_string()))?;
    let findings: Vec<_> = videos
        .into_iter()
        .zip(problems)
        .filter_map(|(video, problem)| {
            let Diagnostic { message, hint: fix, code: rule, .. } = problem?;
            Some(Finding { video: Some(video.id), fix, rule, ..Finding::text(message) })
        })
        .collect();
    if findings.is_empty() { Ok(()) } else { Err(Failure::check(findings)) }
}
