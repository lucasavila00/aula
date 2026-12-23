//! The page of a video link: the top bar, and the video in a frame of the media origin.
//!
//! | Link | What it plays |
//! | --- | --- |
//! | `/r/<address>/<video>/` | The published video |
//! | `/r/<address>/@<commit>/<video>/` | The video of the build of a commit |
//! | `/r/<address>/@<commit>/` | The first page of the site of that build |

use aula_cloud_contract::{TopBarData, TopBarDraft, VideoPath, VideoProps};
use aula_contract::BuildRoot;
use aula_git_server::CommitId;
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::drafts::{draft_href, state_of};
use super::view::{View, drafts_href, missing, project_href};
use crate::grants::frame_url;
use crate::records::current;
use crate::stored::End;

pub async fn video(
    app: WebApp,
    request: Request,
    path: VideoPath,
    (): (),
) -> Result<VideoProps, Reply> {
    let no_video = || missing("no video at this link");
    let (address, rest) = path.link.split_once('/').ok_or_else(no_video)?;
    let (commit, page) = split(rest);
    let video = page.strip_suffix('/').unwrap_or_default();
    if !page.is_empty() && video.is_empty() {
        return Err(no_video());
    }
    let view = View::of(&app, &request).await?;
    let project = view.project(address).await?;
    let address = &project.address;
    let at = commit.as_ref().or_else(|| project.refs.main());
    let at = at.ok_or_else(|| missing(format!("{address} has no published video")))?;
    let builds = app.server.builds_of(&project.id, at.as_str()).await?;
    let no_build = || missing("the video has no build yet");
    let build = current(&builds).ok_or_else(no_build)?;
    let result = app.server.result(build)?.ok_or_else(no_build)?;
    let End::Passed { videos, snapshot, .. } = result.end else { return Err(no_video()) };
    let site = app.server.site(build)?.ok_or_else(no_video)?;
    let frame = async |page: &str| {
        frame_url(&app.server, view.sign_in(), build.site.as_deref().unwrap_or_default(), page)
            .await
    };

    let bar = if commit.is_some() && build.branch != "main" {
        let state = match project.refs.branch(&build.branch) {
            Some(head) => state_of(&project, &build.branch, head),
            None => return Err(no_video()),
        };
        let href = draft_href(address, &build.branch);
        let bar = view.bar_in_project(&project, drafts_href(address));
        TopBarData { draft: Some(TopBarDraft { state, href }), ..bar }
    } else {
        view.bar_in_project(&project, project_href(address))
    };
    let known = if video.is_empty() {
        if commit.is_none() {
            return Err(redirect(project_href(address)));
        }
        if site.site.root != BuildRoot::Video {
            return Ok(VideoProps {
                bar,
                address: address.to_string(),
                title: project.name.clone(),
                frame: frame("").await?,
                comments: Vec::new(),
            });
        }
        site.videos.first()
    } else {
        site.video(video).filter(|_| videos.iter().any(|one| one == video))
    };
    let known = known.ok_or_else(no_video)?;
    Ok(VideoProps {
        bar,
        address: address.to_string(),
        title: known.title.clone(),
        frame: frame(&known.page).await?,
        comments: app.server.comments_of_video(&project.id, &known.id, &snapshot).await?,
    })
}

/// The commit of a link, and the rest of its path.
fn split(path: &str) -> (Option<CommitId>, &str) {
    let commit = path.strip_prefix('@').and_then(|path| path.split_once('/'));
    commit
        .and_then(|(commit, page)| Some((Some(CommitId::parse(commit)?), page)))
        .unwrap_or((None, path))
}
