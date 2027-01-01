//! The copies of the repository of a project on GitHub and on GitLab.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A git host that can have a copy of the repository of a project.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum CopyHost {
    Github,
    Gitlab,
}

impl CopyHost {
    pub const ALL: [Self; 2] = [Self::Github, Self::Gitlab];

    /// The text of the column `host` of `copies`, and the start of the name of the file of its key.
    #[must_use]
    pub const fn id(self) -> &'static str {
        match self {
            Self::Github => "github",
            Self::Gitlab => "gitlab",
        }
    }

    /// The start of the URL of each repository, for git over SSH. The port 443 is open where the port 22 is not.
    #[must_use]
    pub const fn ssh_url(self) -> &'static str {
        match self {
            Self::Github => "ssh://git@ssh.github.com:443",
            Self::Gitlab => "ssh://git@altssh.gitlab.com:443",
        }
    }

    /// The line of a `known_hosts` file with the key of the host. Its fingerprint is the one that the host publishes:
    /// <https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints> and
    /// <https://docs.gitlab.com/user/gitlab_com/#ssh-host-keys-fingerprints>.
    #[must_use]
    pub const fn known_host(self) -> &'static str {
        match self {
            Self::Github => {
                "[ssh.github.com]:443 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl"
            }
            Self::Gitlab => {
                "[altssh.gitlab.com]:443 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAfuCHKVTjquxvt6CM6tdG4SLp1Btn/nOeHHE5UOzRdf"
            }
        }
    }

    /// Whether `text` can be the name of a repository of the host: `acme/finance` on GitHub, and also `acme/videos/finance` on
    /// GitLab. It goes in a URL on a command line, so it has only some characters, and no part starts with `-` or `.`.
    #[must_use]
    pub fn is_repository(self, text: &str) -> bool {
        let is_part = |part: &str| {
            part.len() <= 255
                && part.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_')
                && part.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
                // The URL adds it.
                && !part.ends_with(".git")
        };
        let parts = text.split('/').count();
        // GitLab has 20 levels of groups.
        let has_parts = match self {
            Self::Github => parts == 2,
            Self::Gitlab => (2..=21).contains(&parts),
        };
        has_parts && text.split('/').all(is_part)
    }

    /// The page of the repository `repository` on the host.
    #[must_use]
    pub fn page(self, repository: &str) -> String {
        match self {
            Self::Github => format!("https://github.com/{repository}"),
            Self::Gitlab => format!("https://gitlab.com/{repository}"),
        }
    }

    /// The page where a person adds the key of the copy to the repository `repository`.
    #[must_use]
    pub fn key_page(self, repository: &str) -> String {
        let page = self.page(repository);
        match self {
            Self::Github => format!("{page}/settings/keys"),
            Self::Gitlab => format!("{page}/-/settings/repository"),
        }
    }
}

/// Why the git + build server makes no copy.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum CopyRefusal {
    /// The project has no version. The host could then make a draft the default branch.
    NoVersion,
    /// The name does not have the form of the host.
    WrongRepository,
    /// Another project copies to this repository.
    Taken,
    /// The project has a copy on the host already: another person made it at the same time.
    Overtaken,
}

#[cfg(test)]
mod tests {
    use super::CopyHost::{Github, Gitlab};

    #[test]
    fn a_repository_has_the_form_of_its_host() {
        for text in ["acme/finance", "Acme-1/finance.videos_2", "_acme/finance"] {
            assert!(Github.is_repository(text) && Gitlab.is_repository(text), "{text}");
        }
        assert!(
            Gitlab.is_repository("acme/videos/finance")
                && !Github.is_repository("acme/videos/finance")
        );
        for text in [
            "",
            "finance",
            "acme/",
            "/finance",
            "acme//finance",
            "-acme/finance",
            "acme/-finance",
            "acme/.finance",
            "acme/..",
            "acme/finance.git",
            "acme/fin ance",
            "acme/finance?a",
            "acme/fin'ance",
            "acme/finance\n",
            "https://github.com/acme/finance",
            "git@github.com:acme/finance",
            "acme/é",
        ] {
            assert!(!Github.is_repository(text) && !Gitlab.is_repository(text), "{text}");
        }
    }
}
