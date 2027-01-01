//! The playlist of a video, and what comes after the video: the one rule of a site and of a host.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// What the player shows at the end of a video. `V` is a video.
///
/// The order is that of the playlists of the project, and of the videos in each one. After the last playlist comes the
/// first one. A playlist with no video does not count.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum AfterVideo<V> {
    /// The next video of the same playlist.
    Video {
        /// Its number in the playlist. The first is 1.
        number: u32,
        /// The video.
        next: V,
    },
    /// The video was the last one of its playlist: the first video of the next playlist.
    Playlist {
        /// The title of that playlist.
        playlist: String,
        /// The video.
        next: V,
    },
    /// The video was the last one of the only playlist.
    End {
        /// The title of the playlist.
        playlist: String,
    },
}

impl<V> AfterVideo<V> {
    /// What comes after the video that `is` finds, in the first playlist that has it. `playlists` has the title and the
    /// videos of each playlist, in order. `None`: no playlist has the video.
    pub fn of<'a>(
        playlists: impl IntoIterator<Item = (&'a str, Vec<V>)>,
        is: impl Fn(&V) -> bool,
    ) -> Option<Self> {
        let mut playlists: Vec<_> =
            playlists.into_iter().filter(|(_, videos)| !videos.is_empty()).collect();
        let (list, at) = playlists
            .iter()
            .enumerate()
            .find_map(|(list, (_, videos))| Some((list, videos.iter().position(&is)?)))?;
        // The playlist of the video is the first one now, and the next one is after it.
        playlists.rotate_left(list);
        let mut playlists = playlists.into_iter();
        let (title, mut videos) = playlists.next()?;
        if at + 1 < videos.len() {
            let number = u32::try_from(at + 2).ok()?;
            return Some(Self::Video { number, next: videos.swap_remove(at + 1) });
        }
        Some(match playlists.next() {
            Some((playlist, mut videos)) => {
                Self::Playlist { playlist: playlist.to_owned(), next: videos.swap_remove(0) }
            }
            None => Self::End { playlist: title.to_owned() },
        })
    }
}

/// The playlist of a video: the player shows it, and opens each video of it in the place of its own one. `V` is a video.
///
/// All the videos are of the same build.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct VideoPlaylist<V> {
    /// Its title.
    pub(crate) title: String,
    /// Its videos, in order. The video of the player is one of them.
    pub(crate) videos: Vec<V>,
    /// What comes after the video of the player.
    pub(crate) after: AfterVideo<V>,
}

impl<V: Clone> VideoPlaylist<V> {
    /// The playlist of the video that `is` finds: the first one that has it. `playlists` has the title and the videos of
    /// each playlist, in order. `None`: no playlist has the video.
    pub fn of(playlists: &[(&str, Vec<V>)], is: impl Fn(&V) -> bool) -> Option<Self> {
        let (title, videos) = playlists.iter().find(|(_, videos)| videos.iter().any(&is))?;
        let after = AfterVideo::of(playlists.iter().cloned(), is)?;
        Some(Self { title: (*title).to_owned(), videos: videos.clone(), after })
    }
}

/// A video that a player can open in the place of its own one. It is small: the player gets the [`Start`](crate::Start) of
/// the video when it needs it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ListedVideo {
    /// Its `localId`.
    pub local_id: String,
    /// Its title.
    pub title: String,
    /// The URL of its page, or its path at the origin of the host.
    pub link: String,
    /// The URL of the page of the full player with it. It ends with `/`, and [`START_FILE`](crate::START_FILE) is in it.
    pub frame: String,
    /// The URL of its picture.
    pub still: String,
}
