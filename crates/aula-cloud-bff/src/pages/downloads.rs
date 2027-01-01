//! The Downloads tab of a project: the MP4 files that people asked for, and the download of a file.

use crate::answer::Reply;
use aula_cloud_contract::{
    DOWNLOAD, DOWNLOADS, DownloadLinkPath, DownloadPath, DownloadRow, DownloadsProps,
    DownloadsQuery, ProjectPath, Refusal,
};
use aula_cloud_store::activity::{Actor, platform};
use aula_cloud_store::downloads as files;
use aula_cloud_store::iso;
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::StoredVersion;
use aula_cloud_store::tasks::TaskId;
use aula_inertia::{Request, failure};
use axum::extract;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use futures_util::{StreamExt as _, TryStreamExt as _, stream};

use super::WebApp;
use super::view::{View, missing, page_head, path_of};
use crate::answer::Failure;
use crate::downloads::Download;
use crate::grants::{self, Opens};
use crate::media::{put, ranged};
use crate::paging::at_url;
use crate::server::Server;
use aula_cloud_store::orgs::Org;

/// How many files the page looks for at the same time.
const AT_ONCE: usize = 16;

/// The link of an MP4 file.
pub fn file_href(project: &Project, id: TaskId) -> String {
    DOWNLOAD.href(&DownloadPath {
        org: project.org.to_string(),
        address: project.address.to_string(),
        download: id.key(),
    })
}

/// The link of the tab Downloads of a project, with only the download `id`.
pub fn download_href(project: &Project, id: TaskId) -> String {
    DOWNLOADS.href(
        &path_of(project),
        &DownloadsQuery { download: Some(id.key()), ..DownloadsQuery::default() },
    )
}

pub async fn downloads(
    _: WebApp,
    view: View,
    request: Request,
    path: ProjectPath,
    query: DownloadsQuery,
) -> Result<DownloadsProps, Reply> {
    let (server, project) = (&view.server, view.project(&path.address).await?);
    let page = server.downloads(&project.id, &query).await?;
    let page = at_url(&request, page, |page| page.previous_cursor.as_ref())?;
    let versions = &server.store.versions(&project.id).await?;
    let rows = page.items.iter().map(|download| row(server, &project, versions, download));
    let rows: Vec<_> = rows.collect();
    let rows: Vec<_> = stream::iter(rows).buffered(AT_ONCE).try_collect().await?;
    Ok(DownloadsProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Downloads", &project.name]),
        project: view.head_of(&project).await?,
        downloads: page.map(|_| rows),
    })
}

async fn row(
    server: &Server,
    project: &Project,
    versions: &[StoredVersion],
    download: &Download,
) -> Result<DownloadRow, Failure> {
    let commit = download.commit.as_str();
    let at = |version: &&StoredVersion| {
        [version.commit.as_str(), version.source.as_str()].contains(&commit)
    };
    let link = match versions.iter().find(at) {
        Some(version) => server.version_link(project, version.number, &download.local_id),
        None => {
            let branch = &download.branch;
            let number = server.store.revision_at(&project.id, branch, commit).await?;
            let number = number.ok_or("a build is of no revision and of no version")?;
            server.revision_link(project, branch, number, &download.local_id)
        }
    };
    Ok(DownloadRow {
        id: download.id.key(),
        run: download.run.key(),
        title: download.title.clone(),
        link,
        version: download.version.clone(),
        options: download.options.shown().to_string(),
        person: download.person.clone(),
        platform: platform(&download.platform),
        asked_at: iso(download.created_at),
        state: server.state_of(project, download).await?,
    })
}

/// The bytes of an MP4 file, for a person who is signed in. Each download gets a row in the activity.
pub async fn file(
    app: WebApp,
    view: View,
    request: extract::Request,
    path: DownloadPath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    app.answer_of(&parts, file_of(&view, &parts.headers, &path).await).await
}

async fn file_of(view: &View, headers: &HeaderMap, path: &DownloadPath) -> Result<Response, Reply> {
    let project = view.project(&path.address).await?;
    let download = view.server.download(TaskId::of(path.download)).await?;
    let download = download.filter(|download| download.project == project.id);
    let download = download.ok_or_else(|| missing(Refusal::NoDownload))?;
    if download.made.is_none() {
        return Err(missing(Refusal::DownloadNotReady));
    }
    let server = &view.server;
    let (answer, size) =
        film(server, headers, &download).await?.ok_or_else(|| missing(Refusal::DownloadExpired))?;
    // The other parts of a download, and a file that the browser has, are not one more download.
    if answer.status() == StatusCode::OK {
        server.record_download(download.id, size, Actor::web(&view.member.person.id)).await?;
    }
    Ok(answer)
}

/// The bytes of an MP4 file, for anyone with the link that an agent gave.
pub async fn file_of_link(
    app: WebApp,
    org: Option<Org>,
    request: extract::Request,
    DownloadLinkPath { token, .. }: DownloadLinkPath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    app.answer_of(&parts, file_of_token(&app.server, org, &parts.headers, &token).await).await
}

async fn file_of_token(
    server: &Server,
    org: Option<Org>,
    headers: &HeaderMap,
    token: &str,
) -> Result<Response, Reply> {
    let wrong = || missing(Refusal::DownloadLinkWrong);
    let org = org.ok_or_else(wrong)?;
    let download = match grants::download(server, token)? {
        Opens::File(id) => match server.download(id).await? {
            Some(download) if server.is_in(&download.project, &org.id).await? => Some(download),
            Some(_) => return Err(wrong()),
            None => None,
        },
        Opens::Ended => None,
        Opens::Unknown => return Err(wrong()),
    };
    let film = match download {
        Some(download) => film(server, headers, &download).await?,
        None => None,
    };
    let film = film.ok_or_else(|| failure(StatusCode::GONE, Refusal::DownloadLinkEnded))?;
    Ok(film.0)
}

/// The answer with the file of `download`, or with the part of it that the request asks for, and the size of the file. `None`: the
/// file is expired.
async fn film(
    server: &Server,
    headers: &HeaderMap,
    download: &Download,
) -> Result<Option<(Response, i64)>, Failure> {
    let Some((size, _)) = server.ready(download).await? else { return Ok(None) };
    let (bucket, file) = (&server.store.bucket, files::file(download.id));
    let mut answer = ranged(bucket, headers, &file, &file, size.try_into()?).await?;
    let name = format!("attachment; filename=\"{}.mp4\"", download.local_id);
    put(
        &mut answer,
        [
            (header::CONTENT_TYPE, HeaderValue::from_static("video/mp4")),
            (header::CONTENT_DISPOSITION, HeaderValue::from_str(&name)?),
        ],
    );
    Ok(Some((answer, size)))
}
