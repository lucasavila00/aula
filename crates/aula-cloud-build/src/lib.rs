//! The build runner of aula-cloud: builds the videos of a commit with the aula program that the project
//! pins.
//!
//! It is a separate crate because it is only the build. It has no HTTP server, no database and no queue:
//! the server that uses it says which commit to build and what to do with the result. The contract between
//! the server and the program is [`docs/contracts/build-play.md`](../../docs/contracts/build-play.md).
//!
//! ## The calls
//!
//! | Function | What it gives |
//! | --- | --- |
//! | `build` | The videos of a commit with the folder of their files, or why there is none |
//! | `player` | The files of the player of the program, and their list |
//! | `program` | The program of a version of aula |
//! | `export` | The MP4 file of a video, from its saved files |
//!
//! ```no_run
//! use aula_cloud_build::{Commit, Event, Install, Work, build, player};
//! # async fn example(install: Install, commit: Commit<'_>) -> Result<(), aula_cloud_build::BuildFailure> {
//! let work = Work::new(tempfile::tempdir()?)?;
//! let report = build(&install, commit, &work, |event| match event {
//!     Event::Started(step) => println!("{}", step.name()),
//!     Event::Line(line) => println!("  {line}"),
//! })
//! .await;
//! let site = report.result?;
//! let folder = Work::new(tempfile::tempdir()?)?;
//! let list = player(&install, &site, &folder, &mut |line| println!("  {line}")).await?;
//! println!("{} videos, {} files of the player", site.built.videos.len(), list.files.len());
//! # Ok(())
//! # }
//! ```
//!
//! ## The steps
//!
//! The caller gets each step when it starts. The web app shows its name.
//!
//! | Step | What it does |
//! | --- | --- |
//! | `git checkout` | Writes the files of the commit in the work folder. |
//! | `npm ci` | Gets each package of `package-lock.json` from npm, checks its `integrity` and unpacks it. There is no npm and no Node, and no install script runs. |
//! | `aula program` | Gets the program of the version from its npm package and checks the `integrity` of the registry. It never takes the program from the packages of the project. The server keeps each program: a second build of the same version downloads nothing. A program that is not there is downloaded again. |
//! | `check` | Starts `aula build-cloud`, which checks the videos. |
//! | `speak` | The same command speaks the new sentences. |
//! | `save` | The same command saves each video. |
//!
//! ## The lines
//!
//! The caller gets each line of a step at the moment that it comes: those that the aula program prints, and those of
//! the steps that the runner does itself. The code of a video can print, so a line can have any text. The runner
//! keeps no line: it reads the output as fast as it comes, and cuts a line after 4,000 bytes.
//!
//! The errors of a program that fails are what it wrote on stderr. Its progress is on stdout.
//!
//! ## The work folder
//!
//! The caller gives an empty folder for each build and removes it at the end. It has the project, the temporary folder of
//! the program, and `out`: the folder that `aula build-cloud` writes. Two builds never share this folder.
//!
//! ## The asset cache
//!
//! All builds share one asset cache, the folder `cache` of the install. It has the CDN files (the voice weights), the speech
//! of each sentence and the times of its words. The program gets the CDN files from the server, at `<app>/aula-cdn/<key>`.
//! Each file there is complete when it has its name. The speech and the times have a lock, so two builds at the same time make each
//! sentence one time: the second one waits for the first one. A build that is killed loses only the sentences that it did not
//! end, and the next one makes them. A build that finds no cache makes all of it again.
//! The git + build server removes the speech and the times that no build used for a long time.
//!
//! ## The sandbox
//!
//! `aula build-cloud` runs the code of the videos, always in the sandbox of aula. The runner starts it with an empty
//! environment. The code then reaches the folder of the project, the temporary folder of the command and the origin of the
//! web app, and it reads the CDN files. It reaches nothing else: not `out`, not the speech, and not the speech server
//! ([ADR 45](../../docs/adr/45-files-of-the-cli-and-the-cloud.md)).
//!
//! ## The limits
//!
//! `Install::max_memory` is the most memory of a build and of an export. The runner writes it as `limits.maxMemoryGigabytes` in the settings
//! file of a computer, in the home folder of the run. So the program reads its limit in one way, on a computer and on a
//! server. It starts less work at the same time when the limit is small, and it ends a run that goes over it. It looks every
//! 5 seconds, and a run can get more memory between two looks. So give the container of the server more memory than the runs
//! at the same time can have: the system can stop the server when its container is full.
//!
//! The check and the save have 15 minutes each, and the speech has no limit of its own. An export has no limit of its time.
//! The runner has no limit of its own. There is no limit of the disk.
//!
//! `aula export-cloud` starts `ffmpeg`, which must be on the `PATH` of the server. The two get only the `PATH` and the folders
//! of the run.
//!
//! ## The processes
//!
//! `git` and the aula program each lead a process group of their own. When a run ends for any reason (its end,
//! or a drop of the build by the caller), the runner kills the group, so no process of a build stays. Each file step runs
//! in a thread of its own, and a drop does not wait for it: it ends by itself. The last one that uses the work folder
//! removes it.
//!
//! ## Work on this crate
//!
//! `pnpm test rust-cloud` runs the tests. They start `target/aula`: run `pnpm build:aula` first.

mod group;
mod packages;
mod program;
mod registry;
mod result;
mod run;
mod source;
mod steps;
mod work;

use std::num::NonZeroU32;
use std::path::{Path, PathBuf};

use aula_contract::{
    BuiltSite, Finding, MaxMemoryGigabytes, NarrationLanguage, PlayerList, SAVE_LINE, SPEAK_LINE,
};
use reqwest::Client;
use url::Url;

