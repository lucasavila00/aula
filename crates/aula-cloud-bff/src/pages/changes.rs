//! What a commit changes: the diff of the videos of two builds, with the titles, the headings and the links.
//!
//! `SiteFile::changes_from` says which videos changed. The page reads what a video says only then.

use aula_cloud_contract::{
    Base, BeforeAfter, ChangeSpan, ChangeState, ChangeText, ChangedVideoPart, Changes,
    ChapterChange, ChapterPart, ParagraphChange, PartChange, PlaylistChange, PlaylistPart,
    PlaylistPartChange, ProjectChange, VideoChange,
};
use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::s2s::BaseOf;
use aula_cloud_rules::sites::{
    ChangeCounts, PlaylistPair, ProjectDiff, SiteFile, VideoPair, is_reordered,
};
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::StoredVersion;
use aula_contract::{SiteVideo, SnapshotChapter, chapter_number};

use super::view::{View, number_in, video_at};
use crate::answer::Failure;
use crate::server::Server;
use crate::sites::Said;
use crate::snapshot_diff::{ChapterDiff, chapters_diff, whole_chapters};

/// What an agent reads of a draft when the project has a version, and the history of the draft has none.
pub const NO_BASE: &str = "There is no version to compare with.";

/// The numbers of `changes`.
pub fn counts_of(changes: &Changes) -> ChangeCounts {
    let count = |state| changes.videos.iter().filter(|video| video.state == state).count();
    ChangeCounts {
        added: count(ChangeState::Added),
        removed: count(ChangeState::Removed),
        changed: count(ChangeState::Changed),
        same: count(ChangeState::Same),
        project: changes.project.is_some(),
    }
}

const NO_TEXT: BeforeAfter = BeforeAfter { before: None, after: None };

/// What a draft changes: the published version, and the base of the draft. They are often the same version, and the
/// server then reads it one time.
pub struct Before {
    published: Option<SiteFile>,
    /// The base, when it is not the published version.
    older: Option<Option<SiteFile>>,
}

impl Before {
    pub fn published(&self) -> Option<&SiteFile> {
        self.published.as_ref()
    }

    pub fn base(&self) -> Option<&SiteFile> {
        self.older.as_ref().unwrap_or(&self.published).as_ref()
    }
}

impl Server {
    /// What the videos of `head` change from `base`. `None` when the build of one of the two did not pass. `link`
    /// gives the page of the video of `head` with a `localId`, and `href` that of the diff of the video with a link id. On the page of a version, `head` is of the
    /// commit of the draft that it published.
    pub async fn changes(
        &self,
        project: &Project,
        base: &Base,
        head: Option<&SiteFile>,
        link: impl Fn(&str) -> Option<String>,
        href: impl Fn(&str) -> Option<String>,
    ) -> Result<Option<Changes>, Failure> {
        if head.is_none() {
            return Ok(None);
        }
        let before = match base.commit() {
            Some(base) => self.site_of(&project.id, base).await?,
            None => None,
        };
        self.changes_from(project, (base, before.as_ref()), head, link, href).await
    }

