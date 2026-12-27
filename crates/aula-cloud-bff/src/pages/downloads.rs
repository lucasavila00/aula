//! The Downloads tab of a project: the MP4 files that people asked for, and the download of a file.

use aula_cloud_contract::{
    DOWNLOAD, DOWNLOADS, DownloadAction, DownloadPath, DownloadRow, DownloadState, DownloadsProps,
    DownloadsQuery, ProjectPath, ShowDownloads,
};
use aula_cloud_store::activity::{Actor, platform};
use aula_cloud_store::exports::ExportId;
use aula_cloud_store::iso;
use aula_cloud_store::projects::{Address, Project};
use aula_inertia::{Reply, Request, failure, page_at, redirect};
use axum::extract;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::Response;
use futures_util::{StreamExt as _, TryStreamExt as _, stream};

use super::WebApp;
use super::actions::page_of;
use super::view::{View, head, missing, path_of, relative_time};
use crate::answer::Failure;
use crate::exports::Export;
use crate::media::{body, put};
use crate::server::Server;

/// How many files the page looks for at the same time.
const AT_ONCE: usize = 16;

/// The link of an MP4 file.
pub fn file_href(address: &Address, id: &ExportId) -> String {
    DOWNLOAD.href(&DownloadPath { address: address.to_string(), file: id.as_str().to_owned() })
}

/// The link of the tab Downloads of a project, with only the file `file`.
pub fn download_href(address: &Address, file: &str) -> String {
    DOWNLOADS.href(&path_of(address), &DownloadsQuery { video: None, file: Some(file.to_owned()) })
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
        head: head(&["Downloads", &project.name]),
        project: view.head_of(&project).await?,
        query,
        title,
        downloads: page.map(|_| rows),
    })
}

async fn row(server: &Server, project: &Project, export: &Export) -> Result<DownloadRow, Failure> {
    let options = &export.options;
    Ok(DownloadRow {
        id: export.id.as_str().to_owned(),
        video: export.video.clone(),
        title: server.title_of(export).await?,
        commit: export.commit.clone(),
        version: export.version.clone(),
        narrator: options.narrator.clone(),
        height: options.height,
        fps: options.fps,
        captions: options.captions,
        options: options.text(),
        person: export.person.clone(),
        platform: platform(&export.platform),
        asked_at: iso(export.asked_at),
        time: relative_time(export.asked_at),
        state: server.state_of(project, export).await?,
    })
}

/// The page of a project, with another page of its MP4 files.
pub async fn show(_: WebApp, view: View, _: Request, body: ShowDownloads) -> Result<Reply, Reply> {
    let ShowDownloads { address, query, cursor } = body;
    let path = ProjectPath { address };
    let page = downloads_page(&view, &path, query.clone(), cursor.as_deref()).await?;
    Ok(page_at(&DOWNLOADS, &path, &query, &page))
}

/// The file `file` of the project.
async fn found(view: &View, project: &Project, file: &str) -> Result<Export, Reply> {
    let export = view.server.export_of(file).await?;
    let export = export.filter(|export| export.project == project.id);
    export.ok_or_else(|| missing("the project has no such file"))
}

pub async fn stop(
    app: WebApp,
    view: View,
    _: Request,
    body: DownloadAction,
) -> Result<Reply, Reply> {
    let project = view.project(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let export = found(&view, &project, &body.file).await?;
    app.server.stop_export(&export, Actor::web(&view.person.id)).await?;
    Ok(redirect(back))
}

pub async fn move_to_top(
    app: WebApp,
    view: View,
    _: Request,
    body: DownloadAction,
) -> Result<Reply, Reply> {
    let project = view.project(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let export = found(&view, &project, &body.file).await?;
    app.server.move_export_to_top(&export).await?;
    Ok(redirect(back))
}

/// The bytes of an MP4 file. Each download gets a row in the activity.
pub async fn file(
    app: WebApp,
    view: View,
    request: extract::Request,
    path: DownloadPath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    app.answer_of(&parts, file_of(&view, &path).await).await
}

async fn file_of(view: &View, path: &DownloadPath) -> Result<Response, Reply> {
    let project = view.project(&path.address).await?;
    let export = found(view, &project, &path.file).await?;
    let server = &view.server;
    let object = match server.state_of(&project, &export).await? {
        DownloadState::Ready { .. } => {
            server.store.bucket.get(&export.id.file(), None).await.map_err(Failure::from)?
        }
        DownloadState::Expired => None,
        DownloadState::Waits { .. } | DownloadState::Runs { .. } | DownloadState::Failed { .. } => {
            return Err(missing("this file is not ready"));
        }
    };
    let object = object
        .ok_or_else(|| missing("this file is expired: ask your agent to export the video again"))?;
    let by = Actor::web(&view.person.id);
    let size = i64::try_from(object.size).map_err(Failure::from)?;
    server.record_download(&project, &export, size, by).await?;
    let mut answer = body(object);
    let name = format!("attachment; filename=\"{}.mp4\"", export.video);
    put(
        &mut answer,
        [
            (header::CONTENT_TYPE, HeaderValue::from_static("video/mp4")),
            (header::CONTENT_DISPOSITION, HeaderValue::from_str(&name).map_err(Failure::from)?),
        ],
    );
    Ok(answer)
}
