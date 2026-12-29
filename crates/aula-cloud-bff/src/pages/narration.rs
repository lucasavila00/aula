//! The page Narration: what a person used of their plan, the cost of each day and of each voice, and the sentences.

use aula_cloud_contract::{NARRATION, NarrationProps, NarrationQuery, OrgPath, ShowNarration};
use aula_inertia::{Reply, Request, failure, page_at};
use axum::http::StatusCode;

use super::WebApp;
use super::view::{View, page_head};
use crate::limits::{SpeechUse, speech_use};
use crate::search::words_of;
use crate::speech_calls::Seen;

pub async fn narration(
    _: WebApp,
    view: View,
    _: Request,
    _: OrgPath,
    query: NarrationQuery,
) -> Result<NarrationProps, Reply> {
    narration_page(&view, &query, None).await
}

/// The page, with another page of its sentences.
pub async fn show(_: WebApp, view: View, _: Request, body: ShowNarration) -> Result<Reply, Reply> {
    let ShowNarration { query, cursor } = body;
    let page = narration_page(&view, &query, cursor.as_deref()).await?;
    Ok(page_at(&NARRATION, &view.org(), &query, &page))
}

/// The page with the page at `cursor` of the sentences that `query` keeps.
async fn narration_page(
    view: &View,
    query: &NarrationQuery,
    cursor: Option<&str>,
) -> Result<NarrationProps, Reply> {
    let server = &view.server;
    let seen = Seen::by(&view.member, query.person.as_deref());
    let calls = server.speech_calls(&seen, &words_of(query.q.as_deref()), cursor).await?;
    let calls = calls.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let cost = server.speech_cost(&seen).await?;
    let plan = speech_use(server, &view.member.person.id).await?;
    Ok(NarrationProps {
        bar: view.bar_of_home(),
        head: page_head(&["Narration"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        plan: plan.iter().map(SpeechUse::bar).collect(),
        people: server.speakers(&view.member).await?,
        person: seen.person().map(str::to_owned),
        days: cost.days,
        voices: cost.voices,
        calls,
    })
}
