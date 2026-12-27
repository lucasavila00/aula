//! What more than one page reads: the top bar, a project, the check of a commit, and the videos of a
//! build.

use std::sync::Arc;

use aula_cloud_contract::{
    BuildRow, BuildState, Check, Info, InfoVoices, LOGIN, LinkFilePath, MCP, PageHead, ProjectHead,
    ProjectPath, SITE_FILE, SiteFilePath, TabChapter, TabVideo, TabVideos, TopBarAbout,
    TopBarCommit, TopBarData, TopBarLevel, TopBarUp, Video, WATCH_FILE,
};
use aula_cloud_store::activity::platform;
use aula_cloud_store::projects::{Address, Project, ProjectId, Unarchived};
use aula_cloud_store::records::{Build, ShownBuild, VersionRow, published};
use aula_cloud_store::stored::SiteFile;
use aula_cloud_store::{iso, time_of};
use aula_contract::SiteVideo;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};

use super::drafts::draft_href;
use super::projects::head_of;
use crate::answer::Failure;
use crate::projects::Closed;
use crate::server::Server;
use crate::sign_in::Person;

/// What a request reads first: who asks.
pub struct View {
    pub server: Arc<Server>,
    pub person: Person,
}

/// The head of a page with the title `parts`: the name of the thing first, then the project.
pub fn page_head(parts: &[&str]) -> PageHead {
    let title = parts.iter().chain(&["aula-cloud"]).copied().collect::<Vec<_>>().join(" · ");
    PageHead { title, description: None }
}

/// The answer of a page that does not exist.
pub fn missing(message: impl Into<String>) -> Reply {
    failure(StatusCode::NOT_FOUND, message)
}

/// The path of the pages of a project, at its main address.
pub fn path_of(address: &Address) -> ProjectPath {
    ProjectPath { address: address.to_string() }
}

/// The link of the home page.
pub fn home() -> String {
    aula_cloud_contract::VIDEOS.href(&(), &())
}

/// The link of a project.
pub fn project_href(address: &Address) -> String {
    aula_cloud_contract::PROJECT.href(&path_of(address), &())
}

/// The link of the drafts of a project.
pub fn drafts_href(address: &Address) -> String {
    aula_cloud_contract::DRAFTS.href(&path_of(address), &())
}

/// A time of git as the web app reads it.
pub fn iso_time(seconds: i64) -> String {
    iso(time_of(seconds))
}

/// A time as "just now", "3 min ago", "2 h ago" or "4 d ago".
pub fn relative_time(at: DateTime<Utc>) -> String {
    let minutes = Utc::now().signed_duration_since(at).num_minutes();
    match minutes {
        ..1 => "just now".to_owned(),
        1..60 => format!("{minutes} min ago"),
        60..1440 => format!("{} h ago", minutes / 60),
        _ => format!("{} d ago", minutes / 1440),
    }
}

/// The version of the pages.
pub fn version_of(version: &VersionRow) -> aula_cloud_contract::Version {
    aula_cloud_contract::Version {
        number: version.number,
        title: version.title.clone(),
        draft: version.draft.clone(),
        source: version.source.to_string(),
        published_by: version.published_by.clone(),
        date: iso(version.published_at),
        commit: version.commit.to_string(),
    }
}

/// The top bar of a page below `up`, of a project that is not archived. `person` is `None` with no sign-in.
fn bar_of(server: &Server, person: Option<&Person>, up: Option<TopBarUp>) -> TopBarData {
    let web_app = &server.web_app;
    TopBarData {
        home: home(),
        up,
        draft: None,
        user: person.map(|person| person.email.clone()),
        level: person.map(|person| person.level),
        code_mode: person.is_some_and(|person| person.code_mode),
        show_archived: person.is_some_and(|person| person.show_archived),
        archived: false,
        about: TopBarAbout {
            name: "aula-cloud",
            version: web_app.version.clone(),
            commit: TopBarCommit {
                hash: web_app.commit.clone(),
                href: format!("https://github.com/lucasavila00/aula/commit/{}", web_app.commit),
            },
        },
        sign_in: LOGIN.href(&()),
    }
}

/// The top bar of a page below the list of the projects: a tab of a project, or an error.
pub fn bar_below_projects(server: &Server, person: &Person) -> TopBarData {
    bar_of(server, Some(person), Some(TopBarUp { project: None, href: home(), level: None }))
}

/// The top bar of a page for anyone: it names nothing of the install.
pub fn bar_of_stranger(server: &Server) -> TopBarData {
    bar_of(server, None, None)
}

