//! The parameters of the paths of the files.

use serde::{Deserialize, Serialize};

/// The path of a file below a route.
#[derive(Deserialize, Serialize)]
pub struct FilePath {
    pub path: String,
}

/// The path of the picture of a video.
#[derive(Deserialize, Serialize)]
pub struct StillPath {
    pub address: String,
    /// The name of the picture in the bucket.
    pub name: String,
}

/// The path of the page or of a file of a video, for anyone with its link id.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkFilePath {
    pub link_id: String,
    /// The id of the site.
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
    pub site: String,
    /// `<video>/<view>` for the page of the video, or `<video>/<name of a file>`.
    pub path: String,
}

/// The path of a file of a video, in the card of a chat.
#[derive(Deserialize, Serialize)]
pub struct CardFilePath {
    pub token: String,
    pub site: String,
    /// `<video>/<name of the file>`.
    pub path: String,
}
