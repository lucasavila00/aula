//! The limits of a person: `docs/adr/34-cloud-rate-limits.md`. The table `starts` has a row for each MCP call and each token of
//! the tool `remote` of the last hour, the runs are the builds, and `speech_calls` has the cost of each sentence.

use aula_cloud_store::people::PersonId;
use aula_contract::Dollars;
use chrono::{DateTime, TimeDelta, Utc};

use crate::answer::Failure;
use crate::server::Server;
use crate::settings::Limits;
use crate::sign_in::Person;

/// The most dollars for speech of one person in a period that ends now.
struct SpeechLimit {
    most: Dollars,
    /// Its name in the settings.
    setting: &'static str,
    period: &'static str,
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
}

/// The three limits of a person: the hour, the day and the week. Each person has those of the settings.
const fn speech_limits(limits: &Limits) -> [SpeechLimit; 3] {
    [
        SpeechLimit {
            most: limits.speech_dollars_per_person_per_hour,
            setting: "speechDollarsPerPersonPerHour",
            period: "one hour",
            hours: 1,
        },
        SpeechLimit {
            most: limits.speech_dollars_per_person_per_day,
            setting: "speechDollarsPerPersonPerDay",
            period: "one day",
            hours: 24,
        },
        SpeechLimit {
            most: limits.speech_dollars_per_person_per_week,
            setting: "speechDollarsPerPersonPerWeek",
            period: "one week",
            hours: 7 * 24,
        },
    ]
}

/// What `person` used of the hour, the day and the week, in all the organizations.
pub async fn speech_use(server: &Server, person: &PersonId) -> Result<[SpeechUse; 3], Failure> {
    let [hour, day, week] = speech_limits(&server.settings.limits);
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

/// Why `person` can start no speech that costs money now. `who` names them in the text. It reserves nothing, as `no_build`.
pub async fn no_speech(
    server: &Server,
    person: &PersonId,
    who: &str,
) -> Result<Option<String>, Failure> {
    let uses = speech_use(server, person).await?;
    // When more than one is reached, the last one to end is the one that counts.
    let reached = uses.into_iter().filter_map(|of| Some((of.again?, of)));
    let Some((again, SpeechUse { limit, used, .. })) = reached.max_by_key(|&(again, _)| again)
    else {
        return Ok(None);
    };
    // The text has no seconds: the next minute is not too early.
    let again = (again + TimeDelta::minutes(1)).format("%H:%M UTC on %-d %B");
    Ok(Some(format!(
        "Speech limit reached: {} in {} ({}). {who} used {}. Try again after {again}.",
        limit.most.for_person(),
        limit.period,
        limit.setting,
        used.for_person(),
    )))
}

/// Why `person` can start no build now: the builds of the hour, or the speech, which a build can need. A push and a retry of a
/// build ask it before they do anything. It reserves nothing, so two requests at the same time can both pass.
pub async fn no_build(server: &Server, person: &Person) -> Result<Option<String>, Failure> {
    let builds = server.settings.limits.builds_per_person_per_hour;
    let hour = sqlx::query!(
        r#"SELECT COUNT(*) AS "started!", MIN(queued_at) AS oldest
           FROM runs JOIN tasks ON tasks.id = task WHERE kind = 'build' AND asked_by = $1 AND NOT by_server
             AND queued_at >= now() - interval '1 hour'"#,
        person.id.key(),
    )
    .fetch_one(&server.store.database)
    .await?;
    let Some(oldest) = hour.oldest.filter(|_| hour.started >= i64::from(builds.get())) else {
        return no_speech(server, &person.id, &person.email).await;
    };
    let after = (oldest + TimeDelta::hours(1)).format("%H:%M");
    let name = if builds.get() == 1 { "build" } else { "builds" };
    Ok(Some(format!(
        "Build limit reached: {builds} {name} in one hour (buildsPerPersonPerHour) for {}. Try again after {after} UTC.",
        person.email
    )))
}

/// Counts a call of a tool by `person`, or gives what the agent reads when it is over the limit.
pub async fn count_call(server: &Server, person: &Person) -> Result<Result<(), String>, Failure> {
    let tools = server.settings.limits.mcp_tool_calls_per_person_per_hour;
    if let Some(after) = over(server, "tool", &person.id, tools.get()).await? {
        let calls = if tools.get() == 1 { "MCP tool call" } else { "MCP tool calls" };
        return Ok(Err(format!(
            "Tool call limit reached: {tools} {calls} in one hour (mcpToolCallsPerPersonPerHour) for {}.\nTry again after {after}.",
            person.email
        )));
    }
    Ok(Ok(()))
}

/// Counts a write token of `person`, or gives what the agent reads when it is over the limit.
pub async fn count_token(server: &Server, person: &Person) -> Result<Result<(), String>, Failure> {
    let tokens = server.settings.limits.git_tokens_per_person_per_hour;
    if let Some(after) = over(server, "token", &person.id, tokens.get()).await? {
        let write = if tokens.get() == 1 { "write token" } else { "write tokens" };
        return Ok(Err(format!(
            "Token limit reached: {tokens} {write} in one hour (gitTokensPerPersonPerHour) for {}.\nTry again after {after}.",
            person.email
        )));
    }
    Ok(Ok(()))
}

/// Counts a call of `person`. Over the limit it counts none, and gives the time to try again, as `HH:MM`:
/// one hour after the oldest call.
async fn over(
    server: &Server,
    kind: &str,
    person: &PersonId,
    most: u32,
) -> Result<Option<String>, Failure> {
    let mut change = server.store.database.begin().await?;
    // Two calls at the same time do not count the same rows.
    sqlx::query!("SELECT id FROM people WHERE id = $1 FOR UPDATE", person.key())
        .fetch_one(&mut *change)
        .await?;
    sqlx::query!(
        "DELETE FROM starts WHERE person = $1 AND at <= now() - interval '1 hour'",
        person.key(),
    )
    .execute(&mut *change)
    .await?;
    let counted = sqlx::query!(
        r#"SELECT COUNT(*) AS "count!", MIN(at) AS oldest FROM starts WHERE kind = $1 AND person = $2"#,
        kind,
        person.key(),
    )
    .fetch_one(&mut *change)
    .await?;
    if counted.count >= i64::from(most) {
        change.commit().await?;
        let after = counted.oldest.unwrap_or_else(Utc::now) + TimeDelta::hours(1);
        return Ok(Some(after.format("%H:%M").to_string()));
    }
    sqlx::query!(
        "INSERT INTO starts (kind, person, at) VALUES ($1, $2, now())",
        kind,
        person.key(),
    )
    .execute(&mut *change)
    .await?;
    change.commit().await?;
    Ok(None)
}
