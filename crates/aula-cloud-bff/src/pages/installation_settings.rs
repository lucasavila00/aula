//! The tab Settings of the installation: what an admin changes with no restart. `aula_cloud_store::settings` has the row.

use std::collections::BTreeMap;
use std::num::NonZeroU32;

use aula_cloud_contract::{
    AgentSetup, INSTALLATION_SETTINGS, InstallationSetting, InstallationSettingsErrors,
    InstallationSettingsForm, InstallationSettingsProps, OrgChoice,
};
use aula_cloud_store::installation_activity::{InstallationAction, record};
use aula_cloud_store::orgs::{Org, OrgId};
use aula_cloud_store::settings::Settings;
use aula_contract::Dollars;
use aula_inertia::{Reply, Request, page_again, redirect};

use super::WebApp;
use super::installation::bar_of_installation;
use super::view::page_head;
use crate::answer::Failure;
use crate::levels::InstallationAdmin;
use crate::server::Server;

/// The largest number of a field.
const MOST: u32 = 1_000_000;
/// The least money of a field.
const CENT: Dollars = Dollars::of_micros(10_000);

/// The page reads the database, not the memory of the server: another frontend server can have a newer change.
pub async fn page(
    app: WebApp,
    admin: InstallationAdmin,
    _: Request,
    (): (),
    (): (),
) -> Result<InstallationSettingsProps, Reply> {
    let server = &app.server;
    let settings = Settings::read(&server.store.database).await.map_err(Failure::from)?;
    let choice = |Org { id, name, address }: Org| OrgChoice {
        id: id.key().to_owned(),
        name,
        address: address.to_string(),
    };
    Ok(InstallationSettingsProps {
        bar: bar_of_installation(server, &admin),
        head: page_head(&["Installation settings"]),
        settings: form_of(settings),
        orgs: server.all_orgs().await?.into_iter().map(choice).collect(),
    })
}

/// Saves the settings. The page shows each field that is wrong, and then no setting changes.
pub async fn save(
    app: WebApp,
    admin: InstallationAdmin,
    _: Request,
    form: InstallationSettingsForm,
) -> Result<Reply, Reply> {
    let back = INSTALLATION_SETTINGS.href(&(), &());
    let orgs = app.server.all_orgs().await?;
    match settings_of(form, &orgs) {
        Ok(settings) => {
            app.server.save_settings(&admin, settings, &orgs).await?;
            Ok(redirect(back))
        }
        Err(errors) => Ok(page_again(back, &errors)),
    }
}

/// The form with the values of `settings`.
fn form_of(settings: Settings) -> InstallationSettingsForm {
    InstallationSettingsForm {
        builds_per_person_per_hour: settings.builds_per_person_per_hour.to_string(),
        git_tokens_per_person_per_hour: settings.git_tokens_per_person_per_hour.to_string(),
        mcp_tool_calls_per_person_per_hour: settings.mcp_tool_calls_per_person_per_hour.to_string(),
        speech_calls_per_person_per_hour: settings.speech_calls_per_person_per_hour.to_string(),
        speech_dollars_per_person_per_hour: settings.speech_dollars_per_person_per_hour.to_string(),
        speech_dollars_per_person_per_day: settings.speech_dollars_per_person_per_day.to_string(),
        speech_dollars_per_person_per_week: settings.speech_dollars_per_person_per_week.to_string(),
        max_file_megabytes: settings.max_file_megabytes.to_string(),
        max_project_media_megabytes: settings.max_project_media_megabytes.to_string(),
        can_create_orgs: settings.can_create_orgs,
        auto_join_org: settings.auto_join_org.map(|org| org.key().to_owned()),
        agent_setups: settings.agent_setups,
    }
}

/// The errors of a form, while it is read.
#[derive(Default)]
struct Errors(BTreeMap<InstallationSetting, String>);

impl Errors {
    /// The whole number of a field. A wrong one gives an error, and then the settings are not used.
    fn count(&mut self, setting: InstallationSetting, text: &str) -> NonZeroU32 {
        let number = text.trim().parse::<NonZeroU32>().ok().filter(|number| number.get() <= MOST);
        number.unwrap_or_else(|| {
            self.0.insert(setting, "Type a whole number from 1 to 1,000,000.".to_owned());
            NonZeroU32::MIN
        })
    }

    /// The dollars of a field, as [`Errors::count`].
    fn dollars(&mut self, setting: InstallationSetting, text: &str) -> Dollars {
        let amount = Dollars::of_text(text.trim()).filter(|amount| *amount >= CENT);
        amount.unwrap_or_else(|| {
            self.0.insert(setting, "Type an amount from 0.01 to 1,000,000.".to_owned());
            Dollars::ZERO
        })
    }
}

