//! Makes a build: the site with the build runner (`crates/aula-cloud-build`), and its new files in the bucket.

use std::sync::Arc;

use aula_cloud_build::{Commit, Event, Failure, build};
use aula_cloud_store::new_build::Order;
use aula_contract::Finding;

use crate::steps::Steps;
use crate::{GitBuild, players, sites};

/// Makes the build of `order`: the hash of its site file. Everything that its players ask for is in the bucket
/// then.
/// `warnings` gets the warnings of its check. The queue can drop it at any moment: its programs end, and it waits for no
/// file step.
pub async fn make(
    server: &Arc<GitBuild>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
) -> Result<String, Failure> {
    let work = server.work()?;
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

    steps.next("store");
    players::store(server, &site, &mut |line| steps.log.line(line))
        .await
        .map_err(|failure| failure.within("the player"))?;
    sites::send(server, &work, &order.project, site).await
}
