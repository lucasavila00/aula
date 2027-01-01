//! What the pages and the tools show of the end of a build: its errors and its warnings.

use std::cmp::Reverse;
use std::collections::BTreeMap;

use aula_cloud_contract::{NewSpeech, PageOf, WarningCount};
use aula_cloud_store::stored::RunReport;
use aula_cloud_store::tasks::TaskId;
use aula_contract::{Dollars, Finding};

use crate::answer::Failure;
use crate::paging::page;
use crate::server::Server;

/// The page at `cursor` of the warnings that have this video and this rule: `None` keeps each one.
pub fn warnings(
    warnings: &[Finding],
    video: Option<&str>,
    rule: Option<&str>,
    cursor: Option<&str>,
    size: usize,
) -> Result<PageOf<Finding>, String> {
    let kept = warnings.iter().filter(|one| {
        (video.is_none() || one.video.as_deref() == video)
            && (rule.is_none() || one.rule.as_deref() == rule)
    });
    page(cursor, size, kept.clone().count(), |range| {
        kept.skip(range.start).take(range.len()).cloned().collect()
    })
}

/// How many warnings have each video and rule, most first.
pub fn summary_of(warnings: &[Finding]) -> Vec<WarningCount> {
    let mut counts = BTreeMap::new();
    for Finding { video, rule, .. } in warnings {
        *counts.entry((video, rule)).or_default() += 1;
    }
    let mut summary: Vec<_> = counts
        .into_iter()
        .map(|((video, rule), count)| WarningCount {
            video: video.clone(),
            rule: rule.clone(),
            count,
        })
        .collect();
    summary.sort_by_key(|one| Reverse(one.count));
    summary
}

/// Why the run with the report `report` did not pass. A run that did not end has no error.
pub fn errors(report: Option<&RunReport>) -> &[Finding] {
    report.map_or(&[], |report| &report.errors)
}

impl Server {
    /// The new speech of all the runs of the build `task`.
    pub async fn new_speech(&self, task: TaskId) -> Result<Option<NewSpeech>, Failure> {
        let of = sqlx::query!(
            r#"SELECT COUNT(*) FILTER (WHERE result = 'new') AS "sentences!",
                 COALESCE(SUM(cost_microdollars), 0)::BIGINT AS "cost!"
               FROM speech_calls JOIN runs ON runs.id = run WHERE task = $1"#,
            task.key(),
        )
        .fetch_one(&self.store.database)
        .await?;
        if of.sentences == 0 && of.cost == 0 {
            return Ok(None);
        }
        let cost = Dollars::of_micros(of.cost.try_into()?).for_person();
        Ok(Some(NewSpeech { sentences: of.sentences, cost }))
    }
}

#[cfg(test)]
pub mod tests;
