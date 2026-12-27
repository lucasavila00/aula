//! The one path of `aula check`, `aula build` and `aula build-cloud`: the check of the project, the speech, and the saved
//! files of each video. The commands differ only in the folder of the files and in what they write at the end.

use aula_command::{BuildStep, Command, CommandName};
use aula_diagnostic::Diagnostic;

use super::saving::{Folder, SavedVideo, Speech};
use super::{BuildCheck, Checking, ProjectChecked, Scope};
use crate::chapters::Failed;
use crate::host::Failure;
use crate::run::State;

/// How far a command came.
pub(super) enum Ran {
    /// The project does not load.
    Refused(Vec<Diagnostic>),
    /// The check ended. A build stops here when it found an error.
    Checked(ProjectChecked),
    /// The check found no error, and a sentence cannot be spoken.
    Unspoken(ProjectChecked, Vec<Diagnostic>),
    /// The files of each video are in the folder.
    Saved(ProjectChecked, Vec<SavedVideo>),
}

/// The value of `made`, or the problems of the project.
fn or_problems<T>(made: Result<T, Failed>) -> Result<Result<T, Vec<Diagnostic>>, Failed> {
    match made {
        Ok(made) => Ok(Ok(made)),
        Err(Failed::Problems(problems)) => Ok(Err(problems)),
        Err(failed) => Err(failed),
    }
}

impl Checking {
    /// The next step starts.
    async fn begins(&self, step: BuildStep) -> Result<(), Failed> {
        let begun = self.first.ask(move |scope| State::of(scope).host.begins(step));
        let failed = |error| Failure::of_file(&error, "start a step of the build");
        Ok(begun.await.map_err(failed)?)
    }

    /// Does `command`. A build has `folder`, which makes the folder of its saved files after a check with no error. An error of
    /// the save is the error of the command.
    pub(super) async fn run(
        &self,
        command: &Command,
        folder: Option<&dyn Fn() -> Result<Folder, Failed>>,
    ) -> Result<Ran, Failed> {
        let server = self.speech_server(command).await?;
        let cloud = command.name == CommandName::BuildCloud;
        let prebuilt = cloud || command.prebuilt;
        let build = folder.map(|_| match cloud {
            true => BuildCheck::Cloud,
            false => BuildCheck::Site { only_aula: prebuilt && server.is_none() },
        });
        // The argument of a build is its folder.
        let given = if build.is_some() { &[][..] } else { &command.positional };
        let scope = Scope { given, only: command.video.as_deref(), build };
        let checked = match or_problems(self.project(&scope, command.json).await)? {
            Ok(checked) => checked,
            Err(problems) => return Ok(Ran::Refused(problems)),
        };
        let Some(folder) = folder else { return Ok(Ran::Checked(checked)) };
        self.say(&checked.end.lines).await?;
        if !checked.end.ok {
            return Ok(Ran::Checked(checked));
        }
        self.may_change().await?;
        let (folder, videos) = (folder()?, &checked.videos);

        self.begins(BuildStep::Speak).await?;
        let cache = self.speech_cache().await;
        let voices = match prebuilt {
            true => or_problems(self.speak_videos(videos, server.as_ref(), &cache).await)?,
            false => Ok(vec![]),
        };
        let voices = match voices {
            Ok(voices) => voices,
            Err(problems) => return Ok(Ran::Unspoken(checked, problems)),
        };
        let speech = if prebuilt { Speech::Stored(&cache, &voices) } else { Speech::Browser };

        self.begins(BuildStep::Save).await?;
        let saved = self.save(videos, &speech, folder).await?;
        Ok(Ran::Saved(checked, saved))
    }
}
