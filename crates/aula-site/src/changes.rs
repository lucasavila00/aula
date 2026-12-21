//! The lines that `aula dev` prints after a change of the watched files (#1230): which videos
//! were added, removed or changed their order or titles, the changed files of each video, and
//! the changed files of no video folder. TypeScript keeps only the watcher and the log.

/// A video in the list of the page of `aula dev`, as it compares it from one change to the next.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChangeVideo {
    /// The id of the video.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The folder of the file of its `AulaVideo` call, on disk.
    pub folder: String,
}

/// What `aula dev` saw in one change, one line for each fact: the list of videos `before` and
/// `after` it, and the `paths` that changed. A path belongs to the video with the deepest folder
/// that holds it; a video that was added or removed has no line for its files.
pub fn change_lines(
    repository: &str,
    before: &[ChangeVideo],
    after: &[ChangeVideo],
    paths: &[String],
) -> Vec<String> {
    let mut lines = Vec::new();
    let added: Vec<&ChangeVideo> =
        after.iter().filter(|video| !before.iter().any(|old| old.id == video.id)).collect();
    let removed: Vec<&ChangeVideo> =
        before.iter().filter(|old| !after.iter().any(|video| video.id == old.id)).collect();
    for video in &added {
        lines.push(format!("video added: {}", video.id));
    }
    for video in &removed {
        lines.push(format!("video removed: {}", video.id));
    }
    let kept: Vec<&ChangeVideo> =
        after.iter().filter(|video| !added.iter().any(|one| one.id == video.id)).collect();
    let kept_before: Vec<&ChangeVideo> =
        before.iter().filter(|old| !removed.iter().any(|one| one.id == old.id)).collect();
    if kept
        .iter()
        .enumerate()
        .any(|(at, video)| kept_before.get(at).map(|old| &old.id) != Some(&video.id))
    {
        lines.push("the list of videos changed: order".to_owned());
    }
    if kept.iter().any(|video| {
        kept_before.iter().find(|old| old.id == video.id).map(|old| &old.title)
            != Some(&video.title)
    }) {
        lines.push("the list of videos changed: titles".to_owned());
    }
    let mut files: Vec<(String, Vec<String>)> = Vec::new();
    let mut unused: Vec<String> = Vec::new();
    for path in paths {
        let mut owner: Option<(&ChangeVideo, String)> = None;
        for video in after.iter().chain(removed.iter().copied()) {
            if let Some(file) = crate::out::within(&video.folder, path)
                && owner.as_ref().is_none_or(|(old, _)| video.folder.len() > old.folder.len())
            {
                owner = Some((video, file));
            }
        }
        match owner {
            None => {
                unused.push(crate::out::within(repository, path).unwrap_or_else(|| path.clone()))
            }
            Some((video, file)) => {
                if !added.iter().any(|one| one.id == video.id)
                    && !removed.iter().any(|one| one.id == video.id)
                {
                    match files.iter_mut().find(|(id, _)| *id == video.id) {
                        Some((_, changed)) => changed.push(file),
                        None => files.push((video.id.clone(), vec![file])),
                    }
                }
            }
        }
    }
    for video in after {
        if let Some((_, changed)) = files.iter().find(|(id, _)| *id == video.id) {
            lines.push(format!("{} changed: {}", video.id, changed.join(", ")));
        }
    }
    for file in unused {
        lines.push(format!("changed, no video uses it: {file}"));
    }
    lines
}