    /// `changes`, for a page that read already the site of the base.
    pub async fn changes_from<'a>(
        &self,
        project: &Project,
        (base, before): (&Base, Option<&'a SiteFile>),
        head: Option<&'a SiteFile>,
        link: impl Fn(&str) -> Option<String>,
        href: impl Fn(&str) -> Option<String>,
    ) -> Result<Option<Changes>, Failure> {
        let Some(head) = head else { return Ok(None) };
        match base {
            Base::None => {
                return Ok(Some(Changes { many: false, videos: vec![], project: None }));
            }
            Base::Version { .. } if before.is_none() => return Ok(None),
            Base::Version { .. } | Base::First => {}
        }
        let changes = head.changes_from(before);
        let olds = changes.videos.iter().filter_map(|pair| match *pair {
            VideoPair::Removed(video) | VideoPair::Changed { before: video, .. } => Some(video),
            VideoPair::Added(_) | VideoPair::Same(_) => None,
        });
        let news = changes.videos.iter().filter_map(|pair| match *pair {
            VideoPair::Added(video) | VideoPair::Changed { after: video, .. } => Some(video),
            VideoPair::Removed(_) | VideoPair::Same(_) => None,
        });
        let olds = self.said_of(&olds.collect::<Vec<_>>()).await?;
        let news = self.said_of(&news.collect::<Vec<_>>()).await?;
        // `said_of` has each video that it was asked for.
        let (old, new) =
            (|video: &SiteVideo| &olds[&video.link_id], |video: &SiteVideo| &news[&video.link_id]);
        let videos = changes.videos.iter().map(|pair| match *pair {
            VideoPair::Added(video) => {
                let chapters = whole_chapters(&new(video).video, ChangeState::Added);
                let of = Pages { link: link(&video.id), href: href(&video.link_id) };
                video_change(video, ChangeState::Added, [None, Some(new(video))], chapters, of)
            }
            VideoPair::Removed(video) => {
                let chapters = whole_chapters(&old(video).video, ChangeState::Removed);
                let of = Pages {
                    // Only the base has it.
                    link: match base {
                        Base::Version { number, .. } => {
                            Some(self.version_link(project, *number, &video.id))
                        }
                        Base::First | Base::None => None,
                    },
                    href: href(&video.link_id),
                };
                video_change(video, ChangeState::Removed, [Some(old(video)), None], chapters, of)
            }
            VideoPair::Changed { before: was, after: is } => {
                let sides = [old(was), new(is)];
                let chapters = chapters_diff(&sides[0].video, &sides[1].video);
                let of = Pages { link: link(&is.id), href: href(&is.link_id) };
                let playlist = |site: Option<&SiteFile>, video: &SiteVideo| {
                    let list = site.and_then(|site| site.playlist_of(&video.id));
                    list.map(|list| (list.id.clone(), list.title.clone()))
                };
                let playlists = [playlist(before, was), playlist(Some(head), is)];
                VideoChange {
                    parts: parts_of([was, is], sides, playlists),
                    ..video_change(is, ChangeState::Changed, sides.map(Some), chapters, of)
                }
            }
            VideoPair::Same(video) => {
                same_video(video, Pages { link: link(&video.id), href: href(&video.link_id) })
            }
        });
        let videos: Vec<_> = videos.collect();
        let changed = videos.iter().filter(|video| video.state == ChangeState::Changed);
        let changed = changed.flat_map(|video| &video.chapters);
        let many = changed
            .filter(|chapter| chapter.number > 0 && chapter.state != ChangeState::Same)
            .count()
            > 10;
        let project = changes.project.as_ref().map(project_change);
        Ok(Some(Changes { many, videos, project }))
    }

    /// The site of the published version of a project and that of the base `base` of a draft. `published` is that of the
    /// published version.
    pub async fn before(
        &self,
        project: &Project,
        base: &Base,
        published: Option<SiteFile>,
    ) -> Result<Before, Failure> {
        let main = self.latest(&project.id).await?;
        let main = main.as_ref().map(|main| main.commit.as_str());
        let older = match base.commit() {
            Some(base) if Some(base) == main => None,
            Some(base) => Some(self.site_of(&project.id, base).await?),
            None => Some(None),
        };
        Ok(Before { published, older })
    }
}

impl View {
    /// `changes`, for a page of the regular mode: only code mode has the hashes.
    pub fn shown_changes(&self, mut changes: Changes) -> Changes {
        if self.member.person.code_mode {
            return changes;
        }
        for video in &mut changes.videos {
            for chapter in &mut video.chapters {
                chapter.fingerprint = NO_TEXT;
            }
        }
        changes
    }
}

/// What the changes of `commit` are from: the version before its version, or the newest version in the history of a draft.
/// `versions` are those of the project, and `branch` is the draft that a page shows, or `main`.
pub async fn base_of(
    server: &Server,
    project: &Project,
    versions: &[StoredVersion],
    branch: &str,
    commit: &CommitId,
) -> Result<Base, Failure> {
    if let Some(version) = version_at(versions, branch, commit) {
        return Ok(base_of_version(versions, version));
    }
    if versions.is_empty() {
        return Ok(Base::First);
    }
    let repository = project.id.repository().clone();
    let base = server.git.call(BaseOf { repository, commit: commit.clone() }).await?;
    let base = base.and_then(|base| versions.iter().find(|version| version.commit == base));
    Ok(base.map_or(Base::None, as_base))
}

/// What the changes of `version` are from: the version before it. `versions` are those of the project.
pub fn base_of_version(versions: &[StoredVersion], version: &StoredVersion) -> Base {
    let before = versions.iter().find(|one| one.number == version.number - 1);
    before.map_or(Base::First, as_base)
}

