//! The copies of a repository on GitHub and on GitLab: the key of each one, and the push.

use std::fs::{self, File};
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use aula_cloud_rules::CopyHost;
use aula_cloud_rules::git::RepositoryId;
use tempfile::NamedTempFile;

use crate::repositories::Repositories;

const SSH_KEYGEN: &str = "/usr/bin/ssh-keygen";

/// The start of the URL of each repository on each host.
pub struct CopyUrls {
    /// That of GitHub.
    pub github: String,
    /// That of GitLab.
    pub gitlab: String,
}

impl CopyUrls {
    /// github.com and gitlab.com.
    pub fn of_hosts() -> Self {
        let url = |host: CopyHost| host.ssh_url().to_owned();
        Self { github: url(CopyHost::Github), gitlab: url(CopyHost::Gitlab) }
    }

    fn of(&self, host: CopyHost) -> &str {
        match host {
            CopyHost::Github => &self.github,
            CopyHost::Gitlab => &self.gitlab,
        }
    }
}

/// A push of all the refs of a repository to its copy.
pub struct CopyPush {
    /// The git command.
    pub git: Command,
    /// The file with the key of the host: ssh reads it during the push.
    _known_hosts: NamedTempFile,
}

impl Repositories {
    /// Makes the key pair of the copy of `repository` on `host`, in place of the one that is there: the public key, as a host
    /// takes it. The private key is on the disk before this ends. It blocks its thread.
    pub fn make_copy_key(&self, repository: &RepositoryId, host: CopyHost) -> io::Result<String> {
        // A key that is not complete never has the name of a key.
        let folder = tempfile::tempdir_in(self.folder())?;
        let new = folder.path().join("key");
        let made = Command::new(SSH_KEYGEN)
            .env_clear()
            .args(["-q", "-t", "ed25519", "-N", "", "-C", "aula-cloud", "-f"])
            .arg(&new)
            .stdin(Stdio::null())
            .output()?;
        if !made.status.success() {
            let why = String::from_utf8_lossy(&made.stderr);
            return Err(io::Error::other(format!("ssh-keygen: {}: {}", made.status, why.trim())));
        }
        let public = fs::read_to_string(new.with_extension("pub"))?;
        File::open(&new)?.sync_all()?;
        fs::rename(&new, self.copy_key(repository, host))?;
        File::open(self.folder())?.sync_all()?;
        Ok(public.trim().to_owned())
    }

    /// Removes the private key of the copy of `repository` on `host`, when it is there.
    pub fn remove_copy_key(&self, repository: &RepositoryId, host: CopyHost) -> io::Result<()> {
        match fs::remove_file(self.copy_key(repository, host)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }

    /// The push of all the refs of `repository` to the repository `to` of `host`: all of them or none, and never a force push.
    /// `None` when there is no such repository here.
    pub fn copy_push(
        &self,
        repository: &RepositoryId,
        host: CopyHost,
        urls: &CopyUrls,
        to: &str,
    ) -> io::Result<Option<CopyPush>> {
        let Some(mut git) = self.command(repository) else { return Ok(None) };
        let mut known_hosts = NamedTempFile::new()?;
        writeln!(known_hosts, "{}", host.known_host())?;
        git.env("GIT_SSH_COMMAND", ssh(&self.copy_key(repository, host), known_hosts.path()))
            .args(["push", "--atomic", "--porcelain"])
            .arg(format!("{}/{to}.git", urls.of(host)))
            .arg("refs/*:refs/*");
        Ok(Some(CopyPush { git, _known_hosts: known_hosts }))
    }

    /// The file of the private key of a copy, beside the repository.
    fn copy_key(&self, repository: &RepositoryId, host: CopyHost) -> PathBuf {
        self.folder().join(format!("{repository}.{}-key", host.id()))
    }
}

/// The ssh of a push, as git gives it to a shell: only the key `key`, and only the host of the file `known_hosts`.
fn ssh(key: &Path, known_hosts: &Path) -> String {
    format!(
        "/usr/bin/ssh -F /dev/null -i {} -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
         -o UserKnownHostsFile={} -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=20 -o ServerAliveInterval=15",
        quoted(key),
        quoted(known_hosts),
    )
}

/// A path as one word of a shell.
fn quoted(path: &Path) -> String {
    format!("'{}'", path.display().to_string().replace('\'', r"'\''"))
}
