//! The cards of the videos in a chat (MCP Apps): what the tools `show` and `watch` answer.
//!
//! `show` gives a card for each link, and its line of text for the agent. A card calls
//! `watch` when it opens: the URL of the player, and the video with a token that works while the MCP client is
//! signed in. The view of the cards is `packages/aula-cloud-client/src/card.ts`. The types of the two answers
//! are in `aula-cloud-contract`.

use aula_cloud_contract::{
    Card, CardDraft, DraftState, PLAYER_FILE, PlayerPath, Shown, VideoParagraph, Watched,
};
use aula_cloud_store::records::{ShownBuild, newest};
use aula_contract::{Start, Writing};
use serde_json::Value;
use url::Url;

use crate::answer::Failure;
use crate::grants::card_url;
use crate::issues::{paragraphs_of, takes};
use crate::levels::Member;
use crate::pages::changes::{base_of, version_at};
use crate::pages::video::{VideoAt, VideoLink};
use crate::pages::view::Passed;
use crate::players;
use crate::server::Server;
use crate::sign_in::Person;
use crate::sites::Played;

/// The most links of one call: a larger result may not reach the view.
pub const MOST: usize = 8;

/// What a tool answers: its text, and its `structuredContent`.
pub struct Told {
    pub text: String,
    pub data: Value,
}

/// A link of a video of this app.
struct Linked {
    /// The link, at the main address of the project.
    link: String,
    /// The person in the organization of the link.
    member: Member,
    /// What the link names.
    at: VideoAt,
    /// The branch of the build: a draft, or `main`.
    branch: Option<String>,
    state: State,
}

/// The state of the build of a link.
enum State {
    Ready { passed: Box<Passed>, paragraphs: Vec<VideoParagraph> },
    Loading,
    Error,
}

/// The cards of `links`, or why some of them are no video.
pub async fn show(
    server: &Server,
    person: &Person,
    links: &[String],
) -> Result<Result<Told, String>, Failure> {
    if !(1..=MOST).contains(&links.len()) {
        return Ok(Err(format!("show takes 1 to {MOST} links, not {}", links.len())));
    }
    let (mut cards, mut lines, mut refused) = (Vec::new(), Vec::new(), Vec::new());
    for link in links {
        match read(server, person, link).await? {
            Ok(linked) => {
                let (line, card) = card(server, linked).await?;
                lines.push(line);
                cards.push(card);
            }
            Err(why) => refused.push(why),
        }
    }
    if !refused.is_empty() {
        return Ok(Err(refused.join("\n")));
    }
    Ok(Ok(Told { text: lines.join("\n"), data: serde_json::to_value(Shown { cards })? }))
}

/// What plays the video of `link` in the card of `person`, or the state of its build.
pub async fn watch(
    server: &Server,
    person: &Person,
    link: &str,
) -> Result<Result<Told, String>, Failure> {
    let linked = match read(server, person, link).await? {
        Ok(linked) => linked,
        Err(why) => return Ok(Err(why)),
    };
    let takes = takes_of(server, &linked).await?;
    let (Passed { id, site, .. }, paragraphs) = match linked.state {
        State::Ready { passed, paragraphs } => (*passed, paragraphs),
        State::Loading => {
            let data = serde_json::to_value(Watched::Loading)?;
            return Ok(Ok(Told { text: "loading".to_owned(), data }));
        }
        State::Error => {
            let data = serde_json::to_value(Watched::Error)?;
            return Ok(Ok(Told { text: "error".to_owned(), data }));
        }
    };
    let video = &linked.at.video;
    let of = site.video(video).ok_or_else(|| format!("the site {id} has no video {video}"))?;
    let Played { aula, player } = server.played(&site, of).await?;
    let app = server.settings.app_url.url.clone();
    let path = players::player(&server.store.bucket, &aula).await?.lite;
    let page = format!("{app}{}", PLAYER_FILE.href(&PlayerPath { version: aula, path }));
    let files = card_url(server, &linked.member, &id, &format!("{video}/"))?;
    let text = format!("{files}\n{page}");
    let start = Start { app, files, player, takes, fills: None };
    let ready = Watched::Ready { player: page, start: Box::new(start), paragraphs };
    Ok(Ok(Told { text, data: serde_json::to_value(ready)? }))
}

/// What a person can write in a card.
async fn takes_of(server: &Server, linked: &Linked) -> sqlx::Result<Option<Writing>> {
    let Linked { at: VideoAt { project, commit, .. }, branch, .. } = linked;
    let draft = match branch {
        Some(branch) if commit.is_some() => server.store.draft(&project.id, branch).await?,
        _ => None,
    };
    let takes = takes(project, draft.as_ref()).writing();
    // The tool write_issue takes only the link of the published video, not that of a commit.
    Ok(takes.filter(|writing| *writing != Writing::Issue || commit.is_none()))
}

