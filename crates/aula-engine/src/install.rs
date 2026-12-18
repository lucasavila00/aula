//! The `install` interface: the plan of `aula install` (crates/aula-install). This file only
//! gives the crate the `files` import and converts its types.

use aula_install::{Files, PathKind};

use crate::Component;
use crate::bindings::aula::engine::files::PathKind as WitPathKind;
use crate::bindings::exports::aula::engine::install::{
    Apply, ApplyFailure, Effect, Guest, InstallStep, Run, ShownEffect, StepResult, Wait,
};

/// The `files` import of the engine as the plan reads it.
struct Host;

impl Files for Host {
    fn kind(&self, path: &str) -> Result<PathKind, String> {
        let kind = crate::files::kind(path)?;
        Ok(match kind {
            WitPathKind::File => PathKind::File,
            WitPathKind::Folder => PathKind::Folder,
            WitPathKind::Link => PathKind::Link,
            WitPathKind::Nothing => PathKind::Nothing,
        })
    }

    fn list(&self, folder: &str) -> Result<Option<Vec<String>>, String> {
        crate::files::list(folder)
    }
}

fn effect(effect: aula_install::Effect) -> Effect {
    match effect {
        aula_install::Effect::Run(run) => {
            Effect::Run(Run { command: run.command, args: run.args, cwd: run.cwd })
        }
        aula_install::Effect::Write(file, text) => Effect::Write((file, text)),
        aula_install::Effect::Remove(path) => Effect::Remove(path),
        aula_install::Effect::Link(at, target) => Effect::Link((at, target)),
    }
}

fn shown(shown: aula_install::ShownEffect) -> ShownEffect {
    ShownEffect { effect: effect(shown.effect), text: shown.text }
}

fn step(step: aula_install::InstallStep) -> InstallStep {
    match step {
        aula_install::InstallStep::Apply(apply) => InstallStep::Apply(Apply {
            effects: apply.effects.into_iter().map(shown).collect(),
            hint: apply.hint,
            lines: apply.lines,
        }),
        aula_install::InstallStep::Refuse(failed) => {
            InstallStep::Refuse(crate::convert::diagnostic(&failed))
        }
        aula_install::InstallStep::Wait(wait) => InstallStep::Wait(Wait {
            does: wait.does,
            failed: crate::convert::diagnostic(&wait.failed),
        }),
        aula_install::InstallStep::Lines(lines) => InstallStep::Lines(lines),
    }
}

fn from_effect(effect: Effect) -> aula_install::Effect {
    match effect {
        Effect::Run(run) => aula_install::Effect::Run(aula_install::Run {
            command: run.command,
            args: run.args,
            cwd: run.cwd,
        }),
        Effect::Write((file, text)) => aula_install::Effect::Write(file, text),
        Effect::Remove(path) => aula_install::Effect::Remove(path),
        Effect::Link((at, target)) => aula_install::Effect::Link(at, target),
    }
}

fn from_shown(shown: ShownEffect) -> aula_install::ShownEffect {
    aula_install::ShownEffect { effect: from_effect(shown.effect), text: shown.text }
}

fn from_step(step: InstallStep) -> aula_install::InstallStep {
    match step {
        InstallStep::Apply(apply) => aula_install::InstallStep::Apply(aula_install::Apply {
            effects: apply.effects.into_iter().map(from_shown).collect(),
            hint: apply.hint,
            lines: apply.lines,
        }),
        InstallStep::Refuse(failed) => {
            aula_install::InstallStep::Refuse(crate::convert::from_wit(failed))
        }
        InstallStep::Wait(wait) => aula_install::InstallStep::Wait(aula_install::Wait {
            does: wait.does,
            failed: crate::convert::from_wit(wait.failed),
        }),
        InstallStep::Lines(lines) => aula_install::InstallStep::Lines(lines),
    }
}

impl Guest for Component {
    fn install_packages(folder: String, version: String, dry_run: bool) -> Vec<InstallStep> {
        aula_install::install_packages(&Host, &folder, &version, dry_run)
            .into_iter()
            .map(step)
            .collect()
    }

    fn install_skills(folder: String, dry_run: bool) -> Vec<InstallStep> {
        aula_install::install_skills(&Host, &folder, dry_run).into_iter().map(step).collect()
    }

    fn step_outcome(step: InstallStep, failure: Option<ApplyFailure>) -> StepResult {
        let failure = failure.map(|failure| aula_install::ApplyFailure {
            effect: failure.effect,
            reason: failure.reason,
        });
        let result = aula_install::step_result(&from_step(step), failure.as_ref());
        StepResult {
            lines: result.lines,
            failed: result.failed.iter().map(crate::convert::diagnostic).collect(),
        }
    }

    fn run_missing(command: String) -> String {
        aula_install::run_missing(&command)
    }

    fn run_error(command: String, message: String) -> String {
        aula_install::run_error(&command, &message)
    }

    fn run_exit(code: u32) -> String {
        aula_install::run_exit(code)
    }
}
