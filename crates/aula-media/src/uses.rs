//! What takes a file of a video, and the extensions that each use takes.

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
    /// The use that the author names `name`: `m.Image`, `embed`, `embed image` or `fonts`.
    pub fn named(name: &str) -> Option<FileUse> {
        match name {
            "m.Image" => Some(FileUse::Image),
            "embed" => Some(FileUse::Embed),
            "embed image" => Some(FileUse::EmbedImage),
            "fonts" => Some(FileUse::Font),
            _ => None,
        }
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
    [FileUse::Image, FileUse::Embed, FileUse::EmbedImage, FileUse::Font]
        .into_iter()
        .any(|used| used.takes(path))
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
