//! What a commit changes: the diff of the snapshots of two builds, with the titles, the headings and
//! the links.

use aula_cloud_contract::{
    Base, BeforeAfter, ChangeSpan, ChangeState, Changes, ChapterChange, HeadChange,
    ParagraphChange, VideoChange,
};
use aula_contract::SnapshotChapter;
use aula_git_server::{CommitId, Version};
use serde::Deserialize;
use serde::de::IgnoredAny;

use super::view::{Project, reading, video_at};
use crate::answer::Failure;
use crate::projects::ProjectId;
use crate::records::current;
use crate::server::Server;
use crate::stored::{End, Said};

/// The output of `aula diff`.
#[derive(Deserialize)]
struct Diff {
    /// The versions of aula, when they differ.
    aula: Option<IgnoredAny>,
    videos: Vec<DiffVideo>,
}

#[derive(Deserialize)]
struct DiffVideo {
    id: String,
    state: ChangeState,
    #[serde(default)]
    whole: bool,
    head: Option<ChangeState>,
    #[serde(default)]
    chapters: Vec<DiffChapter>,
}

#[derive(Deserialize)]
struct DiffChapter {
    id: String,
    state: ChangeState,
    #[serde(default)]
    narration: bool,
    #[serde(default)]
    picture: bool,
    #[serde(default)]
    paragraphs: Vec<DiffParagraph>,
}

#[derive(Deserialize)]
struct DiffParagraph {
    state: ChangeState,
    text: Vec<ChangeSpan>,
}

impl Server {
    /// What the build of `commit` changes from `base`. `None` when the build of one of the two did
    /// not pass. `version` is the version that `commit` is, on a page of a version: its changes are
    /// those of the commit of the draft that it published. `href` gives the page of the diff of a video.
    pub async fn changes(
        &self,
        project: &Project,
        base: &Base,
        commit: &str,
        version: Option<&Version>,
        href: impl Fn(&str) -> Option<String>,
    ) -> Result<Option<Changes>, Failure> {
        let shown = version.map_or(commit, |version| version.source.as_str());
        let Some(head) = self.said(&project.id, shown).await? else { return Ok(None) };
        let base = commit_of(base);
        let before = match base {
            None => None,
            Some(base) => match self.said(&project.id, base).await? {
                None => return Ok(None),
                before => before,
            },
        };
        let base_text =
            before.as_ref().map(|before| serde_json::to_string(&before.snapshot)).transpose()?;
        let diff = aula_site::snapshot::diff_snapshots(
            base_text.as_deref(),
            &serde_json::to_string(&head.snapshot)?,
        )
        .map_err(|error| std::io::Error::other(error.to_string()))?;
        let Diff { aula, videos } = serde_json::from_str(&diff)?;
        let videos = videos.into_iter().map(|video| {
            let commit = if video.state == ChangeState::Removed { base } else { Some(commit) };
            let link = self.video_link(&project.address, commit, &video.id);
            let href = href(&video.id);
            video_change(video, before.as_ref(), &head, link, href)
        });
        let videos: Vec<_> = videos.collect();
        let changed = videos.iter().flat_map(|video| &video.chapters);
        let changed = changed.filter(|chapter| chapter.state != ChangeState::Same).count();
        let many = aula.is_some() || changed > 10;
        Ok(Some(Changes { many, line: changes_line(many, &videos), videos }))
    }

    /// What the videos of the current build of a commit say.
    pub async fn said(&self, project: &ProjectId, commit: &str) -> Result<Option<Said>, Failure> {
        let builds = self.builds_of(project, commit).await?;
        let Some(build) = current(&builds) else { return Ok(None) };
        Ok(match self.result(build)?.map(|result| result.end) {
            Some(End::Passed { said, .. }) => Some(said),
            _ => None,
        })
    }
}

/// What the changes of `commit` are from: the base of its version, or the newest version in the history
/// of a draft.
pub fn base_of(
    project: &Project,
    versions: &[Version],
    commit: &CommitId,
) -> std::io::Result<Base> {
    let version = version_at(versions, commit);
    let base = match version {
        Some(version) => versions.iter().find(|one| Some(&one.commit) == version.base.as_ref()),
        None => reading(|| project.base(commit, versions))?,
    };
    Ok(match base {
        Some(base) => Base::Version { number: base.number, commit: base.commit.to_string() },
        None if version.is_some() || versions.is_empty() => Base::First,
        None => Base::None,
    })
}

/// The version that `commit` is: its commit of `main`, or the commit of the draft that it published.
pub fn version_at<'a>(versions: &'a [Version], commit: &CommitId) -> Option<&'a Version> {
    versions.iter().find(|version| version.commit == *commit || version.source == *commit)
}

