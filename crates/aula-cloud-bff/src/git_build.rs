//! The calls to the git + build server (`crates/aula-cloud-git-build`): the reads of git, a new repository, Publish, the
//! close of a draft and the first build of a commit. `crates/aula-cloud-s2s-contract` has their types.
//!
//! Each other action on a build is only its row (`builds.rs`). When the other server does not answer, or has other
//! calls or another database, a call gives [`Down`]: the pages and the tools say when to try again, and the log has
//! the cause. No call runs again by itself.

use std::time::Duration;

use aula_cloud_contract::CodeChanges;
use aula_cloud_s2s_contract::{
    AnotherContract, Base, BranchOf, BuildHead, CONTRACT, Call, ChangesOf, CloseDraft, Commit,
    CommitId, EMAIL, Entry, Log, MakeRepository, NoBuild, OneCommit, PERSON, Paths, Publish,
    READ_FILE, ReadFile, Squashed, SquashedBy, Tree, VersionCommits,
};
use aula_cloud_store::activity::Actor;
use aula_cloud_store::projects::ProjectId;
use aula_diagnostic::causes;
use axum::body::Body;
use axum::extract::Request;
use axum::http::{HeaderValue, header};
use reqwest::{Client, RequestBuilder, Response, StatusCode};
use url::Url;

use crate::answer::{Down, Failure};
use crate::sign_in::Person;

/// What a person, an agent and git read when the git + build server does not answer.
pub const AGAIN: &str = "Try again after 30 seconds.";
/// The longest time of a call. A clone and a push have no limit.
const LONGEST: Duration = Duration::from_secs(30);

/// The git + build server.
pub struct GitBuild {
    pub http: Client,
    /// `gitBuildUrl` of the settings.
    pub url: Url,
    /// The token of the table `s2s`.
    pub token: String,
    /// The contract of the calls of this server.
    pub contract: String,
}

impl GitBuild {
    /// A request to `path`, which starts with `/`.
    fn post(&self, path: &str) -> Result<RequestBuilder, Failure> {
        Ok(self.http.post(self.url.join(path)?))
    }

    /// Sends a request: the answer, or `Down`.
    async fn send(&self, request: RequestBuilder) -> Result<Response, Failure> {
        let request = request.bearer_auth(&self.token).header(CONTRACT, &self.contract);
        let answer = request.send().await.map_err(|error| down(causes(&error)))?;
        match answer.status() {
            StatusCode::UNAUTHORIZED => Err(down(
                "aula-cloud-git-build has another token: the two servers must have the same `databaseUrl`",
            )),
            StatusCode::CONFLICT => {
                let git_build = &answer.text().await.map_err(|error| down(causes(&error)))?;
                Err(down(AnotherContract { bff: &self.contract, git_build }))
            }
            status if status.is_server_error() => {
                Err(format!("aula-cloud-git-build failed: its log has the error ({status})").into())
            }
            _ => Ok(answer),
        }
    }

    async fn call<C: Call>(&self, call: C) -> Result<C::Answer, Failure> {
        let request = self.post(C::PATH)?.timeout(LONGEST).json(&call);
        let answer = self.send(request).await?.error_for_status()?;
        let answer = answer.bytes().await.map_err(|error| down(causes(&error)))?;
        Ok(serde_json::from_slice(&answer)?)
    }

    /// The commits of a branch or of a commit id, newest first: at most `limit`, after `offset` commits.
    pub async fn log(
        &self,
        project: &ProjectId,
        at: &str,
        offset: usize,
        limit: Option<usize>,
    ) -> Result<Vec<Commit>, Failure> {
        let repository = project.repository().clone();
        self.call(Log { repository, at: at.to_owned(), offset, limit }).await
    }