impl View {
    /// The project that `address` opens, for a page, or the answer when the person can read none there.
    pub async fn project(&self, address: &str) -> Result<Project, Reply> {
        let found = self.server.readable(address, self.person.in_web_app()).await?;
        found.ok_or_else(|| missing(Closed::Missing.why(address)))
    }

    /// The project that `address` opens, for an action that writes or a page that only writes, or the answer when there is none. It is never
    /// archived.
    pub async fn unarchived(&self, address: &str) -> Result<Unarchived<Project>, Reply> {
        let found = self.server.unarchived(address, self.person.in_web_app()).await?;
        found.map_err(|closed| match closed {
            Closed::Archived => failure(StatusCode::FORBIDDEN, closed.why(address)),
            Closed::Missing => missing(closed.why(address)),
        })
    }

    /// The top bar of a page of all the projects.
    pub fn bar_of_home(&self) -> TopBarData {
        bar_of(&self.server, Some(&self.person), None)
    }

    /// The top bar of a tab of a project.
    pub fn bar_of_project(&self, project: &Project) -> TopBarData {
        let bar = bar_below_projects(&self.server, &self.person);
        TopBarData { archived: project.archived.is_some(), ..bar }
    }

    /// The top bar of a page directly below a project. `href` is the tab of the project that has the page.
    pub fn bar_in_project(&self, project: &Project, href: String) -> TopBarData {
        self.bar_up(project, href, None)
    }

    /// The top bar of a page below `level`, which is in a project.
    pub fn bar_in_level(&self, project: &Project, level: TopBarLevel) -> TopBarData {
        self.bar_up(project, project_href(&project.address), Some(level))
    }

    fn bar_up(&self, project: &Project, href: String, level: Option<TopBarLevel>) -> TopBarData {
        let up = TopBarUp { project: Some(project.name.clone()), href, level };
        let bar = bar_of(&self.server, Some(&self.person), Some(up));
        TopBarData { archived: project.archived.is_some(), ..bar }
    }

    /// The URL of the MCP server of the app.
    pub fn connector(&self) -> String {
        format!("{}{}", self.server.settings.app_url.url, MCP.href(&()))
    }

    /// The head of a tab of a project.
    pub async fn head_of(&self, project: &Project) -> Result<ProjectHead, Reply> {
        let published = self.server.published(&project.id).await?;
        Ok(head_of(&self.server, project, published.as_ref()).await?)
    }

    /// The rows of the builds of a project.
    pub fn rows_of(project: &Project, builds: &[Build]) -> Vec<BuildRow> {
        builds.iter().map(|build| Self::row_of(project, build)).collect()
    }

    /// The row of a build of a project in a list.
    pub fn row_of(project: &Project, build: &Build) -> BuildRow {
        let Project { address, name, .. } = project;
        BuildRow {
            id: build.name(address),
            address: address.to_string(),
            project_name: name.clone(),
            branch: build.branch.clone(),
            commit: build.commit.clone(),
            n: build.n,
            state: build.state,
            place: build.place,
            step: step_of(build),
            error: build.why(),
            warning_count: build.warnings,
            person: build.person.clone(),
            platform: platform(&build.platform),
            milliseconds: milliseconds_of(build),
            created_at: iso(build.created_at),
            ended_at: build.ended_at.map(iso),
            time: relative_time(build.created_at),
            version: build.version,
        }
    }
}

/// How long a build ran, or runs or waits until now.
pub fn milliseconds_of(build: &Build) -> Option<i64> {
    let waits = build.place.is_some().then_some(build.created_at);
    let start = build.started_at.or(waits)?;
    let end = build.ended_at.unwrap_or_else(Utc::now);
    Some((end - start).num_milliseconds())
}

/// What a build that is not ended does.
fn step_of(build: &Build) -> Option<String> {
    match build.state {
        BuildState::Queued => Some("In the queue".to_owned()),
        _ => build.step.clone(),
    }
}

/// A build that passed, with its site file. A request finds it one time and passes it on.
pub struct Passed {
    pub build: Build,
    /// The hash of its site file.
    pub id: String,
    pub site: SiteFile,
}

/// The reads of the stored files of the builds.
impl Server {
    /// The build `build` with its site, when it passed.
    pub async fn passed(&self, build: Option<&Build>) -> Result<Option<Passed>, Failure> {
        let Some((build, id)) = build.and_then(|build| Some((build, build.site.clone()?))) else {
            return Ok(None);
        };
        let site = self.site(&id).await?;
        let site = site.ok_or_else(|| format!("the bucket has no site {id}"))?;
        Ok(Some(Passed { build: build.clone(), id, site }))
    }

    /// The published version of a project ([`published`]), with its site.
    pub async fn published(&self, project: &ProjectId) -> Result<Option<Passed>, Failure> {
        self.passed(published(&self.store.database, project).await?.as_ref()).await
    }

