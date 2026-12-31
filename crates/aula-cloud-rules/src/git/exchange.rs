//! The requests of git: a clone, a fetch and a push over HTTP.

/// What a git client asks for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Service {
    /// A clone or a fetch.
    UploadPack,
    /// A push.
    ReceivePack,
}

impl Service {
    /// The name, as git writes it.
    pub fn name(self) -> &'static str {
        match self {
            Self::UploadPack => "upload-pack",
            Self::ReceivePack => "receive-pack",
        }
    }
}

/// The two requests of a service.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// `info/refs`: the refs of the repository.
    Advertisement,
    /// The exchange of the objects.
    Result,
}

/// A request of a git client.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Exchange {
    /// What the client asks for.
    pub service: Service,
    /// Which of its two requests.
    pub step: Step,
}

impl Exchange {
    /// The name and the exchange of a request to `/git/<name>.git/…`. `None`: it is no request of git.
    pub fn of<'a>(method: &str, path: &'a str, query: &str) -> Option<(&'a str, Self)> {
        let (name, path) = path.strip_prefix("/git/")?.split_once(".git/")?;
        let asks = |service: &str| query.split('&').any(|part| part == service);
        let (service, step) = match (method, path) {
            ("GET", "info/refs") if asks("service=git-upload-pack") => {
                (Service::UploadPack, Step::Advertisement)
            }
            ("GET", "info/refs") if asks("service=git-receive-pack") => {
                (Service::ReceivePack, Step::Advertisement)
            }
            ("POST", "git-upload-pack") => (Service::UploadPack, Step::Result),
            ("POST", "git-receive-pack") => (Service::ReceivePack, Step::Result),
            _ => return None,
        };
        Some((name, Self { service, step }))
    }

    /// The `Content-Type` of its answer.
    pub fn content_type(self) -> String {
        let step = match self.step {
            Step::Advertisement => "advertisement",
            Step::Result => "result",
        };
        format!("application/x-git-{}-{step}", self.service.name())
    }
}
