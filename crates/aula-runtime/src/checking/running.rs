//! The one path of `aula build`, `aula build-cloud` and `aula export`: the check of the project, and the speech and the saved
//! files of each video. The commands differ only in the folder of the files and in what they make of them.
//!
//! The speech and the files of a video start when its script is there. They do not wait for the checks
//! (docs/adr/79-speech-never-waits-for-the-checks.md), and an error of a check ends them.

use std::cell::Cell;
use std::sync::Arc;

use aula_command::{Command, CommandName};
use aula_diagnostic::Diagnostic;
use aula_site::catalog;
use cached_dag::both;
use tokio::sync::oneshot;

use super::saving::{ChapterTexts, Folder, SavedVideo, Saving, Speech};
use super::{Checking, ProjectChecked, Scope, Selected, Written, tell};
use crate::chapters::Failed;
use crate::outside::First;

/// Why a command has no saved video.
pub(super) enum NotSaved {
    /// The project does not load.
    Refused(Vec<Diagnostic>),
    /// The check found an error.
    Wrong(ProjectChecked),
    /// The check found no error, and a sentence cannot be spoken.
    Unspoken(ProjectChecked, Vec<Diagnostic>),
    /// An error of the command.
    Failed(Failed),
}

impl From<Failed> for NotSaved {
    fn from(failed: Failed) -> Self {
        Self::Failed(failed)
    }
}

/// The project does not load when `failed` has problems.
fn refused(failed: Failed) -> NotSaved {
    match failed {
        Failed::Problems(problems) => NotSaved::Refused(problems),
        failed => NotSaved::Failed(failed),
    }
}

/// How far the videos of a build are, or the sentences of `aula speak`.
pub(super) struct Progress {
    /// It shows the lines.
    first: First,
    /// 0 for `aula speak`, which checks and saves no video.
    videos: usize,
    checked: Cell<usize>,
    /// The sentences that the asset cache does not have, and those of them that are spoken.
    sentences: Cell<usize>,
    spoken: Cell<usize>,
    /// The chapters, by each of their voices.
    chapters: usize,
    saved: Cell<usize>,
}

/// What the check of a build gives before its end.
pub(super) struct Ahead<'a> {
    /// Each one gets its video when the script is there.
    pub videos: Vec<oneshot::Sender<Arc<Written>>>,
    pub progress: &'a Progress,
}

impl Progress {
    /// That of `videos` videos with `chapters` chapters.
    pub(super) fn new(first: First, videos: usize, chapters: usize) -> Self {
        let [checked, sentences, spoken, saved] = [const { Cell::new(0) }; 4];
        Self { first, videos, checked, sentences, spoken, chapters, saved }
    }

    /// Adds `more` to `count`, one of its own, and shows the line of the progress.
    fn went_on(&self, count: &Cell<usize>, more: usize) {
        if more == 0 {
            return;
        }
        count.set(count.get() + more);
        let Self { videos, checked, sentences, spoken, chapters, saved, .. } = self;
        let [checked, sentences, spoken, saved] =
            [checked, sentences, spoken, saved].map(Cell::get);
        let spoke = format!("spoke {spoken}/{sentences} sentences");
        let line = match videos {
            0 => spoke,
            _ => format!(
                "checked {checked}/{videos} videos, {spoke}, saved {saved}/{chapters} chapters"
            ),
        };
        tell(&self.first, line, false);
    }

    /// A video is checked.
    pub(super) fn checked(&self) {
        self.went_on(&self.checked, 1);
    }

    /// `count` more sentences need speech.
    pub(super) fn to_speak(&self, count: usize) {
        self.went_on(&self.sentences, count);
    }

    /// `count` more sentences are spoken.
    pub(super) fn spoke(&self, count: usize) {
        self.went_on(&self.spoken, count);
    }

    /// A chapter is saved.
    pub(super) fn saved(&self) {
        self.went_on(&self.saved, 1);
    }
}

impl Checking {
    /// Refuses a voice that this computer does not speak.
    fn all_live(&self, command: &Command, selected: &Selected) -> Result<(), NotSaved> {
        let live = catalog::default_voice(self.project.declared.json.language);
        let more = match command.name {
            CommandName::Export => format!(", or add --narrator {live} to use the voice of aula"),
            _ => String::new(),
        };
        let not_live =
            selected.videos.iter().filter_map(|video| catalog::not_live(video.voices(), &more));
        let not_live: Vec<_> = not_live.collect();
        if not_live.is_empty() { Ok(()) } else { Err(NotSaved::Refused(not_live)) }
    }

    /// Checks the videos of `command`, and saves them into the folder that `folder` makes. An error of the save is the error of
    /// the command.
    pub(super) async fn run(
        &self,
        command: &Command,
        folder: impl AsyncFn() -> Result<Folder, Failed>,
    ) -> Result<(ProjectChecked, Vec<SavedVideo>), NotSaved> {
        let server = self.speaker.server(command).await?;
        let mut selected = self.select().await.map_err(refused)?;
        if command.name == CommandName::Export {
            self.one_voice(command, &mut selected).map_err(refused)?;
        }
        let prebuilt = command.prebuilt || command.name != CommandName::Build;
        if command.name != CommandName::BuildCloud && prebuilt && server.is_none() {
            self.all_live(command, &selected)?;
        }
        let videos = selected.videos.clone();
        let chapters = videos.iter().map(|video| {
            let voices = if prebuilt { video.voices().len() } else { 1 };
            self.project.video(&video.local_id).map(|of| (of.chapters.len() + 1) * voices)
        });
        let chapters = chapters.sum::<Result<_, _>>()?;
        let progress = Progress::new(self.first.clone(), videos.len(), chapters);
        let texts = ChapterTexts::default();
        let (to, written) = videos.iter().map(|_| oneshot::channel()).unzip();

        let check = async {
            let scope = Scope { given: &[], command: command.name };
            let ahead = Ahead { videos: to, progress: &progress };
            let checked = self.project(selected, &scope, command.json, Some(ahead)).await;
            let checked = checked.map_err(refused)?;
            self.say(&checked.end.lines).await?;
            if !checked.end.ok {
                return Err(NotSaved::Wrong(checked));
            }
            self.may_change().await?;
            Ok(checked)
        };
        let save = async {
            let folder = Arc::new(folder().await?);
            let speech = match prebuilt {
                true => {
                    let voices = self.prebuilt_voices(&videos, server.as_ref()).await?;
                    let (cache, server) = (Arc::clone(&self.speaker.cache), server.clone());
                    Speech::Stored { cache, voices, server }
                }
                false => Speech::Browser,
            };
            let saving =
                Saving { speech, folder: Arc::clone(&folder), progress: &progress, texts: &texts };
            Ok((self.save(&saving, written).await?, folder))
        };
        // An error of the save comes after those of the checks.
        let ran = both(check, async { Ok(save.await) }).await;
        let (checked, saved) = ran?;
        self.print(texts.printed());
        match saved {
            Ok((saved, folder)) => {
                folder.is_whole();
                let saved = saved.into_iter().map(|one| one.expect("a right video has a script"));
                Ok((checked, saved.collect()))
            }
            Err(Failed::Unspoken(problems)) => Err(NotSaved::Unspoken(checked, problems)),
            Err(failed) => Err(failed.into()),
        }
    }
}
