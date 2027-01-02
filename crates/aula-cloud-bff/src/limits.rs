//! The limits of a person: `docs/adr/34-cloud-rate-limits.md`. The table `starts` has a row for each MCP call, each token of
//! the tool `remote` and each sentence of a narration URL of the last hour, the runs are the builds, and `speech_calls` has the cost of each sentence.

use std::num::NonZeroU32;

use aula_cloud_contract::{PlanPeriod, PlanUse, Refusal, limit_text};
use aula_cloud_rules::InstallSetting;
use aula_cloud_store::iso;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::settings::Settings;
use aula_contract::Dollars;
use aula_diagnostic::plural;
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
            again: self.again.map(next_minute),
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
) -> Result<Option<Refusal>, Failure> {
    let uses = speech_use(server, settings, &person.id).await?;
    // When more than one is reached, the last one to end is the one that counts.
    let reached = uses.into_iter().filter_map(|of| Some((of.again?, of)));
    let Some((again, SpeechUse { limit, used, .. })) = reached.max_by_key(|&(again, _)| again)
    else {
        return Ok(None);
    };
    let setting = match limit.period {
        PlanPeriod::Hour => InstallSetting::SpeechDollarsPerPersonPerHour,
        PlanPeriod::Day => InstallSetting::SpeechDollarsPerPersonPerDay,
        PlanPeriod::Week => InstallSetting::SpeechDollarsPerPersonPerWeek,
    };
    Ok(Some(Refusal::SpeechLimit {
        most: limit.most,
        used,
        period: limit.period,
        email: person.email.clone(),
        again: next_minute(again),
        setting,
    }))
}

/// The minute after `time`, in ISO 8601: a person reads no seconds, and must not try too early. Each limit gives
/// this time.
fn next_minute(time: DateTime<Utc>) -> String {
    iso(time + TimeDelta::minutes(1))
}

/// Why `person` can start no build now: the builds of the hour, or the speech, which a build can need. A push and a retry of a
/// build ask it before they do anything. It reserves nothing, so two requests at the same time can both pass.
pub async fn no_build(
    server: &Server,
    settings: &Settings,
    person: &Person,
) -> Result<Option<Refusal>, Failure> {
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
    Ok(Some(Refusal::BuildLimit {
        most: builds.get(),
        email: person.email.clone(),
        again: next_minute(oldest + TimeDelta::hours(1)),
        setting: InstallSetting::BuildsPerPersonPerHour,
    }))
}

/// What only an agent does, with a limit of an hour. The web app shows none of these limits.
#[derive(Clone, Copy)]
pub enum Counted {
    /// A call of an MCP tool.
    ToolCall,
    /// A sentence of a narration URL.
    Sentence,
    /// A write token of the tool `remote`.
    Token,
}

impl Counted {
    /// Its `kind` in the table `starts`.
    const fn kind(self) -> &'static str {
        match self {
            Self::ToolCall => "tool",
            Self::Sentence => "sentence",
            Self::Token => "token",
        }
    }

    /// The name of its limit.
    const fn name(self) -> &'static str {
        match self {
            Self::ToolCall => "Tool call",
            Self::Sentence => "Sentence",
            Self::Token => "Token",
        }
    }

    /// One of it, and more.
    const fn noun(self) -> [&'static str; 2] {
        match self {
            Self::ToolCall => ["MCP tool call", "MCP tool calls"],
            Self::Sentence => ["sentence", "sentences"],
            Self::Token => ["write token", "write tokens"],
        }
    }

    /// The setting of its limit, and the value.
    const fn limit(self, settings: &Settings) -> (InstallSetting, NonZeroU32) {
        match self {
            Self::ToolCall => (
                InstallSetting::McpToolCallsPerPersonPerHour,
                settings.mcp_tool_calls_per_person_per_hour,
            ),
            Self::Sentence => (
                InstallSetting::SpeechCallsPerPersonPerHour,
                settings.speech_calls_per_person_per_hour,
            ),
            Self::Token => {
                (InstallSetting::GitTokensPerPersonPerHour, settings.git_tokens_per_person_per_hour)
            }
        }
    }
}

/// Counts one `counted` of `person`. Over the limit it counts none, and gives what the agent reads: they can try again one hour
/// after the oldest one. It locks nothing, so two at the same time can both pass.
pub async fn count_one(
    server: &Server,
    settings: &Settings,
    person: &Person,
    counted: Counted,
) -> Result<Option<String>, Failure> {
    let (setting, most) = counted.limit(settings);
    let database = &server.store.database;
    sqlx::query!(
        "DELETE FROM starts WHERE person = $1 AND at <= now() - interval '1 hour'",
        person.id.key(),
    )
    .execute(database)
    .await?;
    let hour = sqlx::query!(
        r#"SELECT COUNT(*) AS "count!", MIN(at) AS oldest FROM starts WHERE kind = $1 AND person = $2"#,
        counted.kind(),
        person.id.key(),
    )
    .fetch_one(database)
    .await?;
    if let Some(oldest) = hour.oldest.filter(|_| hour.count >= i64::from(most.get())) {
        let [one, more] = counted.noun();
        let most = plural(most.get() as usize, one, more);
        let (name, email) = (counted.name(), &person.email);
        let again = next_minute(oldest + TimeDelta::hours(1));
        let reached = format_args!("{name} limit reached: {most} in one hour for {email}");
        return Ok(Some(limit_text(reached, &again, setting)));
    }
    sqlx::query!(
        "INSERT INTO starts (kind, person, at) VALUES ($1, $2, now())",
        counted.kind(),
        person.id.key(),
    )
    .execute(database)
    .await?;
    Ok(None)
}
