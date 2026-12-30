//! The limits of a person: `docs/adr/34-cloud-rate-limits.md`. The table `starts` has a row for each MCP call, each token of
//! the tool `remote` and each sentence of a narration URL of the last hour, the runs are the builds, and `speech_calls` has the cost of each sentence.

use std::fmt::Display;

use aula_cloud_contract::{InstallationSetting, PlanPeriod, PlanUse};
use aula_cloud_store::iso;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::settings::Settings;
use aula_contract::Dollars;
use chrono::{DateTime, TimeDelta, Utc};

use crate::answer::Failure;
use crate::server::Server;
use crate::sign_in::Person;

/// The most dollars for speech of one person in a period that ends now.
struct SpeechLimit {
    most: Dollars,
    period: PlanPeriod,
    hours: i32,
}

/// What a person used of a `SpeechLimit`.
pub struct SpeechUse {
    limit: SpeechLimit,
    used: Dollars,
    /// Set when the limit is reached: the time when so many old costs are out of the period that the sum is less than it.
    again: Option<DateTime<Utc>>,
}

impl SpeechUse {
    /// What the person can still use.
    pub const fn left(&self) -> Dollars {
        self.limit.most.left_after(self.used)
    }

    /// Its bar on the page Narration.
    pub fn bar(&self) -> PlanUse {
        PlanUse {
            period: self.limit.period,
            used: self.used,
            limit: self.limit.most,
            again: self.again.map(|again| iso(next_minute(again))),
        }
    }
}

/// The three limits of a person: the hour, the day and the week. Each person has those of the settings.
const fn speech_limits(settings: &Settings) -> [SpeechLimit; 3] {
    [
        SpeechLimit {
            most: settings.speech_dollars_per_person_per_hour,
            period: PlanPeriod::Hour,
            hours: 1,
        },
        SpeechLimit {
            most: settings.speech_dollars_per_person_per_day,
            period: PlanPeriod::Day,
            hours: 24,
        },
        SpeechLimit {
            most: settings.speech_dollars_per_person_per_week,
            period: PlanPeriod::Week,
            hours: 7 * 24,
        },
    ]
}

/// What `person` used of the hour, the day and the week, in all the organizations.
pub async fn speech_use(
    server: &Server,
    settings: &Settings,
    person: &PersonId,
) -> Result<[SpeechUse; 3], Failure> {
    let [hour, day, week] = speech_limits(settings);
    Ok([
        used_of(server, person, hour).await?,
        used_of(server, person, day).await?,
        used_of(server, person, week).await?,
    ])
}

async fn used_of(
    server: &Server,
    person: &PersonId,
    limit: SpeechLimit,
) -> Result<SpeechUse, Failure> {
    // `since` is the sum of a call and of all the newer ones. The newest call with a `since` that reaches the limit is the
    // last one that must be out of the period.
    let sums = sqlx::query!(
        r#"SELECT COALESCE(SUM(cost_microdollars), 0)::BIGINT AS "used!",
             MAX(at) FILTER (WHERE since >= $3) + make_interval(hours => $2) AS again
           FROM (SELECT at, cost_microdollars, SUM(cost_microdollars) OVER (ORDER BY at DESC)::BIGINT AS since
             FROM speech_calls
             WHERE person = $1 AND cost_microdollars > 0 AND at > now() - make_interval(hours => $2)) calls"#,
        person.key(),
        limit.hours,
        i64::try_from(limit.most.micros())?,
    )
    .fetch_one(&server.store.database)
    .await?;
    let used = Dollars::of_micros(sums.used.try_into()?);
    Ok(SpeechUse { limit, used, again: sums.again })
}

/// Why `person` can start no speech that costs money now. It reserves nothing, as `no_build`.
pub async fn no_speech(
    server: &Server,
    settings: &Settings,
    person: &Person,
) -> Result<Option<String>, Failure> {
    let uses = speech_use(server, settings, &person.id).await?;
    // When more than one is reached, the last one to end is the one that counts.
    let reached = uses.into_iter().filter_map(|of| Some((of.again?, of)));
    let Some((again, SpeechUse { limit, used, .. })) = reached.max_by_key(|&(again, _)| again)
    else {
        return Ok(None);
    };
    let (period, setting) = match limit.period {
        PlanPeriod::Hour => ("one hour", InstallationSetting::SpeechDollarsPerPersonPerHour),
        PlanPeriod::Day => ("one day", InstallationSetting::SpeechDollarsPerPersonPerDay),
        PlanPeriod::Week => ("one week", InstallationSetting::SpeechDollarsPerPersonPerWeek),
    };
    Ok(Some(format!(
        "Speech limit reached: {} in {period}. {} used {}. Try again after {}. {}",
        limit.most.for_person(),
        person.email,
        used.for_person(),
        minute(again),
        setting.place(),
    )))
}

/// The minute after `time`: a person reads no seconds, and must not try too early.
fn next_minute(time: DateTime<Utc>) -> DateTime<Utc> {
    time + TimeDelta::minutes(1)
}

