//! The parameters of the paths of the files.

use serde::{Deserialize, Serialize};

/// The path of a file below a route.
#[derive(Deserialize, Serialize)]
pub struct FilePath {
    pub path: String,
}

/// A path of git: `<address>.git`, and what git asks of the repository.
#[derive(Deserialize, Serialize)]
pub struct GitPath {
    pub space: String,
    pub path: String,
}

/// The path of the page or of a file of a video, for anyone with its link id.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkFilePath {
    pub space: String,
    pub link_id: String,
    /// The hash of the site file.
    pub site: String,
    /// `<video>/<view>` for the page of the video, or the name of a file.
    pub path: String,
}

/// The path of a file of the player of an aula version.
#[derive(Deserialize, Serialize)]
pub struct PlayerPath {
    pub version: String,
    pub path: String,
}

/// The path of the page or of a file of a video.
#[derive(Deserialize, Serialize)]
pub struct SiteFilePath {
    pub space: String,
    pub site: String,
    /// `<video>/<view>` for the page of the video, or `<video>/<name of a file>`.
    pub path: String,
}

/// The path of an MP4 file, for anyone with the link that an agent gave.
#[derive(Deserialize, Serialize)]
pub struct DownloadLinkPath {
    pub space: String,
    pub token: String,
}

/// The path of a file of a video, in the card of a chat.
#[derive(Deserialize, Serialize)]
pub struct CardFilePath {
    pub space: String,
    pub token: String,
    pub site: String,
    /// `<video>/<name of the file>`.
    pub path: String,
}