/// The commit of a base.
pub fn commit_of(base: &Base) -> Option<&str> {
    match base {
        Base::Version { commit, .. } => Some(commit),
        Base::First | Base::None => None,
    }
}

fn video_change(
    video: DiffVideo,
    base: Option<&Said>,
    head: &Said,
    link: String,
    href: Option<String>,
) -> VideoChange {
    let before = base.and_then(|base| base.video(&video.id));
    let after = head.video(&video.id);
    let chapters = video.chapters.into_iter().map(|chapter| {
        let find =
            |chapters: &[SnapshotChapter]| chapters.iter().position(|one| one.id == chapter.id);
        let old_at = before.and_then(|of| Some((of, find(&of.video.chapters)?)));
        let new_at = after.and_then(|of| Some((of, find(&of.video.chapters)?)));
        let old = old_at.map(|(of, at)| &of.video.chapters[at]);
        let new = new_at.map(|(of, at)| &of.video.chapters[at]);
        // The times of the paragraphs that come next in the base and in the new video.
        let mut in_old = old_at.into_iter().flat_map(|(of, at)| &of.starts().sentences[at]);
        let mut in_new = new_at.into_iter().flat_map(|(of, at)| &of.starts().sentences[at]);
        let mut number = 0;
        let paragraphs = chapter.paragraphs.into_iter().map(|paragraph| {
            let was = (paragraph.state != ChangeState::New).then(|| in_old.next()).flatten();
            // The video of the link does not have a removed paragraph: its time is of the base.
            let removed = paragraph.state == ChangeState::Removed;
            ParagraphChange {
                state: paragraph.state,
                seconds: if removed { was } else { in_new.next() }.copied(),
                text: paragraph.text,
                link: (!removed).then(|| {
                    number += 1;
                    video_at(&link, &chapter.id, Some(number))
                }),
            }
        });
        ChapterChange {
            heading: new.or(old).map_or(&chapter.id, |chapter| &chapter.heading).clone(),
            state: chapter.state,
            narration: chapter.narration,
            picture: chapter.picture,
            paragraphs: paragraphs.collect(),
            fingerprint: BeforeAfter {
                before: old.map(|chapter| chapter.fingerprint.clone()),
                after: new.map(|chapter| chapter.fingerprint.clone()),
            },
            link: matches!(chapter.state, ChangeState::New | ChangeState::Changed)
                .then(|| video_at(&link, &chapter.id, None)),
            id: chapter.id,
        }
    });
    let shown = after.or(before);
    let title = shown.map(|shown| &shown.video.title);
    VideoChange {
        chapters: chapters.collect(),
        title: title.unwrap_or(&video.id).clone(),
        state: video.state,
        whole: video.whole,
        seconds: shown.map(|shown| shown.starts().end),
        head: HeadChange {
            changed: video.head == Some(ChangeState::Changed),
            sides: BeforeAfter {
                before: before.map(|of| of.video.head.clone()),
                after: after.map(|of| of.video.head.clone()),
            },
        },
        link: Some(link),
        href,
        id: video.id,
    }
}

/// What a version changes, in one line: "3 videos: 1 new, 1 changed, 1 unchanged."
fn changes_line(many: bool, videos: &[VideoChange]) -> String {
    const NONE: &str = "This version changes no video.";
    let same = videos.iter().filter(|video| video.state == ChangeState::Same).count();
    if same == videos.len() && !many || videos.is_empty() {
        return NONE.to_owned();
    }
    let count = plural(videos.len(), "video", "videos");
    if many {
        let chapters: Vec<_> = videos.iter().flat_map(|video| &video.chapters).collect();
        let picture = chapters.iter().filter(|chapter| chapter.picture).count();
        let narration = chapters.iter().filter(|chapter| chapter.narration).count();
        let total = plural(chapters.len(), "chapter", "chapters");
        let head = if same == 0 {
            format!("Every video changed: {count}, {total}.")
        } else {
            format!("{count}: {total} changed.")
        };
        let picture = plural(picture, "chapter", "chapters");
        return format!("{head} The picture changed in {picture}, the narration in {narration}.");
    }
    let states = [
        (ChangeState::New, "new"),
        (ChangeState::Changed, "changed"),
        (ChangeState::Removed, "removed"),
        (ChangeState::Same, "unchanged"),
    ];
    let parts = states.into_iter().filter_map(|(state, word)| {
        let count = videos.iter().filter(|video| video.state == state).count();
        (count > 0).then(|| format!("{count} {word}"))
    });
    format!("{count}: {}.", parts.collect::<Vec<_>>().join(", "))
}

pub fn plural(count: usize, one: &str, many: &str) -> String {
    format!("{count} {}", if count == 1 { one } else { many })
}