fn as_base(version: &StoredVersion) -> Base {
    Base::Version { number: version.number, commit: version.commit.to_string() }
}

/// The version that `commit` is in the draft `branch`, or in `main`: its commit of `main`, or the commit of the draft that it
/// published. Another draft with that commit is not the version: it has the version.
pub fn version_at<'a>(
    versions: &'a [StoredVersion],
    branch: &str,
    commit: &CommitId,
) -> Option<&'a StoredVersion> {
    let is_source = |version: &StoredVersion| version.draft == branch && version.source == *commit;
    versions.iter().find(|version| version.commit == *commit || is_source(version))
}

/// The link that plays a video, and the page of its changes.
struct Pages {
    link: Option<String>,
    href: Option<String>,
}

/// The parts of a video that are not the same, besides its chapters. `playlists` has the id and the title of its playlist in
/// each site.
fn parts_of(
    [was, is]: [&SiteVideo; 2],
    [old, new]: [&Said; 2],
    [from, to]: [Option<(String, String)>; 2],
) -> Vec<PartChange> {
    let texts = |before: &str, after: &str| BeforeAfter {
        before: Some(before.to_owned()),
        after: Some(after.to_owned()),
    };
    let settings = was.settings.as_ref().zip(is.settings.as_ref());
    // The parts of `head`, the hash of all that is not in a chapter.
    let of_head = [
        (ChangedVideoPart::Description, was.description != is.description, NO_TEXT),
        (
            ChangedVideoPart::Narrator,
            was.narrator != is.narrator,
            texts(&was.narrator, &is.narrator),
        ),
        (ChangedVideoPart::Thumbnail, was.picture != is.picture, NO_TEXT),
        (ChangedVideoPart::Music, settings.is_some_and(|(was, is)| was.music != is.music), NO_TEXT),
        (
            ChangedVideoPart::Captions,
            settings.is_some_and(|(was, is)| was.captions != is.captions),
            NO_TEXT,
        ),
    ];
    let known = of_head.iter().any(|(_, changed, _)| *changed);
    let id_of = |list: &Option<(String, String)>| list.as_ref().map(|(id, _)| id.clone());
    let moved = id_of(&from) != id_of(&to);
    let playlists =
        BeforeAfter { before: from.map(|(_, title)| title), after: to.map(|(_, title)| title) };
    let ids = |of: &'_ Said| of.video.chapters.iter().map(|one| one.id.clone()).collect::<Vec<_>>();
    let others = [
        (ChangedVideoPart::Voices, was.voices != is.voices, NO_TEXT),
        (ChangedVideoPart::Playlist, moved, playlists),
        (ChangedVideoPart::LocalId, was.id != is.id, texts(&was.id, &is.id)),
        (
            ChangedVideoPart::ChapterOrder,
            is_reordered(ids(old).into_iter(), ids(new).into_iter()),
            NO_TEXT,
        ),
        (ChangedVideoPart::Settings, !known && old.video.head != new.video.head, NO_TEXT),
    ];
    let parts = of_head.into_iter().chain(others).filter(|(_, changed, _)| *changed);
    parts.map(|(part, _, sides)| PartChange { part, sides }).collect()
}

fn project_change(project: &ProjectDiff) -> ProjectChange {
    let sides = |before: Option<&str>, after: Option<&str>| BeforeAfter {
        before: before.map(str::to_owned),
        after: after.map(str::to_owned),
    };
    let playlists = project.playlists.iter().map(|pair| {
        let (playlist, state, parts) = match *pair {
            PlaylistPair::Added(playlist) => (playlist, ChangeState::Added, vec![]),
            PlaylistPair::Removed(playlist) => (playlist, ChangeState::Removed, vec![]),
            PlaylistPair::Changed { before, after, video_order } => {
                let titles = sides(Some(&before.title), Some(&after.title));
                let descriptions =
                    sides(before.description.as_deref(), after.description.as_deref());
                let parts = [
                    (PlaylistPart::Title, before.title != after.title, titles),
                    (
                        PlaylistPart::Description,
                        before.description != after.description,
                        descriptions,
                    ),
                    (PlaylistPart::VideoOrder, video_order, NO_TEXT),
                ];
                let parts = parts.into_iter().filter(|(_, changed, _)| *changed);
                let parts = parts.map(|(part, _, sides)| PlaylistPartChange { part, sides });
                (after, ChangeState::Changed, parts.collect())
            }
        };
        PlaylistChange { id: playlist.id.clone(), title: playlist.title.clone(), state, parts }
    });
    ProjectChange {
        description: project.description.map(|[before, after]| sides(before, after)),
        playlist_order: project.playlist_order,
        playlists: playlists.collect(),
    }
}