    /// The check of a commit with the builds `builds`. `None`: it has no build.
    pub fn check(builds: &[Build]) -> Option<Check> {
        let (shown, step) = match ShownBuild::of(builds) {
            ShownBuild::None => return None,
            ShownBuild::Passed(build) | ShownBuild::Active(build) => (build, None),
            ShownBuild::Ended(build) => (build, build.step.clone()),
        };
        Some(Check {
            commit: shown.commit.clone(),
            n: shown.n,
            state: shown.state,
            place: shown.place,
            warning_count: shown.warnings,
            step,
        })
    }

    /// The link of the page of a draft.
    pub fn draft_link(&self, address: &Address, branch: &str) -> String {
        format!("{}{}", self.settings.app_url.url, draft_href(address, branch))
    }

    /// `videos` of the build `passed` of the project at `address`, with the links of the commit.
    pub fn commit_videos<'a>(
        &self,
        address: &Address,
        Passed { build, id, .. }: &Passed,
        videos: impl IntoIterator<Item = &'a SiteVideo>,
    ) -> Vec<Video> {
        let video = |video: &SiteVideo| {
            video_of(
                video,
                self.commit_link(address, &build.commit, &video.id),
                still_url(id, video),
            )
        };
        videos.into_iter().map(video).collect()
    }

    /// `videos` of the published build `published`, with their links.
    pub fn published_videos<'a>(
        &self,
        Passed { id, .. }: &Passed,
        videos: impl IntoIterator<Item = &'a SiteVideo>,
    ) -> Vec<Video> {
        let video = |video: &SiteVideo| {
            video_of(video, self.watch_link(&video.link_id), still_url(id, video))
        };
        videos.into_iter().map(video).collect()
    }

    /// The videos of a build of the project at `address`, for the tab Videos.
    pub fn tab_videos(&self, address: &Address, Passed { build, id, site }: &Passed) -> TabVideos {
        let videos = site.videos.iter().map(|video| {
            let link = self.commit_link(address, &build.commit, &video.id);
            let chapters = video.chapters.iter().map(|chapter| TabChapter {
                id: chapter.id.clone(),
                heading: chapter.heading.clone(),
                start: chapter.start,
                link: video_at(&link, &chapter.id, None),
            });
            TabVideo {
                chapters: chapters.collect(),
                seconds: video.seconds,
                still: still_url(id, video),
                id: video.id.clone(),
                title: video.title.clone(),
                link,
            }
        });
        TabVideos {
            commit: build.commit.clone(),
            n: build.n,
            time: iso(build.ended_at.unwrap_or(build.created_at)),
            videos: videos.collect(),
        }
    }
}

/// What the Info dialog says about the videos of `site`.
pub fn info(site: &SiteFile) -> Info {
    let mut voices: Vec<InfoVoices> = Vec::new();
    for SiteVideo { title, narrator, voices: prebuilt, .. } in &site.videos {
        let (title, narrator) = (title.clone(), narrator.clone());
        let others: Vec<_> = prebuilt.iter().filter(|id| **id != narrator).cloned().collect();
        let same = voices.iter_mut().find(|of| of.narrator == narrator && of.others == others);
        match same {
            Some(of) => of.videos.push(title),
            None => voices.push(InfoVoices { videos: vec![title], narrator, others }),
        }
    }
    Info { aula: site.aula.clone(), voices }
}

/// The URL of the picture of `video` of the site with the hash `site`, for a person.
fn still_url(site: &str, video: &SiteVideo) -> String {
    let path = format!("{}/{}", video.id, video.picture);
    SITE_FILE.href(&SiteFilePath { site: site.to_owned(), path })
}

/// The URL of the picture of the published video `video` of the site with the hash `site`, for anyone.
pub fn open_still_url(site: &str, video: &SiteVideo) -> String {
    let (link_id, path) = (video.link_id.clone(), video.picture.clone());
    WATCH_FILE.href(&LinkFilePath { link_id, site: site.to_owned(), path })
}

/// The video `video` of a site, for a page that has its link and the URL `still` of its picture.
pub fn video_of(video: &SiteVideo, link: String, still: String) -> Video {
    Video {
        video: video.id.clone(),
        title: video.title.clone(),
        description: video.description.clone(),
        chapters: video.chapters.len(),
        seconds: video.seconds,
        link,
        still,
    }
}

/// The video link `link` that starts at the paragraph `number` of the chapter `chapter`, or at the start of the
/// chapter (ADR 57).
pub fn video_at(link: &str, chapter: &str, number: Option<usize>) -> String {
    let number = number.map(|number| format!(".{number}")).unwrap_or_default();
    format!("{link}?at={chapter}{number}")
}
