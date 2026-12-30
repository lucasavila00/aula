//! The reads of the table `speech_calls` for the page Narration. The git + build server writes the rows, and `limits.rs`
//! adds them for the limits. There is no table of sums: each read adds the rows again.

use std::cmp::Reverse;
use std::collections::BTreeMap;

use aula_cloud_contract::{
    DayCost, PROJECT, PageAfter, PersonCost, Speaker, Speakers, SpeechCall, SpeechFrom, VoiceCost,
};
use aula_cloud_store::iso;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::runs::RunId;
use aula_cloud_values::{Right, SpeechResult};
use aula_contract::Dollars;
use chrono::{Days, NaiveDate, NaiveTime, Utc};
use serde::Deserialize as _;
use serde::de::value::{self, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::{Decode, Postgres, Type};

use crate::answer::Failure;
use crate::pages::view::path_of;
use crate::paging::{Asked, asked, page_after};
use crate::roles::Member;
use crate::runs::run_href;
use crate::server::Server;

/// The most rows that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;
/// The days of the chart: today, and those before it.
const DAYS: u64 = 30;

/// The rows that a person sees in their organization. Only [`Seen::by`] makes it, so a read cannot forget who asks.
pub struct Seen<'a> {
    member: &'a Member,
    /// `None`: those of all the people.
    person: Option<&'a str>,
}

impl<'a> Seen<'a> {
    /// An organization admin sees the rows of the person `asked`, or of all the people. Each other person sees only their own ones.
    pub fn by(member: &'a Member, asked: Option<&'a str>) -> Self {
        let sees_all = member.role.has(Right::ReadAllNarration);
        let person = if sees_all { asked } else { Some(member.person.id.key()) };
        Self { member, person }
    }
}

/// The cost of the last days.
pub struct SpeechCost {
    /// Each of the days, the oldest first.
    pub days: Vec<DayCost>,
    /// The highest first.
    pub voices: Vec<VoiceCost>,
}

/// The column `result`: the text of a [`SpeechResult`].
#[derive(Debug)]
struct ResultColumn(SpeechResult);

impl Type<Postgres> for ResultColumn {
    fn type_info() -> PgTypeInfo {
        <str as Type<Postgres>>::type_info()
    }
}

impl<'r> Decode<'r, Postgres> for ResultColumn {
    fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Postgres>>::decode(value)?;
        Ok(Self(SpeechResult::deserialize::<StrDeserializer<value::Error>>(StrDeserializer::new(
            text,
        ))?))
    }
}