/// A video that is the same in the base.
fn same_video(video: &SiteVideo, Pages { link, href }: Pages) -> VideoChange {
    let chapters = video.chapters.iter().map(|chapter| ChapterChange {
        id: chapter.id.clone(),
        number: number_in(&video.chapters, &chapter.id),
        heading: chapter.heading.clone(),
        old_heading: None,
        state: ChangeState::Same,
        parts: vec![],
        paragraphs: vec![],
        fingerprint: NO_TEXT,
        link: None,
    });
    VideoChange {
        local_id: video.id.clone(),
        link_id: video.link_id.clone(),
        title: video.title.clone(),
        state: ChangeState::Same,
        seconds: video.seconds,
        parts: vec![],
        link,
        href,
        chapters: chapters.collect(),
    }
}

/// The video `video`, that is not the same: `state`. `before` is what the one of the base says, and `after` what the one of
/// the commit says.
fn video_change(
    video: &SiteVideo,
    state: ChangeState,
    [before, after]: [Option<&Said>; 2],
    chapters: Vec<ChapterDiff>,
    Pages { link, href }: Pages,
) -> VideoChange {
    let chapters = chapters.into_iter().map(|chapter| {
        let find =
            |chapters: &[SnapshotChapter]| chapters.iter().position(|one| one.id == chapter.id);
        let old_at = before.and_then(|of| Some((of, find(&of.video.chapters)?)));
        let new_at = after.and_then(|of| Some((of, find(&of.video.chapters)?)));
        let old = old_at.map(|(of, at)| &of.video.chapters[at]);
        let new = new_at.map(|(of, at)| &of.video.chapters[at]);
        // The times of the paragraphs that come next in the base and in the new video.
        let mut in_old = old_at.into_iter().flat_map(|(of, at)| &of.starts().paragraphs[at]);
        let mut in_new = new_at.into_iter().flat_map(|(of, at)| &of.starts().paragraphs[at]);
        let mut number = 0;
        let paragraphs = chapter.paragraphs.into_iter().map(|paragraph| {
            // `starts::check` refuses a build with no time for a paragraph.
            let text = |text: Vec<ChangeSpan>, start: Option<&f64>| ChangeText {
                seconds: *start.expect("each paragraph of a build has its time"),
                text,
            };
            let before = paragraph.before.map(|before| text(before, in_old.next()));
            let after = paragraph.after.map(|after| text(after, in_new.next()));
            // The video of the link does not have a removed paragraph.
            let link = link.as_ref().filter(|_| after.is_some()).map(|link| {
                number += 1;
                video_at(link, &chapter.id, Some(number))
            });
            ParagraphChange { state: paragraph.state, before, after, link }
        });
        let of = new_at.or(old_at).into_iter().flat_map(|(of, _)| &of.video.chapters);
        ChapterChange {
            number: chapter_number(of.map(|one| &*one.id), &chapter.id).unwrap_or_default(),
            heading: new.or(old).map_or(&chapter.id, |chapter| &chapter.heading).clone(),
            old_heading: old
                .filter(|_| chapter.parts.contains(&ChapterPart::Heading))
                .map(|chapter| chapter.heading.clone()),
            state: chapter.state,
            parts: chapter.parts,
            paragraphs: paragraphs.collect(),
            fingerprint: BeforeAfter {
                before: old.map(|chapter| chapter.fingerprint.clone()),
                after: new.map(|chapter| chapter.fingerprint.clone()),
            },
            link: link
                .as_ref()
                .filter(|_| matches!(chapter.state, ChangeState::Added | ChangeState::Changed))
                .map(|link| video_at(link, &chapter.id, None)),
            id: chapter.id,
        }
    });
    let chapters = chapters.collect();
    let (local_id, link_id, title) = (video.id.clone(), video.link_id.clone(), video.title.clone());
    VideoChange {
        local_id,
        link_id,
        title,
        state,
        seconds: video.seconds,
        parts: vec![],
        link,
        href,
        chapters,
    }
}
