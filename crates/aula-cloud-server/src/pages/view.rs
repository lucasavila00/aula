//! What more than one page reads: the top bar, a project, the check of a commit, and the videos of a
//! build.

use std::io;
use std::ops::Deref;
use std::sync::Arc;

use aula_cloud_contract::{
    BuildRow, BuildState, COMMIT_VIDEO, Check, CommitVideoPath, DoneBy, DraftState, Info,
    InfoVoices, LOGIN, MCP, PageHead, ProjectHead, ProjectPath, STILL, Squashed, StillPath,
    TabChapter, TabVideo, TabVideos, TopBarAbout, TopBarCommit, TopBarData, TopBarLevel, TopBarUp,
    VIDEO, Video, VideoLink, VideoPath, VideoQuery, Visibility,
};
use aula_contract::BuildVideo;
use aula_git_server::{CommitId, Refs, Repository, Version};
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use chrono::{DateTime, SecondsFormat, Utc};

use super::drafts::{draft_href, state_of};
use super::projects::head_of;
use crate::activity::platform;
use crate::answer::Failure;
use crate::projects::{Address, Closed, ProjectId, ProjectRow, Unarchived};
use crate::records::{Build, current};
use crate::server::Server;
use crate::sign_in::Person;
use crate::stored::{BuildResult, End, Said, Site};

/// What a request reads first: who asks.
pub struct View {
    pub server: Arc<Server>,
    pub person: Person,
}

/// Reads the disk or runs git. The other requests go on.
pub fn reading<T>(read: impl FnOnce() -> T) -> T {
    tokio::task::block_in_place(read)
}

/// The head of a page with the title `parts`: the name of the thing first, then the project.
pub fn head(parts: &[&str]) -> PageHead {
    let title = parts.iter().chain(&["aula-cloud"]).copied().collect::<Vec<_>>().join(" · ");
    PageHead { title, description: None }
}