/// A query of the rows of [`Server::speech_calls`], with its order. It finds the rows before it reads the other tables, so
/// Postgres stops at the first ones. The search is `has_words` with the column `searched`, which has the text and the voice.
macro_rules! calls {
    ($is_there:literal, $order:literal, $seen:expr, $words:expr, $call:expr, $many:expr, $skip:expr) => {
        sqlx::query!(
            r#"SELECT calls.id, at, email, voice, text, result AS "result: ResultColumn", cost_microdollars,
                 run AS "run: RunId", project AS "project?: ProjectId"
               FROM (SELECT id, at, person, voice, text, result, cost_microdollars, run
                 FROM speech_calls
                 WHERE org = $1 AND ($2::TEXT IS NULL OR person = $2)
                   AND NOT EXISTS (SELECT FROM unnest(ARRAY(SELECT plain(word) FROM unnest($3::TEXT[]) AS word)) AS word
                     WHERE strpos(searched, word) = 0)
                   AND ($4::BIGINT IS NULL OR "#
                + $is_there
                + ") ORDER BY id "
                + $order
                + " LIMIT $5 OFFSET $6) calls
                 JOIN people ON people.id = person
                 LEFT JOIN runs ON runs.id = run LEFT JOIN tasks ON tasks.id = task
               ORDER BY calls.id DESC",
            $seen.member.org.id.key(),
            $seen.person,
            $words,
            $call,
            $many,
            $skip,
        )
    };
}

impl Server {
    /// The page at `cursor` of the rows of `seen` that have `words` in the sentence or in the id of the voice, newest first,
    /// or why there is none.
    pub async fn speech_calls(
        &self,
        seen: &Seen<'_>,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<PageAfter<SpeechCall>, String>, Failure> {
        let database = &self.store.database;
        let after = match asked::<i64>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(call)) => Some(call),
            // The row that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(call)) => {
                let size = i64::try_from(ROWS_OF_PAGE)?;
                calls!("id > $4", "ASC", seen, words, Some(call), 1, size)
                    .fetch_optional(database)
                    .await?
                    .map(|row| row.id)
            }
            Err(why) => return Ok(Err(why)),
        };
        let many = i64::try_from(ROWS_OF_PAGE + 1)?;
        let rows =
            calls!("id < $4", "DESC", seen, words, after, many, 0).fetch_all(database).await?;
        let page = page_after(rows, ROWS_OF_PAGE, after.as_ref(), |row| row.id);
        let projects = self.readable_projects(&seen.member.reader()).await?;
        let mut calls = Vec::new();
        for row in page.items {
            let project = projects.iter().find(|project| Some(&project.id) == row.project.as_ref());
            let from = match (row.run, project) {
                (None, _) => SpeechFrom::Computer,
                (Some(_), None) => SpeechFrom::Hidden,
                (Some(run), Some(project)) if seen.member.person.code_mode => SpeechFrom::Build {
                    name: format!("Run {}", run.key()),
                    href: run_href(project, run),
                },
                (Some(_), Some(project)) => SpeechFrom::Build {
                    name: project.name.clone(),
                    href: PROJECT.href(&path_of(project), &()),
                },
            };
            calls.push(SpeechCall {
                time: iso(row.at),
                person: row.email,
                voice: row.voice,
                text: row.text,
                from,
                result: row.result.0,
                cost: Dollars::of_micros(row.cost_microdollars.try_into()?),
            });
        }
        Ok(Ok(PageAfter {
            items: calls,
            previous_cursor: page.previous_cursor,
            next_cursor: page.next_cursor,
        }))
    }

    /// What the rows of `seen` cost in the last [`DAYS`] days of UTC.
    pub async fn speech_cost(&self, seen: &Seen<'_>) -> Result<SpeechCost, Failure> {
        let today = Utc::now().date_naive();
        let first = today - Days::new(DAYS - 1);
        let sums = sqlx::query!(
            r#"SELECT day AS "day!", email, voice, cost AS "cost!"
               FROM (SELECT (at AT TIME ZONE 'UTC')::DATE AS day, person, voice, SUM(cost_microdollars)::BIGINT AS cost
                 FROM speech_calls
                 WHERE org = $1 AND ($2::TEXT IS NULL OR person = $2) AND cost_microdollars > 0 AND at >= $3
                 GROUP BY day, person, voice) sums
                 JOIN people ON people.id = person"#,
            seen.member.org.id.key(),
            seen.person,
            first.and_time(NaiveTime::MIN).and_utc(),
        )
        .fetch_all(&self.store.database)
        .await?;
        let mut days: BTreeMap<NaiveDate, BTreeMap<String, Dollars>> = first
            .iter_days()
            .take_while(|day| *day <= today)
            .map(|day| (day, BTreeMap::new()))
            .collect();
        let mut voices: BTreeMap<String, Dollars> = BTreeMap::new();
        for sum in sums {
            let cost = Dollars::of_micros(sum.cost.try_into()?);
            *days.entry(sum.day).or_default().entry(sum.email).or_insert(Dollars::ZERO) += cost;
            *voices.entry(sum.voice).or_insert(Dollars::ZERO) += cost;
        }
        let days = days.into_iter().map(|(day, people)| DayCost {
            day: day.to_string(),
            people: people.into_iter().map(|(person, cost)| PersonCost { person, cost }).collect(),
        });
        let voices = voices.into_iter().map(|(voice, cost)| VoiceCost { voice, cost });
        let mut voices: Vec<_> = voices.collect();
        voices.sort_by_key(|of| Reverse(of.cost.micros()));
        Ok(SpeechCost { days: days.collect(), voices })
    }

    /// The people that `member` can choose. `None`: the member is no organization admin.
    pub async fn speakers(&self, member: &Member) -> Result<Option<Speakers>, Failure> {
        if !member.role.has(Right::ReadAllNarration) {
            return Ok(None);
        }
        let me = member.person.id.key();
        let others = sqlx::query_as!(
            Speaker,
            "SELECT id, email FROM people
             WHERE id <> $2 AND EXISTS (SELECT FROM speech_calls WHERE org = $1 AND person = people.id)
             ORDER BY email, id",
            member.org.id.key(),
            me,
        )
        .fetch_all(&self.store.database)
        .await?;
        Ok(Some(Speakers { me: me.to_owned(), others }))
    }
}