    /// The commit `commit`.
    pub async fn commit(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<Commit>, Failure> {
        let repository = project.repository().clone();
        self.call(OneCommit { repository, commit: commit.clone() }).await
    }

    /// The commit of `main` of the newest version in the history of `commit`.
    pub async fn base(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<CommitId>, Failure> {
        let repository = project.repository().clone();
        self.call(Base { repository, commit: commit.clone() }).await
    }

    /// The commits that a publish of `commit` puts in its version, oldest first.
    pub async fn squashed(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Vec<Squashed>, Failure> {
        let repository = project.repository().clone();
        self.call(SquashedBy { repository, commit: commit.clone() }).await
    }

    /// The commits that the version with the commit `commit` of `main` squashed, oldest first. Empty when the commit is
    /// no version.
    pub async fn version_commits(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Vec<Squashed>, Failure> {
        let repository = project.repository().clone();
        self.call(VersionCommits { repository, commit: commit.clone() }).await
    }

    /// The branch of `commit`: `main` for a version, the draft of the version that squashed it, or else the first branch
    /// whose history has it.
    pub async fn branch_of(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<String>, Failure> {
        let repository = project.repository().clone();
        self.call(BranchOf { repository, commit: commit.clone() }).await
    }

    /// The entries of the folder `id`. The id of a commit gives its root folder.
    pub async fn tree(&self, project: &ProjectId, id: &str) -> Result<Option<Vec<Entry>>, Failure> {
        let repository = project.repository().clone();
        self.call(Tree { repository, id: id.to_owned() }).await
    }

    /// The path of each file of a commit.
    pub async fn paths(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<Vec<String>>, Failure> {
        let repository = project.repository().clone();
        self.call(Paths { repository, commit: commit.clone() }).await
    }

    /// The changes of the files from the commit `base` to the commit `head`. With no `base`, each file is new.
    pub async fn changes(
        &self,
        project: &ProjectId,
        base: Option<CommitId>,
        head: &CommitId,
    ) -> Result<CodeChanges, Failure> {
        let repository = project.repository().clone();
        self.call(ChangesOf { repository, base, head: head.clone() }).await
    }

    /// The bytes of the file with the object `id`.
    pub async fn file(&self, project: &ProjectId, id: &str) -> Result<Option<Vec<u8>>, Failure> {
        let call = ReadFile { repository: project.repository().clone(), id: id.to_owned() };
        let answer = self.send(self.post(READ_FILE)?.timeout(LONGEST).json(&call)).await?;
        if answer.status() == StatusCode::NOT_FOUND {
            return Ok(None);
        }
        let bytes = answer.error_for_status()?.bytes().await;
        Ok(Some(bytes.map_err(|error| down(causes(&error)))?.into()))
    }

    /// Makes the repository of a project, with no commit. One that is there does not change.
    pub async fn create(&self, project: &ProjectId) -> Result<(), Failure> {
        self.call(MakeRepository { repository: project.repository().clone() }).await
    }

    /// Publishes a draft at its head: a new version with its rows. It gives why it cannot.
    pub async fn publish(
        &self,
        project: &ProjectId,
        draft: &str,
        commit: CommitId,
        base: Option<CommitId>,
        person: &Person,
    ) -> Result<Result<(), String>, Failure> {
        self.call(Publish {
            repository: project.repository().clone(),
            draft: draft.to_owned(),
            commit,
            base,
            email: person.email.clone(),
        })
        .await
    }

    /// Closes a draft at its head `commit`. It gives why it cannot.
    pub async fn close(
        &self,
        project: &ProjectId,
        draft: &str,
        commit: CommitId,
        person: &Person,
    ) -> Result<Result<(), String>, Failure> {
        self.call(CloseDraft {
            repository: project.repository().clone(),
            draft: draft.to_owned(),
            commit,
            person: person.id.key().to_owned(),
        })
        .await
    }

    /// Starts the first build of the commit `commit`, which has none, when it is the head of a branch. `false`: another
    /// call did it.
    pub async fn build_head(
        &self,
        project: &ProjectId,
        commit: &str,
        by: Actor<'_>,
    ) -> Result<Result<bool, NoBuild>, Failure> {
        self.call(BuildHead {
            repository: project.repository().clone(),
            commit: commit.to_owned(),
            person: by.person.key().to_owned(),
            platform: by.platform,
        })
        .await
    }

    /// Sends a request of a git client, whose path in the repository is `rest`, for `person`. The two bodies are streams.
    pub async fn git(
        &self,
        project: &ProjectId,
        rest: &str,
        person: &Person,
        request: Request,
    ) -> Result<Response, Failure> {
        let (parts, body) = request.into_parts();
        let mut url = self.url.join(&format!("/git/{}.git/{rest}", project.repository()))?;
        url.set_query(parts.uri.query());
        let mut sent = self
            .http
            .request(parts.method, url)
            .header(PERSON, person.id.key())
            // The email can have other letters than ASCII.
            .header(EMAIL, HeaderValue::from_bytes(person.email.as_bytes())?);
        for name in ["content-type", "content-encoding", "git-protocol"] {
            if let Some(value) = parts.headers.get(name) {
                sent = sent.header(name, value);
            }
        }
        self.send(sent.body(reqwest::Body::wrap_stream(body.into_data_stream()))).await
    }
}

/// The answer `answer` of `GitBuild::git` for the git client.
pub fn forwarded(answer: Response) -> axum::response::Response {
    let mut forwarded = axum::response::Response::new(Body::empty());
    *forwarded.status_mut() = answer.status();
    for name in [header::CONTENT_TYPE, header::CACHE_CONTROL] {
        if let Some(value) = answer.headers().get(&name) {
            forwarded.headers_mut().insert(name, value.clone());
        }
    }
    *forwarded.body_mut() = Body::from_stream(answer.bytes_stream());
    forwarded
}

/// The git + build server gives no answer because of `why`.
fn down(why: impl ToString) -> Failure {
    let causes =
        format!("the git + build server (`gitBuildUrl` of the settings): {}", why.to_string());
    Down { again: AGAIN.to_owned(), causes }.into()
}