/// The first line of the message of a commit, and the other lines.
pub fn subject_and_body(message: &str) -> (String, String) {
    let (subject, body) = message.split_once('\n').unwrap_or((message, ""));
    let subject = Some(subject.trim()).filter(|subject| !subject.is_empty());
    (subject.unwrap_or("(no message)").to_owned(), body.trim().to_owned())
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

/// A time of git as the web app reads it: `2026-12-18T14:05:00.000Z`.
pub fn iso_time(seconds: i64) -> String {
    let time = DateTime::<Utc>::from_timestamp(seconds, 0).unwrap_or_default();
    time.to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// A time of the database as "just now", "3 min ago", "2 h ago" or "4 d ago".
pub fn relative_time(time: &str) -> String {
    let Ok(at) = DateTime::parse_from_rfc3339(time) else { return time.to_owned() };
    let minutes = Utc::now().signed_duration_since(at).num_minutes();
    match minutes {
        ..1 => "just now".to_owned(),
        1..60 => format!("{minutes} min ago"),
        60..1440 => format!("{} h ago", minutes / 60),
        _ => format!("{} d ago", minutes / 1440),
    }
}

/// The version of the pages.
pub fn version_of(version: &Version) -> aula_cloud_contract::Version {
    aula_cloud_contract::Version {
        number: version.number,
        title: version.title.clone(),
        draft: version.draft.clone(),
        source: version.source.to_string(),
        base: version.base.as_ref().map(ToString::to_string),
        published_by: version.published_by.clone(),
        squashed: version.squashed.iter().map(squashed_of).collect(),
        date: iso_time(version.time),
        commit: version.commit.to_string(),
    }
}

pub fn squashed_of(squashed: &aula_git_server::Squashed) -> Squashed {
    Squashed { commit: squashed.commit.to_string(), subject: squashed.subject.clone() }
}

/// A project that a page shows, with its git repository.
pub struct Project {
    pub id: ProjectId,
    /// The main address.
    pub address: Address,
    pub name: String,
    pub visibility: Visibility,
    /// Who set the visibility. `None`: nobody changed it.
    pub visibility_set: Option<DoneBy>,
    /// Who archived it. `None`: it is not archived. A function that writes takes an [`Unarchived`] project.
    pub archived: Option<DoneBy>,
    pub refs: Refs,
    git: Repository,
}

impl Deref for Project {
    type Target = Repository;

    fn deref(&self) -> &Repository {
        &self.git
    }
}

impl Project {
    pub fn versions(&self) -> io::Result<Vec<Version>> {
        reading(|| self.git.versions(&self.refs))
    }

    /// The branch, a draft or `main`, that has the head `commit`.
    pub fn branch_at(&self, commit: &str) -> Option<&str> {
        self.refs.branches().find(|(_, head)| head.as_str() == commit).map(|(branch, _)| branch)
    }

    /// Each draft, open or not, and its head.
    pub fn drafts(&self) -> impl Iterator<Item = (&str, &CommitId)> {
        self.refs.branches().filter(|(branch, _)| *branch != "main")
    }

    /// The number of the drafts that are open.
    pub fn open_drafts(&self) -> usize {
        let open = |branch, head| matches!(state_of(self, branch, head), DraftState::Open);
        self.drafts().filter(|(branch, head)| open(branch, head)).count()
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
        let row = self.server.readable(address, self.person.in_web_app()).await?;
        let found = row.map(|row| self.server.open_project(row)).transpose()?.flatten();
        found.ok_or_else(|| missing(Closed::Missing.why(address)))
    }

    /// The project that `address` opens, for an action that writes or a page that only writes, or the answer when there is none. It is never
    /// archived.
    pub async fn unarchived(&self, address: &str) -> Result<Unarchived<Project>, Reply> {
        let found = match self.server.unarchived(address, self.person.in_web_app()).await? {
            Ok(row) => row.open(&self.server)?,
            Err(Closed::Archived) => {
                return Err(failure(StatusCode::FORBIDDEN, Closed::Archived.why(address)));
            }
            Err(Closed::Missing) => None,
        };
        found.ok_or_else(|| missing(Closed::Missing.why(address)))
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
        format!("{}{}", self.server.settings.app.url, MCP.href(&()))
    }

    /// The head of a tab of a project.
    pub async fn head_of(&self, project: &Project) -> Result<ProjectHead, Reply> {
        let published = self.server.published(project).await?;
        Ok(head_of(&self.server, project, published.as_ref()))
    }

    /// The rows of the builds of a project. `versions` are those of the project.
    pub fn rows_of(project: &Project, builds: &[Build], versions: &[Version]) -> Vec<BuildRow> {
        let row = |build| Self::row_of(&project.address, &project.name, build, versions);
        builds.iter().map(row).collect()
    }

    /// The row of a build in a list. `address`, `name` and `versions` are those of its project.
    pub fn row_of(address: &Address, name: &str, build: &Build, versions: &[Version]) -> BuildRow {
        let version = versions
            .iter()
            .find(|version| build.branch == "main" && version.commit.as_str() == build.commit);
        BuildRow {
            id: build.name(address),
            address: address.to_string(),
            project_name: name.to_owned(),
            branch: build.branch.clone(),
            commit: build.commit.clone(),
            n: build.n,
            state: build.state,
            place: build.place,
            step: step_of(build),
            site: build.site.clone(),
            error: build.error.clone(),
            warning_count: build.warnings,
            person: build.person.clone(),
            platform: platform(&build.platform),
            milliseconds: milliseconds_of(build),
            created_at: build.created_at.clone(),
            queued_at: build.queued_at.clone(),
            ended_at: build.ended_at.clone(),
            time: relative_time(&build.created_at),
            version: version.map(|version| version.number),
        }
    }
}

/// How long a build ran, or runs or waits until now.
pub fn milliseconds_of(build: &Build) -> Option<i64> {
    let time = |time: &String| DateTime::parse_from_rfc3339(time).ok().map(|at| at.to_utc());
    let waits = build.place.is_some().then_some(&build.created_at);
    let start = build.started_at.as_ref().or(waits).and_then(time)?;
    let end = build.ended_at.as_ref().map_or_else(|| Some(Utc::now()), time)?;
    Some((end - start).num_milliseconds())
}

/// What a build that is not ended does.
fn step_of(build: &Build) -> Option<String> {
    match build.state {
        BuildState::Accepted => Some("Not started".to_owned()),
        BuildState::Queued => Some("In the queue".to_owned()),
        _ => build.step.clone(),
    }
}

/// A build that passed, with the record of its site. A request finds it one time and passes it on: only
/// [`Server::passed`] reads the record.
pub struct Passed {
    pub build: Build,
    /// The id of its site.
    pub id: String,
    pub site: Site,
}

/// The reads of git and of the stored files of the builds.
impl Server {
    /// A project with its git repository. It can be archived.
    pub fn open_project(&self, project: ProjectRow) -> io::Result<Option<Project>> {
        let ProjectRow { id, address, name, archived, visibility, visibility_set } = project;
        reading(|| {
            let Some(git) = self.repositories.read(id.repository())? else { return Ok(None) };
            let refs = git.refs()?;
            Ok(Some(Project { id, address, name, visibility, visibility_set, archived, refs, git }))
        })
    }

    /// The result of a build that is ended. The database says how a build ended: a build that passed and
    /// lost files is stopped, and its result can still be there.
    pub fn result(&self, build: &Build) -> io::Result<Option<BuildResult>> {
        let passed = build.state == BuildState::Passed;
        let result = reading(|| self.files.result(&build.id))?;
        Ok(result.filter(|result| matches!(result.end, End::Passed { .. }) == passed))
    }

    /// The build `build` with its site, when it passed.
    pub fn passed(&self, build: Option<&Build>) -> io::Result<Option<Passed>> {
        let Some((build, id)) = build.and_then(|build| Some((build, build.site.clone()?))) else {
            return Ok(None);
        };
        let site = reading(|| self.files.site(&id))?;
        Ok(site.map(|site| Passed { build: build.clone(), id, site }))
    }

    /// The published version of a project: the build that passed of the commit `main`.
    pub async fn published(&self, project: &Project) -> Result<Option<Passed>, Failure> {
        let Some(main) = project.refs.main() else { return Ok(None) };
        let builds = self.builds_of(&project.id, main.as_str()).await?;
        Ok(self.passed(current(&builds))?)
    }

    /// What the videos of the build `build` say, when it passed.
    pub fn said_of(&self, build: Option<&Build>) -> io::Result<Option<Said>> {
        let result = build.map(|build| self.result(build)).transpose()?.flatten();
        Ok(result.and_then(|result| result.end.said()))
    }

    /// The check of a commit: its newest build that passed, or else its newest build. `None`: it has no build.
    pub fn check(&self, builds: &[Build]) -> io::Result<Option<Check>> {
        let Some(shown) = current(builds).or_else(|| builds.first()) else { return Ok(None) };
        let errors = if shown.state == BuildState::Passed || shown.is_active() {
            None
        } else {
            let result = self.result(shown)?;
            let errors = result.as_ref().and_then(|result| result.end.errors());
            Some(errors.or(shown.error.as_deref()).unwrap_or_default().to_owned())
        };
        Ok(Some(Check {
            commit: shown.commit.clone(),
            n: shown.n,
            state: shown.state,
            place: shown.place,
            warning_count: shown.warnings,
            errors,
        }))
    }

    /// The link of a video: of a commit, or of `main` when `commit` is `None`.
    pub fn video_link(&self, address: &Address, commit: Option<&str>, video: &str) -> String {
        format!("{}{}", self.settings.app.url, video_href(address, commit, video))
    }

    /// The link of the page of a draft.
    pub fn draft_link(&self, address: &Address, branch: &str) -> String {
        format!("{}{}", self.settings.app.url, draft_href(address, branch))
    }

    /// `videos` of a site of the project at `address`, with the links of its commit, or of `main` when `commit`
    /// is `None`.
    pub fn videos<'a>(
        &self,
        address: &Address,
        videos: impl IntoIterator<Item = &'a BuildVideo>,
        commit: Option<&str>,
    ) -> Vec<Video> {
        let video = |video: &BuildVideo| Video {
            video: video.id.clone(),
            title: video.title.clone(),
            description: video.description.clone(),
            chapters: video.chapters,
            link: self.video_link(address, commit, &video.id),
            still: still_url(address, video),
        };
        videos.into_iter().map(video).collect()
    }

    /// The videos of a build of the project at `address`, for the tab Videos. `said` is what they say.
    pub fn tab_videos(
        &self,
        address: &Address,
        passed: &Passed,
        said: &Said,
    ) -> io::Result<TabVideos> {
        let Passed { build, site, .. } = passed;
        let videos = said.snapshot.videos.iter().map(|video| {
            let known = site.video(&video.id).ok_or_else(|| no_video(build, &video.id))?;
            let link = self.video_link(address, Some(&build.commit), &video.id);
            let starts = said.video(&video.id).ok_or_else(|| no_video(build, &video.id))?.starts();
            let chapters = video.chapters.iter().zip(&starts.chapters).map(|(chapter, start)| {
                let link = video_at(&link, &chapter.id, None);
                let (id, heading) = (chapter.id.clone(), chapter.heading.clone());
                TabChapter { id, heading, start: *start, link }
            });
            Ok(TabVideo {
                chapters: chapters.collect(),
                seconds: starts.end,
                still: still_url(address, known),
                id: video.id.clone(),
                title: video.title.clone(),
                link,
            })
        });
        Ok(TabVideos {
            commit: build.commit.clone(),
            n: build.n,
            time: build.ended_at.as_ref().unwrap_or(&build.created_at).clone(),
            videos: videos.collect::<io::Result<_>>()?,
        })
    }
}

/// What the Info dialog says about the videos of `site`.
pub fn info(site: &Site) -> Info {
    let mut voices: Vec<InfoVoices> = Vec::new();
    for BuildVideo { title, narrator, prebuilt_voices, .. } in &site.videos {
        let (title, narrator) = (title.clone(), narrator.clone());
        let others: Vec<_> =
            prebuilt_voices.iter().filter(|id| **id != narrator).cloned().collect();
        let same = voices.iter_mut().find(|of| of.narrator == narrator && of.others == others);
        match same {
            Some(of) => of.videos.push(title),
            None => voices.push(InfoVoices { videos: vec![title], narrator, others }),
        }
    }
    Info { aula: site.aula.clone(), voices }
}

fn no_video(build: &Build, video: &str) -> io::Error {
    io::Error::other(format!("the site of the build {} has no video {video}", build.id.key()))
}

/// The URL of the thumbnail of a video.
pub fn still_url(address: &Address, video: &BuildVideo) -> String {
    let name = video.thumbnail.clone().unwrap_or_default();
    STILL.href(&StillPath { address: address.to_string(), name })
}

/// The path of the page of a video: of a commit, or of `main` when `commit` is `None`.
pub fn video_href(address: &Address, commit: Option<&str>, video: &str) -> String {
    let (address, video, query) = (address.to_string(), video.to_owned(), VideoQuery { at: None });
    match commit {
        Some(commit) => {
            let commit = commit.to_owned();
            COMMIT_VIDEO.href(&CommitVideoPath { address, commit, video }, &query)
        }
        None => VIDEO.href(&VideoPath { address, video }, &query),
    }
}

/// The video link `link` that starts at the sentence `number` of the chapter `chapter`, or at the start of the
/// chapter (ADR 57).
pub fn video_at(link: &str, chapter: &str, number: Option<usize>) -> String {
    let number = number.map(|number| format!(".{number}")).unwrap_or_default();
    format!("{link}?at={chapter}{number}")
}

/// The links of `videos`.
pub fn links_of(videos: Vec<Video>) -> Vec<VideoLink> {
    let links = videos.into_iter();
    links.map(|Video { video, title, link, .. }| VideoLink { video, title, link }).collect()
}