/// The text of [`next_minute`].
fn minute(time: DateTime<Utc>) -> impl Display {
    next_minute(time).format("%H:%M UTC on %-d %B")
}

/// Why `person` can start no build now: the builds of the hour, or the speech, which a build can need. A push and a retry of a
/// build ask it before they do anything. It reserves nothing, so two requests at the same time can both pass.
pub async fn no_build(
    server: &Server,
    settings: &Settings,
    person: &Person,
) -> Result<Option<String>, Failure> {
    let builds = settings.builds_per_person_per_hour;
    let hour = sqlx::query!(
        r#"SELECT COUNT(*) AS "started!", MIN(queued_at) AS oldest
           FROM runs JOIN tasks ON tasks.id = task WHERE kind = 'build' AND asked_by = $1 AND NOT by_server
             AND queued_at >= now() - interval '1 hour'"#,
        person.id.key(),
    )
    .fetch_one(&server.store.database)
    .await?;
    let Some(oldest) = hour.oldest.filter(|_| hour.started >= i64::from(builds.get())) else {
        return no_speech(server, settings, person).await;
    };
    let after = (oldest + TimeDelta::hours(1)).format("%H:%M");
    let name = if builds.get() == 1 { "build" } else { "builds" };
    Ok(Some(format!(
        "Build limit reached: {builds} {name} in one hour for {}. Try again after {after} UTC. {}",
        person.email,
        InstallationSetting::BuildsPerPersonPerHour.place()
    )))
}

/// Counts a call of a tool by `person`, or gives what the agent reads when it is over the limit.
pub async fn count_call(
    server: &Server,
    settings: &Settings,
    person: &Person,
) -> Result<Result<(), String>, Failure> {
    let tools = settings.mcp_tool_calls_per_person_per_hour;
    if let Some(after) = over(server, "tool", &person.id, tools.get()).await? {
        let calls = if tools.get() == 1 { "MCP tool call" } else { "MCP tool calls" };
        return Ok(Err(format!(
            "Tool call limit reached: {tools} {calls} in one hour for {}.\nTry again after {}. {}",
            person.email,
            after.format("%H:%M"),
            InstallationSetting::McpToolCallsPerPersonPerHour.place()
        )));
    }
    Ok(Ok(()))
}

/// Counts a sentence that `person` asks of a narration URL, or gives what the agent reads when it is over the limit.
pub async fn count_sentence(
    server: &Server,
    settings: &Settings,
    person: &Person,
) -> Result<Result<(), String>, Failure> {
    let calls = settings.speech_calls_per_person_per_hour;
    if let Some(after) = over(server, "sentence", &person.id, calls.get()).await? {
        let sentences = if calls.get() == 1 { "sentence" } else { "sentences" };
        return Ok(Err(format!(
            "Sentence limit reached: {calls} {sentences} in one hour for {}. Try again after {}. {}",
            person.email,
            minute(after),
            InstallationSetting::SpeechCallsPerPersonPerHour.place()
        )));
    }
    Ok(Ok(()))
}

/// Counts a write token of `person`, or gives what the agent reads when it is over the limit.
pub async fn count_token(
    server: &Server,
    settings: &Settings,
    person: &Person,
) -> Result<Result<(), String>, Failure> {
    let tokens = settings.git_tokens_per_person_per_hour;
    if let Some(after) = over(server, "token", &person.id, tokens.get()).await? {
        let write = if tokens.get() == 1 { "write token" } else { "write tokens" };
        return Ok(Err(format!(
            "Token limit reached: {tokens} {write} in one hour for {}.\nTry again after {}. {}",
            person.email,
            after.format("%H:%M"),
            InstallationSetting::GitTokensPerPersonPerHour.place()
        )));
    }
    Ok(Ok(()))
}

/// Counts a call of `person`. Over the limit it counts none, and gives the time to try again: one hour after the oldest call.
/// It locks nothing, so two calls at the same time can both pass.
async fn over(
    server: &Server,
    kind: &str,
    person: &PersonId,
    most: u32,
) -> Result<Option<DateTime<Utc>>, Failure> {
    let database = &server.store.database;
    sqlx::query!(
        "DELETE FROM starts WHERE person = $1 AND at <= now() - interval '1 hour'",
        person.key(),
    )
    .execute(database)
    .await?;
    let counted = sqlx::query!(
        r#"SELECT COUNT(*) AS "count!", MIN(at) AS oldest FROM starts WHERE kind = $1 AND person = $2"#,
        kind,
        person.key(),
    )
    .fetch_one(database)
    .await?;
    if let Some(oldest) = counted.oldest.filter(|_| counted.count >= i64::from(most)) {
        return Ok(Some(oldest + TimeDelta::hours(1)));
    }
    sqlx::query!(
        "INSERT INTO starts (kind, person, at) VALUES ($1, $2, now())",
        kind,
        person.key(),
    )
    .execute(database)
    .await?;
    Ok(None)
}
