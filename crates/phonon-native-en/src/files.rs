//! The files of the voices: a folder with the files of aula's host.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use std::{fs, io};

use aula_site::{HostedFile, PinnedFile, hosted_file};
use reqwest::Client;
use rustls::crypto::aws_lc_rs;
use rustls::{ClientConfig, RootCertStore};
use sha2::{Digest, Sha256};

use crate::Failure;

/// The folder of the files: a file is at `<sha256>/<name>`, as in the asset cache of the aula program.
pub struct Folder {
    path: PathBuf,
    http: Client,
}

impl Folder {
    pub fn new(path: PathBuf) -> Result<Self, Failure> {
        let roots = RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
        let tls = ClientConfig::builder_with_provider(Arc::new(aws_lc_rs::default_provider()))
            .with_safe_default_protocol_versions()?
            .with_root_certificates(roots)
            .with_no_client_auth();
        let http = Client::builder()
            .tls_backend_preconfigured(tls)
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(60))
            .build()?;
        Ok(Self { path, http })
    }

    /// The path of `file`. Downloads the file when the folder does not have it.
    pub async fn file(&self, file: &PinnedFile) -> Result<PathBuf, Failure> {
        let hosted = hosted_file(file, None);
        let path = self.path.join(&hosted.path);
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                self.download(&hosted, &path).await?;
                return Ok(path);
            }
            Err(error) => return Err(format!("{}: {error}", path.display()).into()),
        };
        if !is(&bytes, &hosted) {
            let path = path.display();
            return Err(format!("{path} does not have its SHA-256: delete the file").into());
        }
        Ok(path)
    }

    async fn download(&self, file: &HostedFile, path: &Path) -> Result<(), Failure> {
        println!("download {}", file.url);
        let answer = self.http.get(&file.url).send().await?.error_for_status()?;
        let bytes = answer.bytes().await?;
        if !is(&bytes, file) {
            return Err(format!("{} does not have its SHA-256", file.url).into());
        }
        // The file gets its name when it is complete.
        let part = path.with_extension(format!("{}.part", std::process::id()));
        fs::create_dir_all(path.parent().unwrap_or(&self.path))?;
        fs::write(&part, bytes)?;
        fs::rename(&part, path)?;
        Ok(())
    }
}

/// True when `bytes` are the content of `file`.
fn is(bytes: &[u8], file: &HostedFile) -> bool {
    format!("{:x}", Sha256::digest(bytes)) == file.sha256
}
