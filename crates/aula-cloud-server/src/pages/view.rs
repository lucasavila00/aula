//! What more than one page reads: the top bar, a project, the check of a commit, and the videos of a
//! build.

use std::collections::{HashMap, HashSet};
use std::io;
use std::ops::Deref;
use std::path::Path;
use std::sync::Arc;

use aula_cloud_contract::{
    BuildRow, BuildState, Check, RepositoryPath, Squashed, TabChapter, TabVideo, TabVideos,
    TopBarAbout, TopBarCommit, TopBarData, TopBarKind, TopBarLevel, TopBarProject, Video,
    VideoLink,
};
use aula_git_server::{Refs, Repository, RepositoryId, Version};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;
use chrono::{DateTime, SecondsFormat, Utc};

use super::{COMPONENT, WebApp};
use crate::records::{Build, current, name_of};
use crate::server::Server;
use crate::session::Person;
use crate::stored::{BuildResult, End, Site};

/// What a request reads first: who asks, and the projects.
pub struct View {
    pub server: Arc<Server>,
    person: Option<Person>,
    code_mode: bool,
    archived: HashSet<String>,
    names: HashMap<String, String>,
    /// The projects that are not archived.
    pub projects: Vec<RepositoryId>,
}

/// Reads the disk or runs git. The other requests go on.
pub fn reading<T>(read: impl FnOnce() -> T) -> T {
    tokio::task::block_in_place(read)
}

/// The answer of a page that does not exist.
pub fn missing(message: impl Into<String>) -> Reply {
    failure(StatusCode::NOT_FOUND, message)
}