/// Reads a link, or says why it is not one of a video. A link whose build waits, runs or failed, or that has no build, is one:
/// its card says so.
async fn read(
    server: &Server,
    person: &Person,
    link: &str,
) -> Result<Result<Linked, String>, Failure> {
    let no = |why: String| Ok(Err(format!("{link} {why}")));
    let (member, at) = match linked(server, person, link).await? {
        Ok(found) => found,
        Err(why) => return Ok(Err(why)),
    };
    let VideoAt { project, commit, video, .. } = &at;
    let id = &project.id;
    let of = match commit {
        Some(commit) => commit.clone(),
        None => server.latest(id).await?.ok_or("a published video has no version")?.commit,
    };
    let builds = server.store.builds_of(id, of.as_str()).await?;
    let mut branch = newest(&builds).map(|build| build.branch.clone());
    let state = match ShownBuild::of(&builds) {
        ShownBuild::Passed(build) => {
            let passed =
                server.passed(Some(build)).await?.ok_or("a build that passed has no site")?;
            let Some(video) = passed.site.video(video) else {
                return no(format!("is no video: the build of {of} has no video {video}"));
            };
            let paragraphs = paragraphs_of(&server.said(video).await?);
            State::Ready { passed: Box::new(passed), paragraphs }
        }
        ShownBuild::Active(_) => State::Loading,
        ShownBuild::Ended(_) => State::Error,
        ShownBuild::None => match server.draft_to_build(project, &of).await? {
            Some(draft) => {
                branch = Some(draft.branch);
                State::Loading
            }
            None => State::Error,
        },
    };
    let link = format!("{}{}", server.settings.app_url.url, at.href);
    Ok(Ok(Linked { link, member, at, branch, state }))
}

/// The video that a link names for a person in a chat, with the person in its organization, or why it names none.
pub async fn linked(
    server: &Server,
    person: &Person,
    link: &str,
) -> Result<Result<(Member, VideoAt), String>, Failure> {
    let app = &server.settings.app_url;
    let url = Url::parse(link).ok().filter(|url| {
        let more = [url.query(), url.fragment()];
        url.origin() == app.root.origin() && more.into_iter().flatten().all(str::is_empty)
    });
    let Some(url) = url else {
        return Ok(Err(format!(
            "{link} is not a link of this app: give a link of a video that list gave ({}/…)",
            app.url
        )));
    };
    let no_video = || Ok(Err(format!("{link} is not a link of a video of this app")));
    let Some(of) = VideoLink::read(url.path()) else { return no_video() };
    let Some(org) = server.store.org(of.org()).await? else { return no_video() };
    let Some(member) = server.member(&org, person).await? else { return no_video() };
    let Some(at) = VideoAt::read(server, of, &member.in_chat()).await? else { return no_video() };
    Ok(Ok((member, at)))
}

/// The card of a link. Its line has the ids of git, which the card does not show.
async fn card(server: &Server, linked: Linked) -> Result<(String, Card), Failure> {
    let Linked { link, at: VideoAt { project, commit, video, .. }, branch, state, .. } = linked;
    let (name, address) = (project.name.clone(), project.path());
    let mark = if project.archived.is_some() { ", archived" } else { "" };
    let site = match &state {
        State::Ready { passed, .. } => Some(&passed.site),
        State::Loading | State::Error => None,
    };
    let title = match site.and_then(|site| site.video(&video)) {
        Some(video) => &video.title,
        None => &video,
    };
    let Some(commit) = commit else {
        let line = format!("{title} ({name}{mark}, published): {link}");
        let title = title.clone();
        return Ok((
            line,
            Card::Main { page: link.clone(), link, title, address, project_name: name },
        ));
    };
    let versions = server.store.versions(&project.id).await?;
    let version = version_at(&versions, &commit).map(|version| version.number);
    let base = base_of(server, &project, &versions, &commit).await?;
    let branch = branch.filter(|branch| branch != "main");
    let row = match &branch {
        Some(branch) => server.store.draft(&project.id, branch).await?,
        None => None,
    };
    let mut page = link.clone();
    let mut draft = None;
    if let Some(row) = row
        && let state = row.state()
        // The card of an open draft has the button Review and publish: nobody publishes an archived project.
        && !(project.archived.is_some() && matches!(state, DraftState::Open))
    {
        if matches!(state, DraftState::Open) {
            page = server.draft_link(&project, &row.branch);
        }
        let shown = server.shown_revision(&project, &row.branch, commit.as_str(), |_, _| None);
        if let Some(shown) = shown.await? {
            draft = Some(CardDraft {
                name: row.name,
                state,
                revision: shown.number,
                newest: shown.newest,
                ready: shown.ready.map(|ready| ready.number),
            });
        }
    }
    let mut states: Vec<_> =
        version.map(|number| format!("version {number}")).into_iter().collect();
    states.extend(branch.iter().map(|branch| format!("draft {branch}")));
    if let Some(CardDraft { revision, newest, ready, .. }) = &draft {
        states.push(if revision == newest {
            format!("revision {revision}, the newest")
        } else {
            format!("revision {revision} of {newest}, not the newest")
        });
        states.extend(ready.map(|ready| format!("revision {ready} is ready")));
    }
    let state = if states.is_empty() { "not published".to_owned() } else { states.join(", ") };
    let base = base.commit().unwrap_or("none");
    let line = format!("{title} ({name}{mark} · {state} · base {base}): {link}");
    let title = title.clone();
    Ok((line, Card::Commit { link, page, title, address, project_name: name, draft, version }))
}
