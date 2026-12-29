//! The runs: those of the lists, the one that a person or an agent names by its number, and their pages.
//! `aula_cloud_store::runs` stops a run and moves it, and `aula_cloud_store::tasks` retries its build or its download.

use aula_cloud_contract::{PageAfter, RUN, RunPath, RunState};
use aula_cloud_store::downloads::{Options, captions};
use aula_cloud_store::orgs::OrgId;
use aula_cloud_store::projects::{Owner, Project, ProjectId, Unarchived};
use aula_cloud_store::records::StateColumn;
use aula_cloud_store::runs::{Run, RunId, why};
use aula_cloud_store::tasks::TaskId;
use chrono::{DateTime, Utc};

use crate::answer::Failure;
use crate::levels::Reader;
use crate::paging::{Asked, asked, page_after};
use crate::projects::Closed;
use crate::server::Server;

/// The most runs of a page of their list.
const RUNS_OF_PAGE: usize = 50;

/// A run of a project that the person can read.
pub struct ReadRun {
    pub run: Run,
    pub project: Project,
}

impl ReadRun {
    /// The project, when it is not archived, for what makes a new run. Or why it makes none.
    pub fn unarchived(&self) -> Result<Unarchived<Project>, String> {
        let open = Owner::of(self.project.clone()).open();
        open.ok_or_else(|| Closed::Archived.why(&self.project.path()))
    }
}

/// A run in a list, with what a person reads of its build or its download.
pub struct ListedRun {
    pub id: RunId,
    pub task: TaskId,
    pub project: ProjectId,
    /// The MP4 file that it makes, for a person: `Bond prices, v12, George, 1080p, 60 fps`. `None`: it makes a build.
    pub file: Option<String>,
    /// The commit of the build, or of the video of the download. The next two are of it.
    pub commit: String,
    pub branch: String,
    pub subject: String,
    pub state: RunState,
    /// The place of a run that waits: 1 for the next one that starts. It counts the runs of all the projects.
    pub place: Option<i64>,
    pub percent: Option<i64>,
    pub step: Option<String>,
    /// Why it did not pass, in one line.
    pub why: Option<String>,
    /// The hash of its report, when it ended.
    pub report: Option<String>,
    pub warnings: i64,
    /// The email of the person who asked for it.
    pub person: String,
    /// The column `platform`.
    pub platform: String,
    pub created_at: DateTime<Utc>,
    pub started_at: Option<DateTime<Utc>>,
    pub ended_at: Option<DateTime<Utc>>,
    /// The email of the person who stopped it.
    pub stopped_by: Option<String>,
}

/// The runs of the end of a query, which can name each column of `runs` and `tasks`.
macro_rules! runs {
    ($($end:literal)+ $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT runs.id AS "id: RunId", tasks.id AS "task: TaskId", project AS "project: ProjectId",
                 downloads.title AS "title?", downloads.narrator AS "narrator?", downloads.height AS "height?",
                 downloads.fps AS "fps?", downloads.captions AS "captions?",
                 (SELECT name FROM build_names WHERE build_names.build = builds.task) AS "version!",
                 builds."commit", branch, subject, state AS "state: StateColumn",
                 (SELECT place FROM queue WHERE queue.run = runs.id) AS place, percent, step, error, report, warnings,
                 (SELECT email FROM people WHERE people.id = asked_by) AS "person!",
                 platform, created_at, started_at, ended_at,
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by
               FROM runs JOIN tasks ON tasks.id = runs.task LEFT JOIN downloads ON downloads.task = tasks.id
                 JOIN builds ON builds.task = COALESCE(downloads.build, tasks.id) "# $(+ $end)+
            $(, $value)*
        )
        .map(|row| {
            let options = row.narrator.zip(row.height).zip(row.fps).zip(row.captions);
            let options = options.map(|(((narrator, height), fps), column)| {
                Options { narrator, height, fps, captions: captions(&column) }.text()
            });
            let file = row.title.zip(options);
            ListedRun {
                id: row.id,
                task: row.task,
                project: row.project,
                file: file.map(|(title, options)| format!("{title}, {}, {options}", row.version)),
                commit: row.commit,
                branch: row.branch,
                subject: row.subject,
                state: row.state.into(),
                place: row.place,
                percent: row.percent,
                step: row.step,
                why: why(row.stopped_by.as_deref(), row.error.as_deref()),
                report: row.report,
                warnings: row.warnings,
                person: row.person,
                platform: row.platform,
                created_at: row.created_at,
                started_at: row.started_at,
                ended_at: row.ended_at,
                stopped_by: row.stopped_by,
            }
        })
    };
}

