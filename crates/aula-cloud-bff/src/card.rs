//! The cards of the videos in a chat (MCP Apps): what the tools `show` and `watch` answer.
//!
//! `show` gives a card for each link, and its line of text for the agent. A click on Play in a card calls
//! `watch`: the URL of the player, and the video with a token that works while the MCP client is
//! signed in. The view of the cards is `packages/aula-cloud-client/src/card.ts`. The types of the two answers
//! are in `aula-cloud-contract`.

use aula_cloud_contract::{
    Card, CardDraft, DraftState, PLAYER_FILE, PlayerPath, Shown, VideoParagraph, Watched,
};
use aula_cloud_store::records::{ShownBuild, newest};
use aula_contract::LiteStart;
use serde_json::Value;
use url::Url;

use crate::answer::Failure;
use crate::comments::{Takes, paragraphs_of, takes};
use crate::grants::card_url;
use crate::pages::changes::{base_of, commit_of, version_at};
use crate::pages::video::VideoAt;
use crate::pages::view::{Passed, no_site};
use crate::players;
use crate::server::Server;
use crate::sign_in::Person;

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
    let comment = takes_comment(server, &linked).await?;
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
    let Some(video) = site.video(&linked.at.video) else {
        return Err(format!("the site {id} has no video {}", linked.at.video).into());
    };
    let player = players::pages(&server.store.bucket, &video.aula).await?.lite;
    let origin = &server.settings.app_url.url;
    let player = PLAYER_FILE.href(&PlayerPath { version: video.aula.clone(), path: player });
    let player = format!("{origin}{player}");
    let (site, page) = (card_url(server, person.sign_in, &id, "")?, video.page.clone());
    let text = format!("{site}{page}\n{player}");
    let start = LiteStart { site, video: video.id.clone(), page, comment, fills: false };
    Ok(Ok(Told { text, data: serde_json::to_value(Watched::Ready { player, start, paragraphs })? }))
}

/// Whether the player of a card has the comment button.
async fn takes_comment(server: &Server, linked: &Linked) -> sqlx::Result<bool> {
    let Linked { at: VideoAt { project, commit, .. }, branch, .. } = linked;
    let draft = match branch {
        Some(branch) if commit.is_some() => server.store.draft(&project.id, branch).await?,
        _ => None,
    };
    Ok(match takes(project, draft.as_ref()) {
        // The tool write_comment takes only the link of the published video, not that of a commit.
        Takes::Comment => commit.is_none(),
        Takes::Thread => true,
        Takes::Nothing(_) => false,
    })
}

/// Reads a link, or says why it is not one of a video. A link whose build runs or failed, or that has no build, is one:
/// its card says so.
async fn read(
    server: &Server,
    person: &Person,
    link: &str,
) -> Result<Result<Linked, String>, Failure> {
    let no = |why: String| Ok(Err(format!("{link} {why}")));
    let at = match linked(server, person, link).await? {
        Ok(at) => at,
        Err(why) => return Ok(Err(why)),
    };
    let VideoAt { project, commit, video } = &at;
    let (address, id) = (&project.address, &project.id);
    let of = match commit {
        Some(commit) => commit.clone(),
        None => server.latest(id).await?.ok_or("a video with a key has no version")?.commit,
    };
    let builds = server.store.builds_of(id, of.as_str()).await?;
    let state = match ShownBuild::of(&builds) {
        ShownBuild::Passed(build) => {
            let passed = server.passed(Some(build)).await?.ok_or_else(|| no_site(build))?;
            if passed.site.video(video).is_none() {
                return no(format!("is no video: the build of {of} has no video {video}"));
            }
            let said = server.store.said_video(&passed.id, video).await?;
            let said = said.as_ref().and_then(|said| said.video(video));
            let paragraphs = said.map(paragraphs_of).unwrap_or_default();
            State::Ready { passed: Box::new(passed), paragraphs }
        }
        ShownBuild::Active(_) => State::Loading,
        ShownBuild::Ended(_) | ShownBuild::None => State::Error,
    };
    let branch = newest(&builds).map(|build| build.branch.clone());
    let link = match commit {
        Some(commit) => server.commit_link(address, commit.as_str(), video),
        None => server.links_of(id).await?.link(video)?,
    };
    Ok(Ok(Linked { link, at, branch, state }))
}

/// The video that a link names for a person in a chat, or why it names none.
pub async fn linked(
    server: &Server,
    person: &Person,
    link: &str,
) -> sqlx::Result<Result<VideoAt, String>> {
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
    let at = VideoAt::read(server, url.path(), person.in_chat()).await?;
    Ok(at.ok_or_else(|| format!("{link} is not a link of a video of this app")))
}

/// The card of a link. Its line has the ids of git, which the card does not show.
async fn card(server: &Server, linked: Linked) -> Result<(String, Card), Failure> {
    let Linked { link, at: VideoAt { project, commit, video }, branch, state } = linked;
    let (name, address) = (project.name.clone(), project.address.to_string());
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
            page = server.draft_link(&project.address, &row.branch);
        }
        draft = Some(CardDraft { name: row.name, state });
    }
    let mut states: Vec<_> =
        version.map(|number| format!("version {number}")).into_iter().collect();
    states.extend(branch.iter().map(|branch| format!("draft {branch}")));
    let state = if states.is_empty() { "not published".to_owned() } else { states.join(", ") };
    let base = commit_of(&base).unwrap_or("none");
    let line = format!("{title} ({name}{mark} · {state} · base {base}): {link}");
    let title = title.clone();
    Ok((line, Card::Commit { link, page, title, address, project_name: name, draft, version }))
}
