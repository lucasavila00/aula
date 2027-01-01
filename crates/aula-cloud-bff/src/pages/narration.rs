//! The page Narration: what a person used of their plan, the cost of each day and of each voice, and the sentences.

use crate::answer::Reply;
use aula_cloud_contract::{NarrationProps, NarrationQuery, OrgPath, Refusal, Speakers};
use aula_inertia::{Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::view::{View, page_head};
use crate::limits::{SpeechUse, speech_use};
use crate::paging::at_url;
use crate::search::words_of;
use crate::speech_calls::Seen;

pub async fn narration(
    _: WebApp,
    view: View,
    request: Request,
    _: OrgPath,
    NarrationQuery { q, person, cursor }: NarrationQuery,
) -> Result<NarrationProps, Reply> {
    let server = &view.server;
    let people = server.speakers(&view.member).await?;
    if let (Some(Speakers { me, others }), Some(asked)) = (&people, &person)
        && asked != me
        && !others.iter().any(|other| other.id == *asked)
    {
        return Err(failure(StatusCode::BAD_REQUEST, Refusal::NoPerson));
    }
    let seen = Seen::by(&view.member, person.as_deref());
    let calls = server.speech_calls(&seen, &words_of(q.as_deref()), cursor.as_deref()).await?;
    let calls = at_url(&request, calls, |page| page.previous_cursor.as_ref())?;
    let cost = server.speech_cost(&seen).await?;
    let plan = speech_use(server, &view.settings, &view.member.person.id).await?;
    Ok(NarrationProps {
        bar: view.bar_of_home(),
        head: page_head(&["Narration"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        plan: plan.iter().map(SpeechUse::bar).collect(),
        people,
        days: cost.days,
        voices: cost.voices,
        calls,
    })
}