/// The runs of [`Server::ended_runs`], with the end of the query. The words are in the texts of a row of the list. A list of one
/// project does not name it.
macro_rules! ended_runs {
    ($end:literal, $project:expr, $org:expr, $words:expr, $run:expr, $many:expr) => {
        runs!(
            "WHERE state NOT IN ('queued', 'running') AND (project = $1
               OR ($1 IS NULL AND project IN (SELECT id FROM projects WHERE org = $2 AND archived_at IS NULL)))
             AND has_words($3, 'Run ' || runs.id,
               CASE WHEN downloads.task IS NULL THEN 'Build ' || tasks.id || ' ' || subject
               ELSE concat_ws(' ', 'Download', tasks.id, downloads.title,
                 (SELECT name FROM build_names WHERE build_names.build = builds.task),
                 split_part(downloads.narrator, '/', -1), downloads.height || 'p', downloads.fps || ' fps') END,
               (SELECT name FROM projects WHERE $1 IS NULL AND projects.id = project), branch,
               (SELECT email FROM people WHERE people.id = asked_by))"
            $end,
            $project,
            $org,
            $words,
            $run,
            $many,
        )
    };
}

/// The page of the run `id` of `project`.
pub fn run_href(project: &Project, id: RunId) -> String {
    RUN.href(&run_path(project, id), &())
}

/// The path of the page of the run `id` of `project`.
pub fn run_path(project: &Project, id: RunId) -> RunPath {
    let Project { org, address, .. } = project;
    RunPath { org: org.to_string(), address: address.to_string(), run: id.key() }
}

impl Server {
    /// The run with the number `number`, when one of `readers` can read its project. A number is easy to guess: a run of
    /// another project has the same answer as no run.
    pub async fn run(
        &self,
        number: i64,
        readers: &[Reader],
    ) -> Result<Result<ReadRun, String>, Failure> {
        if let Some(run) = self.store.run(RunId::of(number)).await? {
            for reader in readers {
                let projects = self.readable_projects(reader).await?;
                if let Some(project) = projects.into_iter().find(|one| one.id == run.task.project) {
                    return Ok(Ok(ReadRun { run, project }));
                }
            }
        }
        Ok(Err(format!("there is no run {number} in the projects that you can read")))
    }

    /// Whether a page offers to retry the build or the download of the run `id` of `project`: the run is its newest one, and Retry
    /// works. An archived project takes no run.
    pub async fn retryable(&self, project: &Project, id: RunId) -> Result<bool, Failure> {
        if project.archived.is_some() {
            return Ok(false);
        }
        let run = self.store.run(id).await?.ok_or_else(|| format!("there is no run {id}"))?;
        Ok(run.next.is_none() && self.store.can_retry(&run.task).await?)
    }

    /// The run `id` of `project`.
    pub async fn listed_run(
        &self,
        project: &ProjectId,
        id: RunId,
    ) -> sqlx::Result<Option<ListedRun>> {
        runs!("WHERE project = $1 AND runs.id = $2", project.key(), id.key())
            .fetch_optional(&self.store.database)
            .await
    }

    /// The runs of the builds and the downloads `tasks`, newest first.
    pub async fn runs_of(&self, tasks: &[TaskId]) -> sqlx::Result<Vec<ListedRun>> {
        let tasks: Vec<_> = tasks.iter().map(|task| task.key()).collect();
        runs!("WHERE tasks.id = ANY($1) ORDER BY runs.id DESC", &tasks)
            .fetch_all(&self.store.database)
            .await
    }

    /// The runs that are not ended, of all the organizations: those that run, then those that wait, in their order.
    pub async fn queue(&self) -> sqlx::Result<Vec<ListedRun>> {
        runs!(
            "WHERE state IN ('queued', 'running') ORDER BY place NULLS FIRST, started_at, runs.id"
        )
        .fetch_all(&self.store.database)
        .await
    }

    /// The page at `cursor` of the runs that ended and have `words`, newest first, or why there is none. They are of one project, or
    /// of all the projects of `org` that are not archived.
    pub async fn ended_runs(
        &self,
        org: &OrgId,
        project: Option<&ProjectId>,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<PageAfter<ListedRun>, String>, Failure> {
        let (org, project) = (org.key(), project.map(ProjectId::key));
        let after = match asked::<i64>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(run)) => Some(run),
            // The run that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(run)) => ended_runs!(
                " AND runs.id > $4 ORDER BY runs.id LIMIT 1 OFFSET $5",
                project,
                org,
                words,
                run,
                i64::try_from(RUNS_OF_PAGE)?
            )
            .fetch_optional(&self.store.database)
            .await?
            .map(|run| run.id.key()),
            Err(why) => return Ok(Err(why)),
        };
        let items = ended_runs!(
            " AND ($4::BIGINT IS NULL OR runs.id < $4) ORDER BY runs.id DESC LIMIT $5",
            project,
            org,
            words,
            after,
            i64::try_from(RUNS_OF_PAGE + 1)?
        )
        .fetch_all(&self.store.database)
        .await?;
        Ok(Ok(page_after(items, RUNS_OF_PAGE, after.as_ref(), |run| run.id.key())))
    }
}
