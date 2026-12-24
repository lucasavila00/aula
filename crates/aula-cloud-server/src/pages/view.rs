//! What more than one page reads: the top bar, a project, the check of a commit, and the videos of a
//! build.

use std::io;
use std::ops::Deref;
use std::sync::Arc;

use aula_cloud_contract::{
    BuildRow, BuildState, Check, DraftState, Info, InfoVoices, ProjectHead, ProjectPath, Squashed,
    TabChapter, TabVideo, TabVideos, TopBarAbout, TopBarCommit, TopBarData, TopBarUp, Video,
    VideoLink,
};
use aula_contract::BuildVideo;
use aula_git_server::{CommitId, Refs, Repository, Version};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;
use chrono::{DateTime, SecondsFormat, Utc};

use super::drafts::state_of;
use super::projects::{head_of, published};
use super::{COMPONENT, WebApp};
use crate::answer::Failure;
use crate::projects::{Address, ProjectId, ProjectRow};
use crate::records::{Build, current};
use crate::server::Server;
use crate::sign_in::Person;
use crate::stored::{BuildResult, End, Site};

/// What a request reads first: who asks.
pub struct View {
    pub server: Arc<Server>,
    person: Option<Person>,
    code_mode: bool,
}

/// Reads the disk or runs git. The other requests go on.
pub fn reading<T>(read: impl FnOnce() -> T) -> T {
    tokio::task::block_in_place(read)
}

/// The answer of a page that does not exist.
pub fn missing(message: impl Into<String>) -> Reply {
    failure(StatusCode::NOT_FOUND, message)
}

