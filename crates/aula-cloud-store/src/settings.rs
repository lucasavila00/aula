//! The settings of the install that an install admin changes on the page Settings of the Install Admin Panel: the row of the table `settings`.
//!
//! Each server keeps them in its memory ([`Kept`]) and reads them again each minute. A read of them gives all of
//! the settings of one moment, so it never sees a part of a change.

use std::num::NonZeroU32;
use std::sync::{Arc, PoisonError, RwLock};
use std::time::Duration;

use aula_cloud_contract::AgentSetup;
use aula_contract::Dollars;
use aula_diagnostic::causes;
use sqlx::{PgConnection, PgExecutor, PgPool};
use tokio::sync::watch;
use tokio::task::JoinHandle;
use tokio::time::sleep;

use crate::Failure;
use crate::orgs::OrgId;

/// The time between two reads of a server.
pub const EVERY: Duration = Duration::from_mins(1);

/// The settings of the install.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Settings {
    /// The builds that a person starts in one hour: their pushes and retries.
    pub builds_per_person_per_hour: NonZeroU32,
    /// The write tokens of git that the tool `remote` gives in one hour.
    pub git_tokens_per_person_per_hour: NonZeroU32,
    /// The MCP tool calls in one hour.
    pub mcp_tool_calls_per_person_per_hour: NonZeroU32,
    /// The sentences that a person asks of their narration URLs in one hour.
    pub speech_calls_per_person_per_hour: NonZeroU32,
    /// The cost of the speech of the builds and the narration URLs of a person in one hour. It is not 0.
    pub speech_dollars_per_person_per_hour: Dollars,
    /// The same in 24 hours.
    pub speech_dollars_per_person_per_day: Dollars,
    /// The same in 7 days.
    pub speech_dollars_per_person_per_week: Dollars,
    /// The largest file in a push, in 10^6 bytes.
    pub max_file_megabytes: NonZeroU32,
    /// The clips and the pictures of all the videos of a project together, in 10^6 bytes.
    pub max_project_media_megabytes: NonZeroU32,
    /// Whether people can make organizations.
    pub can_create_orgs: bool,
    /// The organization that each person joins when they sign in.
    pub auto_join_org: Option<OrgId>,
    /// The ways to connect an agent that the web app shows, in this order. The first one is open. It has one or more.
    pub agent_setups: Vec<AgentSetup>,
}

impl Settings {
    /// The settings that the database has now.
    ///
    /// # Errors
    ///
    /// The database gives no answer.
    pub async fn read(database: impl PgExecutor<'_>) -> Result<Self, Failure> {
        let row = sqlx::query!(
            r#"SELECT builds_per_person_per_hour, git_tokens_per_person_per_hour, mcp_tool_calls_per_person_per_hour,
                 speech_calls_per_person_per_hour, speech_microdollars_per_person_per_hour,
                 speech_microdollars_per_person_per_day, speech_microdollars_per_person_per_week, max_file_megabytes,
                 max_project_media_megabytes, can_create_orgs, auto_join_org AS "auto_join_org: OrgId", agent_setups
               FROM settings"#
        )
        .fetch_one(database)
        .await?;
        let count = |number: i32| -> Result<NonZeroU32, Failure> {
            Ok(NonZeroU32::try_from(u32::try_from(number)?)?)
        };
        let dollars = |micros: i64| -> Result<Dollars, Failure> {
            Ok(Dollars::of_micros(micros.try_into()?))
        };
        Ok(Self {
            builds_per_person_per_hour: count(row.builds_per_person_per_hour)?,
            git_tokens_per_person_per_hour: count(row.git_tokens_per_person_per_hour)?,
            mcp_tool_calls_per_person_per_hour: count(row.mcp_tool_calls_per_person_per_hour)?,
            speech_calls_per_person_per_hour: count(row.speech_calls_per_person_per_hour)?,
            speech_dollars_per_person_per_hour: dollars(
                row.speech_microdollars_per_person_per_hour,
            )?,
            speech_dollars_per_person_per_day: dollars(row.speech_microdollars_per_person_per_day)?,
            speech_dollars_per_person_per_week: dollars(
                row.speech_microdollars_per_person_per_week,
            )?,
            max_file_megabytes: count(row.max_file_megabytes)?,
            max_project_media_megabytes: count(row.max_project_media_megabytes)?,
            can_create_orgs: row.can_create_orgs,
            auto_join_org: row.auto_join_org,
            agent_setups: serde_json::from_value(row.agent_setups.into())?,
        })
    }

