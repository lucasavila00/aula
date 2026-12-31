//! The home page with the listed projects, and the page of a listed project, for a person with no sign-in. [`Server::listed_projects`] and [`Server::listed`] (`strangers.rs`) give the projects. The props have their own types, with only what anyone can see.

use aula_cloud_contract::{
    ListedHomeProps, ListedPlaylist, ListedProject, ListedProjectProps, Page, PageHead,
    ProjectPath, TopBarData, TopBarUp,
};
use aula_cloud_store::projects::Project;
use aula_inertia::{Reply, Request};

use super::Stranger;
use super::video::watch_href;
use super::view::{Passed, bar_of_no_member, home, open_still_url, path_of, video_of};
use crate::answer::Failure;
use crate::paging::{at_url, page};
use crate::server::Server;

/// The most projects that the home page shows at a time.
const PROJECTS_OF_PAGE: usize = 10;

/// The home page with the page of the projects `listed` (`Server::listed_projects`) that `request` asks for with `cursor`.
pub async fn home_page(
    server: &Server,
    stranger: &Stranger,
    request: &Request,
    mut listed: Vec<(Project, Passed)>,
    cursor: Option<&str>,
) -> Result<ListedHomeProps, Reply> {
    let shown = page(cursor, PROJECTS_OF_PAGE, listed.len(), |range| listed.drain(range).collect());
    let shown: Page<(Project, Passed)> =
        at_url(request, shown, |page| page.previous_cursor.as_ref())?;
    let head = PageHead {
        title: "aula-cloud".to_owned(),
        description: Some("Narrated videos that anyone can watch.".to_owned()),
    };
    let project =
        |(project, published): &(Project, Passed)| listed_project(project, Some(published));
    let projects = shown.map(|listed| listed.iter().map(project).collect());
    let bar = bar_of_no_member(server, stranger.person.as_ref());
    Ok(ListedHomeProps { bar, head, org: stranger.org.address.to_string(), projects })
}

/// The page of the project.
pub async fn project_page(
    server: &Server,
    stranger: &Stranger,
    project: &Project,
) -> Result<ListedProjectProps, Failure> {
    let published = server.published(&project.id).await?;
    let description = published.as_ref().and_then(|published| published.site.description.clone());
    let project = listed_project(project, published.as_ref());
    let head = PageHead { title: project.name.clone(), description };
    let up = TopBarUp { project: None, href: home(&stranger.org.address), level: None };
    let bar = TopBarData { up: Some(up), ..bar_of_no_member(server, stranger.person.as_ref()) };
    Ok(ListedProjectProps { bar, head, project })
}

/// What anyone can see of a listed project: its playlists that have a published video, in order.
/// `published` is its published version.
fn listed_project(project: &Project, published: Option<&Passed>) -> ListedProject {
    let ProjectPath { org, address } = path_of(project);
    let name = project.name.clone();
    let Some(Passed { id, site, .. }) = published else {
        return ListedProject { org, address, name, playlists: Vec::new() };
    };
    let mut listed = Vec::new();
    for (one, of_playlist) in site.playlists() {
        let videos = of_playlist.into_iter().map(|video| {
            video_of(video, watch_href(project, &video.link_id), open_still_url(project, id, video))
        });
        listed.push(ListedPlaylist { title: one.title.clone(), videos: videos.collect() });
    }
    ListedProject { org, address, name, playlists: listed }
}