/// The path of the pages of a project, at its main address.
pub fn path_of(address: &Address) -> ProjectPath {
    ProjectPath { address: address.to_string() }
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

/// Whether a site was made with an older aula than that of this server.
pub fn is_behind(server: &Server, site: &Site) -> bool {
    let parts = |version: &str| {
        let numbers: Option<Vec<u64>> = version.split('.').map(|part| part.parse().ok()).collect();
        numbers.filter(|numbers| numbers.len() == 3)
    };
    parts(&site.aula).zip(parts(&server.web_app.version)).is_some_and(|(made, app)| made < app)
}

/// The warning to the agent for a site that is behind.
pub fn behind(server: &Server, site: Option<&Site>) -> Option<String> {
    let site = site.filter(|site| is_behind(server, site))?;
    let (made, app) = (&site.aula, &server.web_app.version);
    Some(format!(
        "Made with aula {made}. This app is on {app}, so this video misses newer player features. \
         Update @beff/aula-cli to {app}."
    ))
}

/// A project that a page shows, with its git repository.
pub struct Project {
    pub id: ProjectId,
    /// The main address.
    pub address: Address,
    pub name: String,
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

impl View {
    /// The view of the person who asks.
    pub async fn of(app: &WebApp, request: &Request) -> Result<Self, Reply> {
        let person = app.person(request).await?;
        Ok(Self::with(app, Some(person)).await?)
    }

    /// The view of `person`: `None` only for the page of an error.
    pub async fn with(app: &WebApp, person: Option<Person>) -> Result<Self, Failure> {
        let server = app.server.clone();
        let code_mode = match &person {
            Some(person) => server.code_mode(&person.user).await?,
            None => false,
        };
        Ok(Self { server, person, code_mode })
    }

    /// The key of the data of the person who asks. The guard lets only a person through.
    pub fn user(&self) -> &str {
        self.person.as_ref().map_or("", |person| &person.user)
    }

    /// The sign-in of the person who asks: 0 is no sign-in.
    pub fn sign_in(&self) -> i64 {
        self.person.as_ref().map_or(0, |person| person.sign_in)
    }

    /// The project that `address` opens, or the answer when there is none.
    pub async fn project(&self, address: &str) -> Result<Project, Reply> {
        let row = self.server.project_at(address).await?.filter(|row| !row.archived);
        let found = row.map(|row| self.server.open_project(row)).transpose()?.flatten();
        found.ok_or_else(|| missing(format!("there is no project {address}")))
    }

    /// The top bar of a page below `up`.
    fn bar(&self, up: Option<TopBarUp>) -> TopBarData {
        let web_app = &self.server.web_app;
        TopBarData {
            home: "/",
            up,
            draft: None,
            user: self.person.as_ref().map(|person| person.user.clone()),
            email: self.person.as_ref().and_then(|person| person.email.clone()),
            code_mode: self.code_mode,
            about: TopBarAbout {
                name: "aula-cloud",
                version: web_app.version.clone(),
                commit: TopBarCommit {
                    hash: web_app.commit.clone(),
                    href: format!("https://github.com/lucasavila00/aula/commit/{}", web_app.commit),
                },
            },
            sign_in: None,
        }
    }

    /// The top bar of a page of all the projects.
    pub fn bar_of_home(&self) -> TopBarData {
        self.bar(None)
    }

    /// The top bar of a page below the list of the projects: a tab of a project, or an error.
    pub fn bar_of_project(&self) -> TopBarData {
        self.bar(Some(TopBarUp { project: None, href: "/".to_owned() }))
    }

    /// The top bar of a page below a project. `href` is the tab of the project that has the page.
    pub fn bar_in_project(&self, project: &Project, href: String) -> TopBarData {
        self.bar(Some(TopBarUp { project: Some(project.name.clone()), href }))
    }

    /// The URL of the MCP server of the app.
    pub fn connector(&self) -> String {
        format!("{}/mcp", self.server.settings.app.url)
    }

    /// The head of a tab of a project.
    pub async fn head_of(&self, project: &Project) -> Result<ProjectHead, Reply> {
        Ok(head_of(&self.server, project, &published(&self.server, project).await?))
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
            step: step_of(build),
            site: build.site.clone(),
            error: build.error.clone(),
            warning_count: build.warnings,
            created_at: build.created_at.clone(),
            queued_at: build.queued_at.clone(),
            ended_at: build.ended_at.clone(),
            time: relative_time(&build.created_at),
            version: version.map(|version| version.number),
            draft: version.map(|version| version.draft.clone()),
        }
    }
}

/// What a build that is not ended does.
fn step_of(build: &Build) -> Option<String> {
    match build.state {
        BuildState::Accepted => Some("Not started".to_owned()),
        BuildState::Queued => Some("In the queue".to_owned()),
        _ => build.step.clone(),
    }
}

/// The videos of a build that passed, from its result and its site.
struct Passed {
    videos: Vec<String>,
    site: Site,
}

/// The reads of git and of the stored files of the builds.
impl Server {
    /// A project with its git repository. It can be archived.
    pub fn open_project(&self, project: ProjectRow) -> io::Result<Option<Project>> {
        let ProjectRow { id, address, name, .. } = project;
        reading(|| {
            let Some(git) = self.repositories.read(id.repository())? else { return Ok(None) };
            Ok(Some(Project { id, address, name, refs: git.refs()?, git }))
        })
    }

    /// The result of a build that is ended. The database says how a build ended: a build that passed and
    /// lost files is stopped, and its result can still be there.
    pub fn result(&self, build: &Build) -> io::Result<Option<BuildResult>> {
        let passed = build.state == BuildState::Passed;
        let result = reading(|| self.files.result(&build.id))?;
        Ok(result.filter(|result| matches!(result.end, End::Passed { .. }) == passed))
    }

    /// The site of a build that passed.
    pub fn site(&self, build: &Build) -> io::Result<Option<Site>> {
        let Some(site) = &build.site else { return Ok(None) };
        reading(|| self.files.site(site))
    }

    /// What the Info dialog says about the videos of a build that passed.
    pub fn info(&self, build: Option<&Build>) -> io::Result<Option<Info>> {
        let Some(build) = build.filter(|build| build.state == BuildState::Passed) else {
            return Ok(None);
        };
        let Some(site) = self.site(build)? else { return Ok(None) };
        let mut voices: Vec<InfoVoices> = Vec::new();
        for BuildVideo { title, narrator, pre_narrators, .. } in site.videos {
            let others: Vec<_> = pre_narrators.into_iter().filter(|id| *id != narrator).collect();
            let same = voices.iter_mut().find(|of| of.narrator == narrator && of.others == others);
            match same {
                Some(of) => of.videos.push(title),
                None => voices.push(InfoVoices { videos: vec![title], narrator, others }),
            }
        }
        Ok(Some(Info { aula: site.aula, voices }))
    }

    fn passed(&self, build: &Build) -> io::Result<Option<Passed>> {
        let Some(BuildResult { end: End::Passed { videos, .. }, .. }) = self.result(build)? else {
            return Ok(None);
        };
        let site = self.site(build)?;
        let site =
            site.ok_or_else(|| io::Error::other(format!("{} has no site", build.id.key())))?;
        Ok(Some(Passed { videos, site }))
    }

    /// The check of a commit: of its newest build that passed, or else of its newest build.
    pub fn check(&self, builds: &[Build]) -> io::Result<Check> {
        let Some(shown) = current(builds).or_else(|| builds.first()) else {
            return Ok(Check::None);
        };
        if shown.state == BuildState::Passed {
            return Ok(Check::Passed);
        }
        if shown.is_active() {
            return Ok(Check::Building { step: step_of(shown).filter(|step| !step.is_empty()) });
        }
        let result = self.result(shown)?;
        let errors = result.as_ref().and_then(|result| result.end.errors());
        let errors = errors.or(shown.error.as_deref()).unwrap_or_default().to_owned();
        Ok(match shown.state {
            BuildState::Failed => Check::Failed { errors },
            BuildState::Refused => Check::Refused { errors },
            _ => Check::Stopped { errors },
        })
    }

    /// The link of a video: of a commit, or of `main` when `commit` is `None`.
    pub fn video_link(&self, address: &Address, commit: Option<&str>, video: &str) -> String {
        let app = &self.settings.app.url;
        let commit = commit.map(|commit| format!("@{commit}/")).unwrap_or_default();
        format!("{app}/r/{address}/{commit}{video}/")
    }

    /// The videos of a build of the project at `address`, with the links of its commit, or of `main` when
    /// `commit` is `None`. Only a build that passed has videos.
    pub fn videos(
        &self,
        address: &Address,
        build: Option<&Build>,
        commit: Option<&str>,
    ) -> io::Result<Vec<Video>> {
        let Some(build) = build else { return Ok(Vec::new()) };
        let Some(Passed { videos, site }) = self.passed(build)? else { return Ok(Vec::new()) };
        let videos = videos.into_iter().map(|id| {
            let known = site.video(&id).ok_or_else(|| no_video(build, &id))?;
            Ok(Video {
                title: known.title.clone(),
                description: known.description.clone(),
                chapters: known.chapters,
                link: self.video_link(address, commit, &id),
                still: still_url(address, known),
                video: id,
            })
        });
        videos.collect()
    }

    /// The videos of a build of the project at `address` that passed, for the tab Videos.
    pub fn tab_videos(&self, address: &Address, build: &Build) -> io::Result<Option<TabVideos>> {
        let result = self.result(build)?.map(|result| result.end);
        let Some(End::Passed { said, .. }) = result else { return Ok(None) };
        let site = self.site(build)?;
        let videos = said.snapshot.videos.iter().map(|video| {
            let known = site.as_ref().and_then(|site| site.video(&video.id));
            let known = known.ok_or_else(|| no_video(build, &video.id))?;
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
        Ok(Some(TabVideos {
            commit: build.commit.clone(),
            n: build.n,
            time: build.ended_at.as_ref().unwrap_or(&build.created_at).clone(),
            videos: videos.collect::<io::Result<_>>()?,
        }))
    }
}

fn no_video(build: &Build, video: &str) -> io::Error {
    io::Error::other(format!("the site of the build {} has no video {video}", build.id.key()))
}

fn still_url(address: &Address, video: &BuildVideo) -> String {
    let name = video.thumbnail.as_deref().unwrap_or_default();
    let name = percent_encoding::utf8_percent_encode(name, COMPONENT);
    format!("/stills/{address}/{name}")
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