pub use registry::{client, download};
pub use steps::{BuildFailure, Event, Report, Say, State, Step, text};
pub use work::Work;

/// npm's registry. It has the packages of a project, and the program of each version of aula.
pub const REGISTRY: &str = "https://registry.npmjs.org/";

/// What is the same for each build of a server.
#[derive(Clone, Debug)]
pub struct Install {
    /// Sends the requests for the packages and the programs.
    pub http: Client,
    /// `REGISTRY`, or the registry of a test. It ends with `/`.
    pub registry: Url,
    /// The folder where the server keeps the program of each version: `aula-<version>`.
    pub programs: PathBuf,
    /// The origin of the web app. It serves the CDN files at `/aula-cdn/<key>`.
    pub app: Url,
    /// The asset cache of all builds.
    pub cache: PathBuf,
    /// The language of the projects that the server builds.
    pub language: NarrationLanguage,
    /// The most memory of one run of the program.
    pub max_memory: MaxMemoryGigabytes,
    /// The sentences that a build asks of its speech server at the same time.
    pub speech_requests_at_once: NonZeroU32,
}

/// A commit of a bare repository, to build.
#[derive(Debug)]
pub struct Commit<'a> {
    /// The git command in the repository. The build adds the checkout to it, and only reads the repository.
    pub git: std::process::Command,
    /// The full id of the commit.
    pub id: &'a str,
    /// The first line of its message, for the log.
    pub subject: &'a str,
    /// The URL of the speech server of this build: it speaks each voice that is not of aula
    /// (`docs/contracts/speech-server.md`).
    pub speech: Option<Url>,
}

/// A commit whose build passed, in the work folder.
#[derive(Debug)]
pub struct Site {
    /// The version of aula that the project pins.
    pub aula: String,
    /// Its videos.
    pub built: BuiltSite,
    /// The folder of the files of the videos: `texts/`, `plays/` and `files/`.
    pub out: PathBuf,
    program: PathBuf,
    work: Work,
}

/// Makes the site of `commit` in the empty folder `work`. `happens` gets each step when it starts, and
/// each line that it says. A drop of the build kills its program.
pub async fn build(
    install: &Install,
    commit: Commit<'_>,
    work: &Work,
    mut happens: impl FnMut(Event<'_>) + Send,
) -> Report {
    let mut warnings = Vec::new();
    let result = site(install, commit, work, &mut happens, &mut warnings).await;
    Report { warnings, result }
}

async fn site(
    install: &Install,
    commit: Commit<'_>,
    work: &Work,
    happens: &mut (impl FnMut(Event<'_>) + Send),
    warnings: &mut Vec<Finding>,
) -> Result<Site, BuildFailure> {
    let project = work.path().join(run::PROJECT);
    let speech = commit.speech.clone();
    happens(Event::Started(Step::GitCheckout));
    source::checkout(commit, work, &project, &mut |line| happens(Event::Line(line))).await?;
    let (app, from) = (install.app.clone(), project.clone());
    work.blocking(move || source::check(&app, &from)).await?;
    happens(Event::Started(Step::NpmCi));
    packages::install(install, work, &project, &mut |line| happens(Event::Line(line))).await?;
    let from = project.clone();
    let version = work.blocking(move || source::version(&from)).await?;
    happens(Event::Started(Step::AulaProgram));
    let program =
        program::program(install, &version, work, &mut |line| happens(Event::Line(line))).await?;
    happens(Event::Started(Step::Check));
    let mut say = |line: &str| match line {
        SPEAK_LINE => happens(Event::Started(Step::Speak)),
        SAVE_LINE => happens(Event::Started(Step::Save)),
        line => happens(Event::Line(line)),
    };
    let (out, mut read) =
        run::build(install, &program, work, &project, speech.as_ref(), &mut say).await?;
    *warnings = read.take_warnings();
    let built = read.built(&version)?;
    Ok(Site { aula: version, built, out, program, work: work.clone() })
}

/// The options of an MP4 file.
#[derive(Clone, Copy, Debug)]
pub struct ExportOptions<'a> {
    /// The id of the voice.
    pub narrator: &'a str,
    /// The lines of the picture.
    pub height: i64,
    /// The frames of a second.
    pub fps: i64,
    /// `track`, `picture` or `off`.
    pub captions: &'a str,
}

/// The program of aula `version`, as a build gets it. `work` has the download.
///
/// # Errors
///
/// npm does not give the program.
pub async fn program(
    install: &Install,
    version: &str,
    work: &Work,
    say: Say<'_>,
) -> Result<PathBuf, BuildFailure> {
    program::program(install, version, work, say).await
}

/// Makes the MP4 file of a video in the work folder `work`: its path. `program` is of the version that built the video, and
/// `folder` has the saved files of the video. `say` gets each line of the program. A drop kills the program and its ffmpeg.
///
/// # Errors
///
/// The program fails.
pub async fn export(
    install: &Install,
    program: &Path,
    work: &Work,
    folder: &Path,
    options: &ExportOptions<'_>,
    say: Say<'_>,
) -> Result<PathBuf, BuildFailure> {
    run::export(program, install, work, folder, options, say).await
}

/// Writes the player of the aula version of `site` in the empty folder `folder`: the list of its files. It comes from the
/// program, so no code of a project can change it. `say` gets each line of the program.
///
/// # Errors
///
/// The program fails, or it writes no list.
pub async fn player(
    install: &Install,
    site: &Site,
    folder: &Work,
    say: Say<'_>,
) -> Result<PlayerList, BuildFailure> {
    run::player(install, site, folder, say).await
}
