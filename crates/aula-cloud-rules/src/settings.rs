//! The names of the settings of the install, and the values of the one that is a list.

use std::fmt::{self, Display, Formatter};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A way to connect an agent to the app. The settings of the install say which ones the web app shows.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum AgentSetup {
    /// Each person adds the connector to their Claude.
    Claude,
    /// The owner of a team of Claude added the connector, and each member signs in.
    ClaudeTeam,
}

/// Makes the enum of the settings and the list of all of them, so the list cannot miss one.
macro_rules! install_settings {
    ($($name:ident),+ $(,)?) => {
        /// The name of a setting of the install.
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
        #[serde(rename_all = "camelCase")]
        pub enum InstallSetting {
            $($name),+
        }

        impl InstallSetting {
            /// Each setting, in the order of the page.
            pub const ALL: &[Self] = &[$(Self::$name),+];
        }
    };
}

install_settings! {
    SpeechDollarsPerPersonPerHour,
    SpeechDollarsPerPersonPerDay,
    SpeechDollarsPerPersonPerWeek,
    SpeechCallsPerPersonPerHour,
    BuildsPerPersonPerHour,
    GitTokensPerPersonPerHour,
    McpToolCallsPerPersonPerHour,
    MaxFileMegabytes,
    MaxProjectMediaMegabytes,
    CanCreateOrgs,
    CanAutoJoin,
    AgentSetups,
}

/// Its name in JSON, for example `canCreateOrgs`.
impl Display for InstallSetting {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        self.serialize(f)
    }
}

impl InstallSetting {
    /// Where a person writes it in a config file by mistake, for example `limits.maxFileMegabytes`. The config files have
    /// their own limits in `limits`.
    #[must_use]
    pub fn in_config_file(self) -> String {
        match self {
            Self::CanCreateOrgs | Self::CanAutoJoin | Self::AgentSetups => self.to_string(),
            Self::SpeechDollarsPerPersonPerHour
            | Self::SpeechDollarsPerPersonPerDay
            | Self::SpeechDollarsPerPersonPerWeek
            | Self::SpeechCallsPerPersonPerHour
            | Self::BuildsPerPersonPerHour
            | Self::GitTokensPerPersonPerHour
            | Self::McpToolCallsPerPersonPerHour
            | Self::MaxFileMegabytes
            | Self::MaxProjectMediaMegabytes => format!("limits.{self}"),
        }
    }

    /// The name that an agent reads, in the error of a limit. The web app has the name in the language of the person.
    #[must_use]
    const fn label(self) -> &'static str {
        match self {
            Self::SpeechDollarsPerPersonPerHour => "Speech per hour",
            Self::SpeechDollarsPerPersonPerDay => "Speech per day",
            Self::SpeechDollarsPerPersonPerWeek => "Speech per week",
            Self::SpeechCallsPerPersonPerHour => "Sentences per hour",
            Self::BuildsPerPersonPerHour => "Builds per hour",
            Self::GitTokensPerPersonPerHour => "Git tokens per hour",
            Self::McpToolCallsPerPersonPerHour => "Tool calls per hour",
            Self::MaxFileMegabytes => "Largest file in a push",
            Self::MaxProjectMediaMegabytes => "Media of a project",
            Self::CanCreateOrgs => "People can make organizations",
            Self::CanAutoJoin => "Organizations can add everyone who signs in",
            Self::AgentSetups => "Ways to connect",
        }
    }

    /// The end of the error of a limit: where an install admin changes it.
    #[must_use]
    pub fn place(self) -> String {
        format!("The page Settings of the Install Admin Panel has this limit: {}.", self.label())
    }
}