/// The settings of a form, or the error of each wrong field.
fn settings_of(
    form: InstallationSettingsForm,
    orgs: &[Org],
) -> Result<Settings, InstallationSettingsErrors> {
    use InstallationSetting as Of;
    let mut errors = Errors::default();
    let auto_join_org = form.auto_join_org.and_then(|id| {
        let org = orgs.iter().find(|org| org.id.key() == id);
        if org.is_none() {
            errors.0.insert(Of::AutoJoinOrg, "There is no such organization.".to_owned());
        }
        org.map(|org| org.id.clone())
    });
    let setups = &form.agent_setups;
    let is_twice = |setup| setups.iter().filter(|one| *one == setup).count() > 1;
    if setups.is_empty() || setups.iter().any(is_twice) {
        errors.0.insert(Of::AgentSetups, "Choose each way one time, and one or more.".to_owned());
    }
    let settings = Settings {
        builds_per_person_per_hour: errors
            .count(Of::BuildsPerPersonPerHour, &form.builds_per_person_per_hour),
        git_tokens_per_person_per_hour: errors
            .count(Of::GitTokensPerPersonPerHour, &form.git_tokens_per_person_per_hour),
        mcp_tool_calls_per_person_per_hour: errors
            .count(Of::McpToolCallsPerPersonPerHour, &form.mcp_tool_calls_per_person_per_hour),
        speech_calls_per_person_per_hour: errors
            .count(Of::SpeechCallsPerPersonPerHour, &form.speech_calls_per_person_per_hour),
        speech_dollars_per_person_per_hour: errors
            .dollars(Of::SpeechDollarsPerPersonPerHour, &form.speech_dollars_per_person_per_hour),
        speech_dollars_per_person_per_day: errors
            .dollars(Of::SpeechDollarsPerPersonPerDay, &form.speech_dollars_per_person_per_day),
        speech_dollars_per_person_per_week: errors
            .dollars(Of::SpeechDollarsPerPersonPerWeek, &form.speech_dollars_per_person_per_week),
        max_file_megabytes: errors.count(Of::MaxFileMegabytes, &form.max_file_megabytes),
        max_project_media_megabytes: errors
            .count(Of::MaxProjectMediaMegabytes, &form.max_project_media_megabytes),
        can_create_orgs: form.can_create_orgs,
        auto_join_org,
        agent_setups: form.agent_setups,
    };
    if errors.0.is_empty() { Ok(settings) } else { Err(InstallationSettingsErrors(errors.0)) }
}

/// The value of a setting.
#[derive(PartialEq)]
enum Value {
    Count(NonZeroU32),
    Megabytes(NonZeroU32),
    Dollars(Dollars),
    Switch(bool),
    Org(Option<OrgId>),
    Setups(Vec<AgentSetup>),
}

impl Value {
    fn of(settings: &Settings, setting: InstallationSetting) -> Self {
        use InstallationSetting as Of;
        match setting {
            Of::BuildsPerPersonPerHour => Self::Count(settings.builds_per_person_per_hour),
            Of::GitTokensPerPersonPerHour => Self::Count(settings.git_tokens_per_person_per_hour),
            Of::McpToolCallsPerPersonPerHour => {
                Self::Count(settings.mcp_tool_calls_per_person_per_hour)
            }
            Of::SpeechCallsPerPersonPerHour => {
                Self::Count(settings.speech_calls_per_person_per_hour)
            }
            Of::SpeechDollarsPerPersonPerHour => {
                Self::Dollars(settings.speech_dollars_per_person_per_hour)
            }
            Of::SpeechDollarsPerPersonPerDay => {
                Self::Dollars(settings.speech_dollars_per_person_per_day)
            }
            Of::SpeechDollarsPerPersonPerWeek => {
                Self::Dollars(settings.speech_dollars_per_person_per_week)
            }
            Of::MaxFileMegabytes => Self::Megabytes(settings.max_file_megabytes),
            Of::MaxProjectMediaMegabytes => Self::Megabytes(settings.max_project_media_megabytes),
            Of::CanCreateOrgs => Self::Switch(settings.can_create_orgs),
            Of::AutoJoinOrg => Self::Org(settings.auto_join_org.clone()),
            Of::AgentSetups => Self::Setups(settings.agent_setups.clone()),
        }
    }

    /// The text of the activity.
    fn text(&self, orgs: &[Org]) -> String {
        match self {
            Self::Count(number) => number.to_string(),
            Self::Megabytes(number) => format!("{number} MB"),
            // Not rounded to cents: each change shows.
            Self::Dollars(amount) => format!("${amount}"),
            Self::Switch(is_on) => if *is_on { "on" } else { "off" }.to_owned(),
            Self::Org(None) => "No organization".to_owned(),
            Self::Org(Some(id)) => orgs.iter().find(|org| org.id == *id).map_or_else(
                || id.key().to_owned(),
                |org| format!("{} ({})", org.name, org.address),
            ),
            Self::Setups(setups) => {
                let name = |setup: &AgentSetup| match setup {
                    AgentSetup::Claude => "Claude",
                    AgentSetup::ClaudeTeam => "Claude Team",
                };
                setups.iter().map(name).collect::<Vec<_>>().join(", then ")
            }
        }
    }
}

impl Server {
    /// Saves the settings, with an action for each one that changes. This server uses them at once, and each
    /// other one in one minute.
    async fn save_settings(
        &self,
        by: &InstallationAdmin,
        settings: Settings,
        orgs: &[Org],
    ) -> Result<(), Failure> {
        let mut change = self.store.database.begin().await?;
        let was = Settings::read(&mut *change).await?;
        settings.write(&mut change).await?;
        for setting in InstallationSetting::ALL {
            let [was, became] = [&was, &settings].map(|of| Value::of(of, setting));
            if was != became {
                let action = InstallationAction::SettingChanged {
                    setting: setting.label().to_owned(),
                    was: was.text(orgs),
                    became: became.text(orgs),
                };
                record(&mut change, &by.person.id, &action).await?;
            }
        }
        change.commit().await?;
        self.store.settings.set(settings);
        Ok(())
    }
}
