//! The runs: those of the lists, the one that a person or an agent names by its number, and their pages.
//! `aula_cloud_store::runs` stops a run and moves it, and `aula_cloud_store::tasks` retries its build or its download.

use aula_cloud_contract::{NotPassed, PageAfter, RUN, Refusal, RunPath, RunQuery};
use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::{FileOf, RunState};
use aula_cloud_store::downloads::{DownloadOptions, captions};
use aula_cloud_store::orgs::OrgId;
use aula_cloud_store::projects::{Project, ProjectId};
use aula_cloud_store::records::{CommitColumn, StateColumn};
use aula_cloud_store::runs::{Run, RunId};
use aula_cloud_store::tasks::TaskId;
use chrono::{DateTime, Utc};

use crate::answer::Failure;
use crate::paging::{Asked, asked, page_after};
use crate::roles::Reader;
use crate::server::Server;

/// The most runs of a page of their list.
const RUNS_OF_PAGE: usize = 50;

/// A run of a project that the person can read.
pub struct ReadRun {
    pub run: Run,
    pub project: Project,
}

/// A run in a list, with what a person reads of its build or its download.
pub struct ListedRun {
    pub id: RunId,
    pub task: TaskId,
    pub project: ProjectId,
    /// The MP4 file that it makes. `None`: it makes a build.
    pub file: Option<FileOf>,
    /// The commit of the build, or of the video of the download. The next two are of it.
    pub commit: CommitId,
    pub branch: String,
    pub subject: String,
    pub state: RunState,
    /// The place of a run that waits: 1 for the next one that starts. It counts the runs of all the projects.
    pub place: Option<i64>,
    pub percent: Option<i64>,
    pub step: Option<String>,
    /// Why it did not pass, in one line.
    pub why: Option<NotPassed>,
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

/// Why a run did not pass: `stopped_by` is the email of the person who stopped it, and `error` the first line of its
/// error.
pub fn why(stopped_by: Option<&str>, error: Option<&str>) -> Option<NotPassed> {
    let stopped = stopped_by.map(|person| NotPassed::StoppedBy { person: person.to_owned() });
    stopped.or_else(|| error.map(|error| NotPassed::Failed { error: error.to_owned() }))
}

/// The runs of the end of a query, which can name each column of `runs` and `tasks`.
macro_rules! runs {
    ($($end:literal)+ $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT runs.id AS "id: RunId", tasks.id AS "task: TaskId", project AS "project: ProjectId",
                 downloads.title AS "title?", downloads.narrator AS "narrator?", downloads.height AS "height?",
                 downloads.fps AS "fps?", downloads.captions AS "captions?",
                 names.name AS "version!", builds."commit" AS "commit: CommitColumn", names.branch AS "branch!", subject, state AS "state: StateColumn",
                 (SELECT place FROM queue WHERE queue.run = runs.id) AS place, percent, step, error, report, warnings,
                 (SELECT email FROM people WHERE people.id = asked_by) AS "person!",
                 platform, created_at, started_at, ended_at,
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by
               FROM runs JOIN tasks ON tasks.id = runs.task LEFT JOIN downloads ON downloads.task = tasks.id
                 JOIN builds ON builds.task = COALESCE(downloads.build, tasks.id)
                 JOIN build_names AS names ON names.build = builds.task "# $(+ $end)+
            $(, $value)*
        )
        .map(|row| {
            let options = row.narrator.zip(row.height).zip(row.fps).zip(row.captions);
            let options = options.map(|(((narrator, height), fps), column)| {
                DownloadOptions { narrator, height, fps, captions: captions(&column) }.shown()
            });
            let file = row.title.zip(options);
            ListedRun {
                id: row.id,
                task: row.task,
                project: row.project,
                file: file.map(|(title, options)| FileOf { title, version: row.version, options }),
                commit: row.commit.into(),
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
             -- The names of a run and of a download in the languages of the web app.
             AND has_words($3, 'Run Execução Ejecución ' || runs.id,
               CASE WHEN downloads.task IS NULL THEN 'Build ' || tasks.id || ' ' || subject
               ELSE concat_ws(' ', 'Download Descarga', tasks.id, downloads.title,
                 names.name,
                 split_part(downloads.narrator, '/', -1), downloads.height || 'p', downloads.fps || ' fps') END,
               (SELECT name FROM projects WHERE $1 IS NULL AND projects.id = project), names.branch,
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
    let Project { org, address, .. } = project;
    let path = RunPath { org: org.to_string(), address: address.to_string(), run: id.key() };
    RUN.href(&path, &RunQuery::default())
}

impl Server {
    /// The run with the number `number`, when one of `readers` can read its project. A number is easy to guess: a run of
    /// another project has the same answer as no run.
    pub async fn run(
        &self,
        number: i64,
        readers: &[Reader],
    ) -> Result<Result<ReadRun, Refusal>, Failure> {
        if let Some(run) = self.store.run(RunId::of(number)).await? {
            for reader in readers {
                let projects = self.readable_projects(reader).await?;
                if let Some(project) = projects.into_iter().find(|one| one.id == run.task.project) {
                    return Ok(Ok(ReadRun { run, project }));
                }
            }
        }
        Ok(Err(Refusal::NoRun { run: number }))
    }

    /// Whether a page offers to retry the build or the download of the run `id`: the run is its newest one, and Retry
    /// works.
    pub async fn retryable(&self, id: RunId) -> Result<bool, Failure> {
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
