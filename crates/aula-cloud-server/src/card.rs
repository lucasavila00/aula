//! The cards of the videos in a chat (MCP Apps): what the tools `show` and `watch` answer.
//!
//! `show` gives a card for each link, and its line of text for the agent. A click on Play in a card calls
//! `watch`: the URL of the player, and the video with a token of one hour. The view of the cards is
//! `packages/aula-cloud-client/src/card.ts`. The types of the two answers are in
//! `aula-cloud-contract`.

use aula_cloud_contract::{
    Base, Card, CardDraft, DraftState, Shown, TopBarDraft, VideoSentence, Watched,
};
use aula_contract::{LiteStart, PLAYER_FOLDER};
use aula_git_server::CommitId;
use serde_json::Value;
use url::Url;

use crate::answer::Failure;
use crate::comments::sentences_of;
use crate::grants::card_url;
use crate::pages::changes::{base_of, commit_of, version_at};
use crate::pages::drafts::draft_of;
use crate::players;
use crate::projects::ProjectRow;
use crate::records::{current, newest};
use crate::server::Server;
use crate::sign_in::Person;
use crate::stored::{End, Site};

/// The most links of one call: a larger result may not reach the view.
pub const MOST: usize = 8;

/// What a tool answers: its text, and its `structuredContent`.
pub struct Told {
    pub text: String,
    pub data: Value,
}

/// A link of a video of this app.
struct Linked {
    /// The link at the main address of the project.
    link: String,
    project: ProjectRow,
    /// `None` for a link of `main`.
    commit: Option<CommitId>,
    /// The video in its site.
    video: String,
    /// The branch of the build: a draft, or `main`.
    branch: Option<String>,
    state: State,
}

/// The state of the build of a link.
enum State {
    Ready { id: String, site: Site, sentences: Vec<VideoSentence> },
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
    let comment = takes_comment(server, &linked)?;
    let (id, site, sentences) = match linked.state {
        State::Ready { id, site, sentences } => (id, site, sentences),
        State::Loading => {
            let data = serde_json::to_value(Watched::Loading)?;
            return Ok(Ok(Told { text: "loading".to_owned(), data }));
        }
        State::Error => {
            let data = serde_json::to_value(Watched::Error)?;
            return Ok(Ok(Told { text: "error".to_owned(), data }));
        }
    };
    let Some(video) = site.video(&linked.video) else {
        return Err(format!("the site {id} has no video {}", linked.video).into());
    };
    let player = players::lite(&server.files, &site.aula)?;
    let origin = &server.settings.media.url;
    let player = format!("{origin}/{PLAYER_FOLDER}{}/{player}", site.aula);
    let (site, page) = (card_url(server, person.sign_in, &id, "")?, video.page.clone());
    let text = format!("{site}{page}\n{player}");
    let start = LiteStart { site, video: video.id.clone(), page, comment, fills: false };
    Ok(Ok(Told { text, data: serde_json::to_value(Watched::Ready { player, start, sentences })? }))
}

/// Whether an agent can write a comment on the video of a card: it is the published video, or a video of an open
/// draft. An archived project takes none.
fn takes_comment(server: &Server, linked: &Linked) -> Result<bool, Failure> {
    let Linked { project, commit, branch, .. } = linked;
    if project.archived {
        return Ok(false);
    }
    if commit.is_none() {
        return Ok(true);
    }
    let project = server.open_project(project.clone())?;
    let draft =
        project.zip(branch.as_ref()).and_then(|(project, branch)| draft_of(&project, branch));
    Ok(draft.is_some_and(|draft| matches!(draft.state, DraftState::Open)))
}