/// The link of a project.
pub fn project_href(repository: &str) -> String {
    aula_cloud_contract::REPOSITORY.href(&RepositoryPath { repository: repository.to_owned() }, &())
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
        aula: version.aula.clone(),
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

/// The warning of a site that is behind.
pub fn behind(server: &Server, site: Option<&Site>) -> Option<String> {
    let site = site.filter(|site| is_behind(server, site))?;
    let (made, app) = (&site.aula, &server.web_app.version);
    Some(format!(
        "Made with aula {made}. This app is on {app}, so this video misses newer player features. \
         Update @beff/aula-cli to {app}."
    ))
}

/// A project that a page shows: its git repository.
pub struct Project {
    pub id: String,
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
}

impl View {
    pub async fn of(app: &WebApp, request: &Request) -> Result<Self, crate::answer::Failure> {
        let server = app.server.clone();
        let person = server.person(&request.headers).await?;
        let code_mode = match &person {
            Some(person) => server.code_mode(&person.user).await?,
            None => false,
        };
        let archived = server.archived().await?;
        let names = server.repository_names().await?;
        let mut projects = reading(|| server.repositories.ids())?;
        projects.retain(|id| !archived.contains(id.as_str()));
        Ok(Self { server, person, code_mode, archived, names, projects })
    }

    /// The name of a project: what people read.
    pub fn name_of(&self, repository: &str) -> String {
        name_of(&self.names, repository)
    }

    /// The key of the data of the person who asks. The guard lets only a person through.
    pub fn user(&self) -> &str {
        self.person.as_ref().map_or("", |person| &person.user)
    }

    pub fn is_archived(&self, repository: &str) -> bool {
        self.archived.contains(repository)
    }

    /// The project `id`, or the answer when there is none.
    pub fn project(&self, id: &str) -> Result<Project, Reply> {
        const RULE: &str =
            "An ID has 1 to 63 letters, digits, - and _, and starts with a letter or a digit";
        let repository = RepositoryId::parse(id).ok_or_else(|| missing(RULE))?;
        let found = if self.is_archived(id) {
            None
        } else {
            self.server.project(&repository, self.name_of(id))?
        };
        found.ok_or_else(|| missing(format!("there is no repository {id}")))
    }

    /// The top bar of a page at `path`: it shows the last level.
    fn bar(&self, path: Vec<TopBarLevel>) -> TopBarData {
        let web_app = &self.server.web_app;
        let project = path.first().map(|level| level.href.clone());
        let projects = self.projects.iter().map(|id| TopBarProject {
            name: self.name_of(id.as_str()),
            href: project_href(id.as_str()),
        });
        TopBarData {
            home: "/",
            path,
            projects: projects.filter(|other| Some(&other.href) != project.as_ref()).collect(),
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
        self.bar(vec![level(TopBarKind::Projects, "Projects".to_owned(), "/".to_owned())])
    }

    pub fn bar_of_error(&self) -> TopBarData {
        self.bar(vec![level(TopBarKind::Projects, "Error".to_owned(), "/".to_owned())])
    }

    pub fn bar_of_project(&self, repository: &str) -> TopBarData {
        self.bar(vec![self.project_level(repository)])
    }

    /// The top bar of a page of a video, of the draft `draft` (its branch and its name) or of `main`.
    pub fn bar_of_video(
        &self,
        repository: &str,
        draft: Option<(&str, String)>,
        title: String,
        href: String,
    ) -> TopBarData {
        let draft = draft.map(|(branch, name)| {
            level(TopBarKind::Draft, name, super::drafts::draft_href(repository, branch))
        });
        let video = level(TopBarKind::Video, title, href);
        self.bar([self.project_level(repository)].into_iter().chain(draft).chain([video]).collect())
    }

    fn project_level(&self, repository: &str) -> TopBarLevel {
        level(TopBarKind::Project, self.name_of(repository), project_href(repository))
    }

    /// The row of a build in a list. `versions` are those of its project.
    pub fn row_of(&self, build: &Build, versions: &[Version]) -> BuildRow {
        let version = versions
            .iter()
            .find(|version| build.branch == "main" && version.commit.as_str() == build.commit);
        BuildRow {
            id: build.id.clone(),
            project: build.repository.clone(),
            project_name: self.name_of(&build.repository),
            branch: build.branch.clone(),
            commit: build.commit.clone(),
            n: build.n,
            state: build.state,
            step: step_of(build),
            site: build.site.clone(),
            error: build.error.clone(),
            created_at: build.created_at.clone(),
            queued_at: build.queued_at.clone(),
            ended_at: build.ended_at.clone(),
            time: relative_time(&build.created_at),
            version: version.map(|version| version.number),
        }
    }
}

fn level(kind: TopBarKind, name: String, href: String) -> TopBarLevel {
    TopBarLevel { kind, name, href }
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
    /// The project of a repository. It can be archived.
    pub fn project(&self, id: &RepositoryId, name: String) -> io::Result<Option<Project>> {
        reading(|| {
            let Some(git) = self.repositories.read(id)? else { return Ok(None) };
            Ok(Some(Project { id: id.as_str().to_owned(), name, refs: git.refs()?, git }))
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

    fn passed(&self, build: &Build) -> io::Result<Option<Passed>> {
        let Some(BuildResult { end: End::Passed { videos, .. }, .. }) = self.result(build)? else {
            return Ok(None);
        };
        let site = self.site(build)?;
        let site = site.ok_or_else(|| io::Error::other(format!("{} has no site", build.id)))?;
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
    pub fn video_link(&self, repository: &str, commit: Option<&str>, video: &str) -> String {
        let app = &self.settings.app.url;
        let commit = commit.map(|commit| format!("@{commit}/")).unwrap_or_default();
        format!("{app}/r/{repository}/{commit}{video}/")
    }

    /// The videos of a build, with the links of its commit, or of `main` when `commit` is `None`. Only
    /// a build that passed has videos.
    pub fn videos(&self, build: Option<&Build>, commit: Option<&str>) -> io::Result<Vec<Video>> {
        let Some(build) = build else { return Ok(Vec::new()) };
        let Some(Passed { videos, site }) = self.passed(build)? else { return Ok(Vec::new()) };
        let videos = videos.into_iter().map(|id| {
            let known = site.video(&id).ok_or_else(|| no_video(build, &id))?;
            Ok(Video {
                title: known.title.clone(),
                description: known.description.clone(),
                chapters: known.chapters,
                link: self.video_link(&build.repository, commit, &id),
                still: still_url(&build.repository, &known.thumbnail),
                video: id,
            })
        });
        videos.collect()
    }

    /// The videos of a build that passed, for the tab Videos: each with the start of its chapters.
    pub fn tab_videos(&self, build: &Build) -> io::Result<Option<TabVideos>> {
        let result = self.result(build)?.map(|result| result.end);
        let Some(End::Passed { snapshot, .. }) = result else { return Ok(None) };
        let site = self.site(build)?;
        let videos = snapshot.videos.into_iter().map(|video| {
            let known = site.as_ref().and_then(|site| site.video(&video.id));
            let known = known.ok_or_else(|| no_video(build, &video.id))?;
            let link = self.video_link(&build.repository, Some(&build.commit), &video.id);
            // The end of the chapters so far, while the length of each is known.
            let mut end = Some(0.0);
            let chapters = video.chapters.into_iter().map(|chapter| {
                let start = end;
                end = start.zip(chapter.seconds).map(|(start, seconds)| start + seconds);
                let link = video_at(&link, start);
                TabChapter { id: chapter.id, heading: chapter.heading, start, link }
            });
            Ok(TabVideo {
                chapters: chapters.collect(),
                seconds: end,
                still: still_url(&build.repository, &known.thumbnail),
                id: video.id,
                title: video.title,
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
    io::Error::other(format!("the site of the build {} has no video {video}", build.id))
}

fn still_url(repository: &str, name: &Path) -> String {
    let name = name.to_string_lossy();
    let name = percent_encoding::utf8_percent_encode(&name, COMPONENT);
    format!("/stills/{repository}/{name}")
}

/// A video link that starts at `seconds`.
pub fn video_at(link: &str, seconds: Option<f64>) -> String {
    seconds
        .map_or_else(|| link.to_owned(), |seconds| format!("{link}?t={}", seconds.max(0.0).floor()))
}

/// The links of `videos`.
pub fn links_of(videos: Vec<Video>) -> Vec<VideoLink> {
    let links = videos.into_iter();
    links.map(|Video { video, title, link, .. }| VideoLink { video, title, link }).collect()
}
