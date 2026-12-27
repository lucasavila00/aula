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
//! | `build` | The metadata of the videos of a commit, or why there is none |
//! | `Site::speech` | The speech of each sentence that the videos need, with its name |
//! | `player` | The files of the player of the program, and their list |
//! | `narrate` | The speech that the server does not have |
//! | `mix` | The files of `aula mix`, and for each video the names of its files and its starts |
//!
//! ```no_run
//! use std::{fs::File, path::Path};
//!
//! use aula_cloud_build::{Commit, Event, Install, Work, build, mix, narrate};
//! # async fn example(install: Install, commit: Commit<'_>, stored: impl Fn(&str) -> bool)
//! # -> Result<(), aula_cloud_build::Failure> {
//! let work = Work::new(tempfile::tempdir()?)?;
//! let report = build(&install, commit, &work, |event| match event {
//!     Event::Started(step) => println!("{}", step.name()),
//!     Event::Line(line) => println!("  {line}"),
//! })
//! .await;
//! let site = report.result?;
//! // The server asks its speech server for its voices.
//! let voices = [];
//! let missing: Vec<_> = site.speech(&voices)?.into_iter().filter(|one| !stored(&one.hash)).collect();
//! let speech = "http://127.0.0.1:9000".parse().expect("a URL");
//! let mut say = |line: &str| println!("  {line}");
//! let folder = Work::new(tempfile::tempdir()?)?;
//! let stop = std::future::pending();
//! narrate(&install, &site, &missing, &speech, &folder, stop, &mut say).await.result?;
//! // The server keeps the files of `folder` in its store, also while `narrate` runs.
//! let stored = |name: &str| File::open(Path::new("store").join(name));
//! let mixed = mix(&install, &site, &voices, stored, &mut say).await.result?;
//! # Ok(())
//! # }
//! ```
//!
//! ## The steps
//!
//! A report has the time of each step, by the name that the web app shows.
//!
//! | Step | What it does |
//! | --- | --- |
//! | `git checkout` | Writes the files of the commit in the work folder. |
//! | `npm ci` | Gets each package of `package-lock.json` from npm, checks its `integrity` and unpacks it. There is no npm and no Node, and no install script runs. |
//! | `aula program` | Gets the program of the version from its npm package and checks the `integrity` of the registry. It never takes the program from the packages of the project. The server keeps each program: a second build of the same version downloads nothing. A program that is not there is downloaded again. |
//! | `aula check`, `aula build` | Runs `aula build`. The program gives the time of the two parts. |
//! | `narration` | Runs `aula narrate`. |
//! | `aula mix` | Runs `aula mix` in the project, with a copy of the speech of the server. |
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
//! The caller gives an empty folder for each build and removes it at the end. The CDN files (the voice
//! weights) are in it too: the program gets them from the server, at `<app>/aula-cdn/<key>`. Two builds
//! never share this folder.
//!
//! ## The sandbox
//!
//! `aula build` and `aula mix` run the code of the videos. The runner starts them as child processes with an empty
//! environment, and with `--isolation sandbox --cloud <origin of the server>`. The code then reaches the folder of the
//! project, the temporary folder of the command and that origin, and nothing else. It also reads the asset cache of
//! the build, which only aula itself writes ([ADR 45](../../docs/adr/45-files-of-the-cli-and-the-cloud.md)).
//! So the folders that these commands write are in the folder of the project: `dist` and `aula-mix`. The runner removes what a commit has there.
//!
//! Native code of aula writes the files that come back, and gives each file of `aula mix` the SHA-256 of its bytes as its
//! name. So the runner takes the files as they are.
//!
//! ## The limits
//!
//! The sandbox of aula ends a run over 4 GB of memory or 15 minutes. The runner has no limit of its own. aula looks
//! every 5 seconds, and the program can get more memory between two looks. So give the container of the server more
//! memory than the builds that run at the same time can have: the system can stop the server when its container is
//! full. There is no limit of the disk.
//!
//! `aula narrate` and `aula player` run no code of a video, and they have no limit.
//!
//! ## The processes
//!
//! `git` and the aula program each lead a process group of their own. When a run ends for any reason (its end,
//! or a drop of the build by the caller), the runner kills the group, so no process of a build stays. Each file step runs
//! in a thread of its own, and a drop does not wait for it: it ends by itself. The last one that uses the work folder
//! removes it.
//!
//! One program can end its work first: `aula narrate` gets `SIGTERM` when the caller asks for it (`stop` of `narrate`).
//!
//! ## Work on this crate
//!
//! `pnpm test rust-cloud` runs the tests. They start `target/aula`: run `pnpm build:aula` first.

mod group;
mod metadata;
mod packages;
mod program;
mod registry;
mod run;
mod source;
mod steps;
mod work;

use std::collections::BTreeMap;
use std::fs::File;
use std::io;
use std::path::PathBuf;

use aula_contract::{
    BuildBuilt, MissingSpeech, NarrationLanguage, PlayerList, ServerVoice, VideoMix,
};
use reqwest::Client;
use url::Url;

pub use registry::{client, download};
pub use steps::{Event, Failure, Report, Say, State, Step, StepTime, text};
pub use work::Work;

use steps::Steps;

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
    /// The language of the projects that the server builds.
    pub language: NarrationLanguage,
}

