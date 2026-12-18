//! The `install` interface: the plan of `aula install` (crates/aula-install). This file only
//! gives the crate the `files` import and converts its types.

use aula_install::{Files, PathKind};

use crate::Component;
use crate::bindings::aula::engine::files::PathKind as WitPathKind;
use crate::bindings::exports::aula::engine::install::{
    Apply, Effect, Guest, InstallStep, Run, ShownEffect, Wait,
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
}
