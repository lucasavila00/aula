//! The Downloads tab of a project: the MP4 files that people asked for, and the download of a file.

use aula_cloud_contract::{
    DOWNLOAD, DOWNLOADS, DownloadLinkPath, DownloadPath, DownloadRow, DownloadsProps,
    DownloadsQuery, ProjectPath, ShowDownloads,
};
use aula_cloud_store::activity::{Actor, platform};
use aula_cloud_store::exports;
use aula_cloud_store::iso;
use aula_cloud_store::jobs::JobId;
use aula_cloud_store::projects::Project;
use aula_inertia::{Reply, Request, failure, page_at};
use axum::extract;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use futures_util::{StreamExt as _, TryStreamExt as _, stream};

use super::WebApp;
use super::view::{View, missing, page_head, path_of, relative_time};
use crate::answer::{Failure, text};
use crate::exports::Export;
use crate::grants::{self, Download};
use crate::media::{put, ranged};
use crate::server::Server;
use aula_cloud_store::orgs::Org;

/// How many files the page looks for at the same time.
const AT_ONCE: usize = 16;
/// What a person reads when the link of an agent worked before.
const ENDED: &str = "This link is no longer valid. Ask for a new one in the chat.";
/// What a person reads when a part of the link of an agent is not there.
const NOT_VALID: &str = "This link is not valid. Ask for a new one in the chat.";

/// The link of an MP4 file.
pub fn file_href(project: &Project, job: JobId) -> String {
    DOWNLOAD.href(&DownloadPath {
        org: project.org.to_string(),
        address: project.address.to_string(),
        file: job.key(),
    })
}

/// The link of the tab Downloads of a project, with only the file of the job `job`.
pub fn download_href(project: &Project, job: JobId) -> String {
    DOWNLOADS.href(&path_of(project), &DownloadsQuery { video: None, file: Some(job.key()) })
}

pub async fn downloads(
    _: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    query: DownloadsQuery,
) -> Result<DownloadsProps, Reply> {
    downloads_page(&view, &path, query, None).await
}

/// The page at `cursor` of the MP4 files of a project.
async fn downloads_page(
    view: &View,
    path: &ProjectPath,
    query: DownloadsQuery,
    cursor: Option<&str>,
) -> Result<DownloadsProps, Reply> {
    let (server, project) = (&view.server, view.project(&path.address).await?);
    let page = server.exports(&project.id, &query, cursor).await?;
    let page = page.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let rows: Vec<_> = page.items.iter().map(|export| row(server, &project, export)).collect();
    let rows: Vec<_> = stream::iter(rows).buffered(AT_ONCE).try_collect().await?;
    let title = match &query.video {
        None => None,
        Some(video) => {
            let published = server.published(&project.id).await?;
            let published = published.as_ref().and_then(|published| published.site.video(video));
            let title = published.map(|video| video.title.clone());
            // A video of a draft only.
            title
                .or_else(|| rows.first().map(|row| row.title.clone()))
                .or_else(|| Some(video.clone()))
        }
    };
    Ok(DownloadsProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Downloads", &project.name]),
        project: view.head_of(&project).await?,
        query,
        title,
        downloads: page.map(|_| rows),
    })
}

async fn row(server: &Server, project: &Project, export: &Export) -> Result<DownloadRow, Failure> {
    let options = &export.options;
    Ok(DownloadRow {
        job: export.job.key(),
        video: export.video.clone(),
        title: export.title.clone(),
        commit: export.commit.clone(),
        version: export.version.clone(),
        narrator: options.narrator.clone(),
        height: options.height,
        fps: options.fps,
        captions: options.captions,
        options: options.text(),
        person: export.person.clone(),
        platform: platform(&export.platform),
        asked_at: iso(export.created_at),
        time: relative_time(export.created_at),
        state: server.state_of(project, export).await?,
    })
}

/// The page of a project, with another page of its MP4 files.
pub async fn show(_: WebApp, view: View, _: Request, body: ShowDownloads) -> Result<Reply, Reply> {
    let ShowDownloads { address, query, cursor } = body;
    let path = ProjectPath { org: view.org().org, address };
    let page = downloads_page(&view, &path, query.clone(), cursor.as_deref()).await?;
    Ok(page_at(&DOWNLOADS, &path, &query, &page))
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
    let export = view.server.export_of(JobId::of(path.file)).await?;
    let export = export.filter(|export| export.project == project.id);
    let export = export.ok_or_else(|| missing("the project has no such file"))?;
    if export.made.is_none() {
        return Err(missing("this file is not ready"));
    }
    let server = &view.server;
    let (answer, size) = film(server, headers, &export)
        .await?
        .ok_or_else(|| missing("this file is expired: ask your agent to export the video again"))?;
    // The other parts of a download, and a file that the browser has, are not one more download.
    if answer.status() == StatusCode::OK {
        server.record_download(&project, &export, size, Actor::web(&view.member.person.id)).await?;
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
    let server = &app.server;
    let Some(org) = org else { return Ok(text(StatusCode::NOT_FOUND, NOT_VALID)) };
    let export = match grants::download(server, &token)? {
        Download::File(id) => match server.export_of(id).await? {
            Some(export) if server.is_in(&export.project, &org.id).await? => Some(export),
            Some(_) => return Ok(text(StatusCode::NOT_FOUND, NOT_VALID)),
            None => None,
        },
        Download::Ended => None,
        Download::Unknown => return Ok(text(StatusCode::NOT_FOUND, NOT_VALID)),
    };
    let film = match export {
        Some(export) => film(server, &parts.headers, &export).await?,
        None => None,
    };
    Ok(film.map_or_else(|| text(StatusCode::GONE, ENDED), |(answer, _)| answer))
}

/// The answer with the file of `export`, or with the part of it that the request asks for, and the size of the file. `None`: the
/// file is expired.
async fn film(
    server: &Server,
    headers: &HeaderMap,
    export: &Export,
) -> Result<Option<(Response, i64)>, Failure> {
    let Some((size, _)) = server.ready(export).await? else { return Ok(None) };
    let (bucket, file) = (&server.store.bucket, exports::file(export.job));
    let mut answer = ranged(bucket, headers, &file, &file, size.try_into()?).await?;
    let name = format!("attachment; filename=\"{}.mp4\"", export.video);
    put(
        &mut answer,
        [
            (header::CONTENT_TYPE, HeaderValue::from_static("video/mp4")),
            (header::CONTENT_DISPOSITION, HeaderValue::from_str(&name)?),
        ],
    );
    Ok(Some((answer, size)))
}
