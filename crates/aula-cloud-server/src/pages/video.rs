//! The page of a video link: the top bar, and the video in a frame of the media origin.
//!
//! | Link | What it plays |
//! | --- | --- |
//! | `/r/<repository>/<video>/` | The published video |
//! | `/r/<repository>/@<commit>/<video>/` | The video of the build of a commit |
//! | `/r/<repository>/@<commit>/` | The first page of the site of that build |

use aula_cloud_contract::{SiteRoot, VideoPath, VideoProps, VideoQuery};
use aula_git_server::CommitId;
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::drafts::whole;
use super::view::{View, missing, project_href};
use crate::records::current;
use crate::server::Server;
use crate::stored::End;

pub async fn video(
    app: WebApp,
    request: Request,
    path: VideoPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    let no_video = || missing("no video at this link");
    let (repository, rest) = path.link.split_once('/').ok_or_else(no_video)?;
    let (commit, page) = split(rest);
    let video = page.strip_suffix('/').unwrap_or_default();
    if !page.is_empty() && video.is_empty() {
        return Err(no_video());
    }
    let view = View::of(&app, &request).await?;
    let project = view.project(repository)?;
    let at = commit.as_ref().or_else(|| project.refs.main());
    let at = at.ok_or_else(|| missing(format!("{repository} has no published video")))?;
    let builds = app.server.builds_of(repository, at.as_str()).await?;
    let no_build = || missing("the video has no build yet");
    let build = current(&builds).ok_or_else(no_build)?;
    let result = app.server.result(build)?.ok_or_else(no_build)?;
    let End::Passed { videos, .. } = result.end else { return Err(no_video()) };
    let site = app.server.site(build)?.ok_or_else(no_video)?;
    let start = query.t.and_then(whole);

    let known = if video.is_empty() {
        if commit.is_none() {
            return Err(redirect(project_href(repository)));
        }
        if site.site.root != SiteRoot::Video {
            return Ok(VideoProps {
                bar: view.bar_of_project(repository),
                repository: repository.to_owned(),
                video: String::new(),
                title: project.name,
                frame: app.server.frame(build.site.as_deref(), "", None),
            });
        }
        site.videos.first()
    } else {
        site.video(video).filter(|_| videos.iter().any(|one| one == video))
    };
    let known = known.ok_or_else(no_video)?;
    let draft = if commit.is_some() && build.branch != "main" {
        let name = app.server.branch_name(repository, &build.branch).await?;
        Some((build.branch.as_str(), name))
    } else {
        None
    };
    let href = request.url.path().to_owned();
    Ok(VideoProps {
        bar: view.bar_of_video(repository, draft, known.title.clone(), href),
        repository: repository.to_owned(),
        video: known.id.clone(),
        title: known.title.clone(),
        frame: app.server.frame(build.site.as_deref(), &known.page, start),
    })
}

/// The commit of a link, and the rest of its path.
fn split(path: &str) -> (Option<CommitId>, &str) {
    let commit = path.strip_prefix('@').and_then(|path| path.split_once('/'));
    commit
        .and_then(|(commit, page)| Some((Some(CommitId::parse(commit)?), page)))
        .unwrap_or((None, path))
}

impl Server {
    /// The URL of a page of a site on the media origin.
    fn frame(&self, site: Option<&str>, page: &str, start: Option<usize>) -> String {
        let media = &self.settings.media.url;
        let site = site.unwrap_or_default();
        let start = start.map(|start| format!("?t={start}")).unwrap_or_default();
        format!("{media}/s/{site}/{page}{start}")
    }
}
