//! What takes a file of a video, and the extensions and the size that each use takes.

use aula_diagnostic::file_size;

/// What takes a file: `m.Image`, the clip of an `embed`, the `image` of an `embed`, or a font
/// of a theme.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FileUse {
    /// A picture of `m.Image`.
    Image,
    /// The clip of an `embed`.
    Embed,
    /// The picture of an `embed` of a sound.
    EmbedImage,
    /// A font of a theme.
    Font,
}

impl FileUse {
    /// Each use.
    pub const ALL: [FileUse; 4] =
        [FileUse::Embed, FileUse::Image, FileUse::EmbedImage, FileUse::Font];

    /// The name of the use for the author: `m.Image`, `embed`, `embed image` or `fonts`.
    pub fn name(self) -> &'static str {
        match self {
            FileUse::Image => "m.Image",
            FileUse::Embed => "embed",
            FileUse::EmbedImage => "embed image",
            FileUse::Font => "fonts",
        }
    }

    /// The use that the author names `name`.
    pub fn named(name: &str) -> Option<FileUse> {
        FileUse::ALL.into_iter().find(|used| used.name() == name)
    }

    /// The extensions (in lowercase) of the files that the use takes.
    pub fn extensions(self) -> &'static [&'static str] {
        match self {
            FileUse::Image => &["png", "jpg", "jpeg", "webp", "gif", "svg"],
            FileUse::Embed => &["mp4", "webm", "wav", "mp3"],
            FileUse::EmbedImage => &["png", "jpg", "jpeg"],
            FileUse::Font => &["ttf", "otf"],
        }
    }

    /// The problem of a file of `size` bytes that is over the limit of the use, or none (a problem
    /// that fits after the path of the file).
    pub fn too_big(self, size: u64) -> Option<String> {
        const MB: u64 = 1_000_000;
        let limit = match self {
            FileUse::Image | FileUse::Font => 10 * MB,
            FileUse::Embed | FileUse::EmbedImage => 50 * MB,
        };
        (size > limit)
            .then(|| format!("is {}, and the limit is {}", file_size(size), file_size(limit)))
    }

    /// The files that the use takes, for a person.
    pub fn what(self) -> &'static str {
        match self {
            FileUse::Image => "a picture: PNG, JPEG, WebP, GIF or SVG",
            FileUse::Embed => "a clip: MP4 or WebM video, WAV or MP3 sound",
            FileUse::EmbedImage => "the picture of a sound: PNG or JPEG",
            FileUse::Font => "a font: TTF or OTF",
        }
    }

    /// True when the file `path` has an extension that the use takes (in any case).
    pub fn takes(self, path: &str) -> bool {
        self.extensions().contains(&extension(path).as_str())
    }
}

/// True when `path` has an extension that a file of a scene can take: a picture, a clip, a
/// sound or a font (the extensions of every [`FileUse`], in any case).
pub fn is_asset_file(path: &str) -> bool {
    FileUse::ALL.into_iter().any(|used| used.takes(path))
}

/// The extension of the file `path`, in lowercase ("" for none, and for a name that starts with
/// its only dot).
pub fn extension(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    match name.rfind('.') {
        Some(dot) if dot > 0 => name[dot + 1..].to_lowercase(),
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_use_takes_its_extensions_in_any_case() {
        assert_eq!(FileUse::named("embed image"), Some(FileUse::EmbedImage));
        assert_eq!(FileUse::named("image"), None);
        assert!(FileUse::Image.takes("pictures/a.PNG"));
        assert!(FileUse::Image.takes("a.svg"));
        assert!(!FileUse::Image.takes("a.mp4"));
        assert!(FileUse::Embed.takes("a/b.webm"));
        assert!(!FileUse::EmbedImage.takes("a.gif"));
        assert!(FileUse::Font.takes("f.otf"));
        assert!(!FileUse::Font.takes(".ttf"));
        assert!(!FileUse::Font.takes("a.d/ttf"));
    }
}
