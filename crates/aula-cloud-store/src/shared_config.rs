//! The config of `aula-cloud-bff.jsonc` that the git + build server needs too: the row of the table `shared_config`. The
//! frontend server writes it at each start, and the git + build server reads it.

use std::time::Duration;

use aula_site::catalog::NarrationLanguage;
use sqlx::PgPool;
use tokio::time::{Instant, sleep};
use url::Url;

use crate::Failure;
use crate::bucket::Place;
use crate::config::Origin;
use crate::start::{LONGEST, Refused, wait};

/// The config that the two servers use.
#[derive(Clone, PartialEq, Eq)]
pub struct SharedConfig {
    /// The web app, the videos, MCP and git.
    pub app_url: Origin,
    /// The language of the projects that the app builds.
    pub video_language: NarrationLanguage,
    /// The bucket of the files that the viewers load.
    pub s3: Place,
}

impl SharedConfig {
    /// Writes the config, for the git + build server.
    pub async fn write(&self, database: &PgPool) -> sqlx::Result<()> {
        let Self { app_url, video_language, s3 } = self;
        sqlx::query!(
            "INSERT INTO shared_config (app_url, video_language, s3_endpoint_url, s3_region, s3_bucket_name)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (one) DO UPDATE SET app_url = excluded.app_url, video_language = excluded.video_language,
               s3_endpoint_url = excluded.s3_endpoint_url, s3_region = excluded.s3_region,
               s3_bucket_name = excluded.s3_bucket_name",
            app_url.url,
            video_language.tag(),
            s3.endpoint_url.as_str(),
            s3.region,
            s3.bucket_name,
        )
        .execute(database)
        .await?;
        Ok(())
    }

    /// The config, or `None` when no frontend server wrote it.
    async fn read(database: &PgPool) -> Result<Option<Self>, Failure> {
        let row = sqlx::query!(
            "SELECT app_url, video_language, s3_endpoint_url, s3_region, s3_bucket_name FROM shared_config"
        )
        .fetch_optional(database)
        .await?;
        let Some(row) = row else { return Ok(None) };
        Ok(Some(Self {
            app_url: Url::parse(&row.app_url)?.try_into()?,
            video_language: serde_json::from_value(row.video_language.into())?,
            s3: Place {
                endpoint_url: Url::parse(&row.s3_endpoint_url)?,
                region: row.s3_region,
                bucket_name: row.s3_bucket_name,
            },
        }))
    }

    /// Waits for the config, for 5 minutes at most.
    ///
    /// # Errors
    ///
    /// No frontend server wrote it in this time, or the database gives no answer.
    pub async fn wait(database: &PgPool) -> Result<Self, Failure> {
        wait("the frontend server", Instant::now() + LONGEST, async || {
            let read = Self::read(database).await.map_err(Refused::Wrong)?;
            read.ok_or_else(|| {
                let why = "aula-cloud-bff writes appUrl, videoLanguage and s3 to the database when it \
                           starts, and the database does not have it";
                Refused::NotYet(why.to_owned())
            })
        })
        .await
    }

    /// Ends when the database has another config than this one. It reads it with the time `every` between two reads. The task of
    /// `Settings` writes in the log when the database gives no answer.
    pub async fn changed(&self, database: &PgPool, every: Duration) {
        loop {
            sleep(every).await;
            if let Ok(Some(now)) = Self::read(database).await
                && now != *self
            {
                return;
            }
        }
    }
}