/// Reads a link, or says why it is not one of a video. A link whose build runs or failed is one: its card
/// says so.
async fn read(
    server: &Server,
    person: &Person,
    link: &str,
) -> Result<Result<Linked, String>, Failure> {
    let app = &server.settings.app;
    let no = |why: String| Ok(Err(format!("{link} {why}")));
    let url = Url::parse(link).ok().filter(|url| {
        let more = [url.query(), url.fragment()];
        url.origin() == app.root.origin() && more.into_iter().flatten().all(str::is_empty)
    });
    let Some(url) = url else {
        return no(format!(
            "is not a link of this app: give a link of a video that list gave ({}/…)",
            app.url
        ));
    };
    let Some((address, commit, video)) = parts(url.path()) else {
        return no("is not a link of a video of this app".to_owned());
    };
    let project = match server.readable(address, person.in_chat()).await? {
        Ok(project) => project,
        Err(closed) => return no(format!("is no video: {}", closed.why(address))),
    };
    let at = match &commit {
        Some(commit) => Some(commit.clone()),
        None => {
            let project = server.open_project(project.clone())?;
            project.and_then(|project| project.refs.main().cloned())
        }
    };
    let Some(at) = at else {
        return no(format!("is no video: {address} has no published video"));
    };
    let builds = server.builds_of(&project.id, at.as_str()).await?;
    let state = if let Some(build) = current(&builds) {
        let result = server.result(build)?.map(|result| result.end);
        let (Some(End::Passed { site: id, videos, said, .. }), Some(site)) =
            (result, server.site(build)?)
        else {
            return Err(format!("the build {} passed, and has no site", build.id.key()).into());
        };
        if !videos.iter().any(|one| one == video) {
            return no(format!("is no video: the build of {at} has no video {video}"));
        }
        let sentences = said.video(video).map(sentences_of).unwrap_or_default();
        State::Ready { id, site, sentences }
    } else if newest(&builds).is_none_or(|build| build.is_active()) {
        State::Loading
    } else {
        State::Error
    };
    let branch = newest(&builds).map(|build| build.branch.clone());
    let of = commit.as_ref().map(CommitId::as_str);
    let link = server.video_link(&project.address, of, video);
    Ok(Ok(Linked { link, project, commit, video: video.to_owned(), branch, state }))
}

/// `/r/<address>/@<commit>/<video>/`, with no commit for `main`.
fn parts(path: &str) -> Option<(&str, Option<CommitId>, &str)> {
    let (address, rest) = path.strip_prefix("/r/")?.split_once('/')?;
    let (commit, rest) = match rest.strip_prefix('@') {
        Some(rest) => {
            let (commit, rest) = rest.split_once('/')?;
            (Some(CommitId::parse(commit)?), rest)
        }
        None => (None, rest),
    };
    let video = rest.strip_suffix('/')?;
    let whole = !video.contains('/') && !video.is_empty();
    whole.then_some((address, commit, video))
}

/// The card of a link. Its line has the ids of git, which the card does not show.
async fn card(server: &Server, linked: Linked) -> Result<(String, Card), Failure> {
    let Linked { link, project: row, commit, video, branch, state } = linked;
    let (name, address, archived) = (row.name.clone(), row.address.to_string(), row.archived);
    let mark = if archived { ", archived" } else { "" };
    let site = match &state {
        State::Ready { site, .. } => Some(site),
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
    let project = server.open_project(row)?;
    let (base, version) = match &project {
        Some(project) => {
            let versions = project.versions()?;
            let version = version_at(&versions, &commit).map(|version| version.number);
            (base_of(project, &versions, &commit)?, version)
        }
        None => (Base::First, None),
    };
    let branch = branch.filter(|branch| branch != "main");
    let mut page = link.clone();
    let mut draft = None;
    if let Some((project, branch)) = project.as_ref().zip(branch.as_ref())
        && let Some(TopBarDraft { state, href }) = draft_of(project, branch)
        // The card of an open draft has the button Review and publish: nobody publishes an archived project.
        && !(archived && matches!(state, DraftState::Open))
    {
        if matches!(state, DraftState::Open) {
            page = format!("{}{href}", server.settings.app.url);
        }
        draft = Some(CardDraft { name: server.branch_name(&project.id, branch).await?, state });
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