    /// Writes the settings in the transaction `change`.
    ///
    /// # Errors
    ///
    /// The database refuses them, or gives no answer.
    pub async fn write(&self, change: &mut PgConnection) -> Result<(), Failure> {
        let count = |number: NonZeroU32| i32::try_from(number.get());
        let micros = |dollars: Dollars| i64::try_from(dollars.micros());
        let setups: Vec<String> =
            serde_json::from_value(serde_json::to_value(&self.agent_setups)?)?;
        sqlx::query!(
            "UPDATE settings SET builds_per_person_per_hour = $1, git_tokens_per_person_per_hour = $2,
               mcp_tool_calls_per_person_per_hour = $3, speech_calls_per_person_per_hour = $4,
               speech_microdollars_per_person_per_hour = $5, speech_microdollars_per_person_per_day = $6,
               speech_microdollars_per_person_per_week = $7, max_file_megabytes = $8, max_project_media_megabytes = $9,
               can_create_orgs = $10, auto_join_org = $11, agent_setups = $12",
            count(self.builds_per_person_per_hour)?,
            count(self.git_tokens_per_person_per_hour)?,
            count(self.mcp_tool_calls_per_person_per_hour)?,
            count(self.speech_calls_per_person_per_hour)?,
            micros(self.speech_dollars_per_person_per_hour)?,
            micros(self.speech_dollars_per_person_per_day)?,
            micros(self.speech_dollars_per_person_per_week)?,
            count(self.max_file_megabytes)?,
            count(self.max_project_media_megabytes)?,
            self.can_create_orgs,
            self.auto_join_org.as_ref().map(OrgId::key),
            &setups,
        )
        .execute(change)
        .await?;
        Ok(())
    }
}

/// The settings in the memory of a server.
#[derive(Clone)]
pub struct Kept(Arc<RwLock<Arc<Settings>>>);

impl Kept {
    /// The settings that the database has now.
    pub(crate) async fn open(database: &PgPool) -> Result<Self, Failure> {
        Ok(Self(Arc::new(RwLock::new(Arc::new(Settings::read(database).await?)))))
    }

    /// The settings of now. A later change does not change them.
    pub fn now(&self) -> Arc<Settings> {
        self.0.read().unwrap_or_else(PoisonError::into_inner).clone()
    }

    /// The next requests use `settings`.
    pub fn set(&self, settings: Settings) {
        *self.0.write().unwrap_or_else(PoisonError::into_inner) = Arc::new(settings);
    }

    /// Reads the settings from `database` again, with the time `every` between two reads, until the server stops. When the
    /// database gives no answer, the last ones stay.
    pub fn follow(
        &self,
        database: &PgPool,
        every: Duration,
        mut stopping: watch::Receiver<bool>,
    ) -> JoinHandle<()> {
        let (kept, database) = (self.clone(), database.clone());
        tokio::spawn(async move {
            let reads = async {
                loop {
                    sleep(every).await;
                    match Settings::read(&database).await {
                        Ok(settings) => kept.set(settings),
                        Err(failure) => eprintln!(
                            "aula-cloud error: the settings cannot be read again, so the last ones stay: {}",
                            causes(&*failure)
                        ),
                    }
                }
            };
            tokio::select! {
                _ = stopping.wait_for(|stops| *stops) => {}
                () = reads => {}
            }
        })
    }
}
