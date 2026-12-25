//! The cards of the videos in a chat (MCP Apps): what the tools `show` and `watch` answer.
//!
//! `show` gives a card for each link, and its line of text for the agent. A click on Play in a card calls
//! `watch`: the URL of the player, and the video with a token that works while the MCP client is
//! signed in. The view of the cards is `packages/aula-cloud-client/src/card.ts`. The types of the two answers
//! are in `aula-cloud-contract`.

use aula_cloud_contract::{
    Card, CardDraft, DraftState, PLAYER_FILE, PlayerPath, Shown, VideoSentence, Watched,
};
use aula_cloud_store::records::{current, newest};
use aula_contract::LiteStart;
use serde_json::Value;
use url::Url;

use crate::answer::Failure;
use crate::comments::sentences_of;
use crate::grants::card_url;
use crate::pages::changes::{base_of, commit_of, version_at};
use crate::pages::video::VideoAt;
use crate::pages::view::Passed;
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
    Ready { passed: Box<Passed>, sentences: Vec<VideoSentence> },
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
    let (Passed { id, site, .. }, sentences) = match linked.state {
        State::Ready { passed, sentences } => (*passed, sentences),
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
    let origin = &server.settings.app.url;
    let player = PLAYER_FILE.href(&PlayerPath { version: video.aula.clone(), path: player });
    let player = format!("{origin}{player}");
    let (site, page) = (card_url(server, person.sign_in, &id, "")?, video.page.clone());
    let text = format!("{site}{page}\n{player}");
    let start = LiteStart { site, video: video.id.clone(), page, comment, fills: false };
    Ok(Ok(Told { text, data: serde_json::to_value(Watched::Ready { player, start, sentences })? }))
}

/// Whether an agent can write a comment on the video of a card: it is the published video, or a video of an open
/// draft. An archived project takes none.
async fn takes_comment(server: &Server, linked: &Linked) -> sqlx::Result<bool> {
    let Linked { at: VideoAt { project, commit, .. }, branch, .. } = linked;
    if project.archived.is_some() {
        return Ok(false);
    }
    if commit.is_none() {
        return Ok(true);
    }
    let Some(branch) = branch else { return Ok(false) };
    let draft = server.store.draft(&project.id, branch).await?;
    Ok(draft.is_some_and(|draft| draft.is_open()))
}

/// Reads a link, or says why it is not one of a video. A link whose build runs or failed is one: its card
/// says so.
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
        Some(commit) => Some(commit.clone()),
        None => server.latest(id).await?.map(|version| version.commit),
    };
    let Some(of) = of else {
        return no(format!("is no video: {address} has no published video"));
    };
    let builds = server.store.builds_of(id, of.as_str()).await?;
    let state = if let Some(build) = current(&builds) {
        let found = server.passed(Some(build)).await?.zip(server.said_of(Some(build)).await?);
        let Some((passed, said)) = found else {
            return Err(format!("the build {} passed, and has no site", build.id.key()).into());
        };
        if passed.site.video(video).is_none() {
            return no(format!("is no video: the build of {of} has no video {video}"));
        }
        let sentences = said.video(video).map(sentences_of).unwrap_or_default();
        State::Ready { passed: Box::new(passed), sentences }
    } else if newest(&builds).is_none_or(|build| build.is_active()) {
        State::Loading
    } else {
        State::Error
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
    let app = &server.settings.app;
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