/// A commit of a bare repository.
#[derive(Debug)]
pub struct Commit<'a> {
    /// The git command in the repository. The build adds the checkout to it, and only reads the repository.
    pub git: std::process::Command,
    /// The full id of the commit.
    pub id: &'a str,
    /// The first line of its message, for the log.
    pub subject: &'a str,
}

/// A commit whose build passed, in the work folder.
#[derive(Debug)]
pub struct Site {
    /// The metadata file.
    pub metadata: BuildBuilt,
    program: PathBuf,
    work: Work,
}

/// What `aula mix` made for a site.
#[derive(Debug)]
pub struct Mixed {
    /// The folder of the files.
    pub folder: PathBuf,
    /// Each video, by its id. Each name of its `files` starts with the SHA-256 of that file, and its `starts` are those of its
    /// prebuilt voices.
    pub videos: BTreeMap<String, VideoMix>,
}

impl Site {
    /// Each cue of each video in each of its prebuilt voices, one time for each hash. `voices` are those of the speech
    /// server.
    ///
    /// # Errors
    ///
    /// The metadata has a cue of a video that is not there, or a voice that is not there.
    pub fn speech(&self, voices: &[ServerVoice]) -> Result<Vec<MissingSpeech>, Failure> {
        let BuildBuilt { language, versions, videos, cues, .. } = &self.metadata;
        let mut versions = versions.clone();
        versions.extend(voices.iter().map(|one| (one.voice.id.clone(), one.version.clone())));
        let voices = videos.iter().map(|video| (&*video.id, &*video.prebuilt_voices)).collect();
        let cues = cues.iter().map(|cue| (&*cue.video, &*cue.sentences));
        aula_contract::site_speech(*language, &versions, &voices, cues).map_err(Failure::failed)
    }
}

/// Makes the site of `commit` in the empty folder `work`. `happens` gets each step when it starts, and
/// each line that it says. A drop of the build kills its program.
pub async fn build(
    install: &Install,
    commit: Commit<'_>,
    work: &Work,
    happens: impl FnMut(Event<'_>) + Send,
) -> Report<Site> {
    let mut steps = Steps::new(happens);
    let result = site(install, commit, work, &mut steps).await;
    steps.end(result)
}

async fn site(
    install: &Install,
    commit: Commit<'_>,
    work: &Work,
    steps: &mut Steps<impl FnMut(Event<'_>) + Send>,
) -> Result<Site, Failure> {
    let project = work.path().join(run::PROJECT);
    steps.start(Step::GitCheckout);
    source::checkout(commit, work, &project, &mut |line| steps.say(line)).await?;
    let (app, language) = (install.app.clone(), install.language);
    let from = project.clone();
    work.blocking(move || source::check(&app, language, &from)).await?;
    steps.start(Step::NpmCi);
    packages::install(install, work, &project, &mut |line| steps.say(line)).await?;
    let from = project.clone();
    let version = work.blocking(move || source::version(&from)).await?;
    steps.start(Step::AulaProgram);
    let program = program::program(install, &version, work, &mut |line| steps.say(line)).await?;
    steps.start(Step::AulaBuild);
    let mut say = |line: &str| steps.say(line);
    let mut metadata = run::build(install, &program, work, &project, &mut say).await?;
    steps.phases(metadata.times());
    steps.warnings = metadata.take_warnings();
    let metadata = metadata.built(&version)?;
    Ok(Site { metadata, program, work: work.clone() })
}

/// Writes the player of the aula version of `site` in the empty folder `folder`: the list of its files. It comes from the
/// program, so no code of a project can change it. `say` gets each line of the program.
///
/// # Errors
///
/// The program fails, or it writes no list.
pub async fn player(site: &Site, folder: &Work, say: Say<'_>) -> Result<PlayerList, Failure> {
    run::player(site, folder, say).await
}

/// Makes the speech `missing` of `site` with the speech server at `speech`. It writes the audio of each one in
/// `folder`, in a file with the name of its hash. The file is complete when it has this name, so the caller can keep it
/// while this runs, and after a failure. `folder` is empty, and the code of the videos cannot write in it.
///
/// The program asks `POST <speech>/speech` for each sentence (`docs/contracts/speech-server.md`). `say` gets each line of
/// the step.
///
/// When `stop` ends, the program starts no other sentence and ends after those that it started: the report has a
/// failure when a sentence is not made.
pub async fn narrate(
    install: &Install,
    site: &Site,
    missing: &[MissingSpeech],
    speech: &Url,
    folder: &Work,
    stop: impl Future<Output = ()>,
    say: Say<'_>,
) -> Report<()> {
    let mut steps = Steps::new(|_| ());
    steps.start(Step::Narration);
    let result = run::narrate(install, site, missing, speech, folder, stop, say).await;
    steps.end(result)
}

/// Makes the final sound of each chapter of `site` by each of its prebuilt voices. `voices` are those of the speech
/// server. `speech` gives the file of the speech with a name of `Site::speech`. Call it one time for a site. `say` gets
/// each line of the step.
pub async fn mix(
    install: &Install,
    site: &Site,
    voices: &[ServerVoice],
    speech: impl Fn(&str) -> io::Result<File> + Send + 'static,
    say: Say<'_>,
) -> Report<Mixed> {
    let mut steps = Steps::new(|_| ());
    steps.start(Step::AulaMix);
    let result = run::mix(install, site, voices, speech, say).await;
    steps.end(result)
}
