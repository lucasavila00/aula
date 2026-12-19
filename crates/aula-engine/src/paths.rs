//! The one path arithmetic of the engine for the paths of a repository (`repository-plan`,
//! `part-findings`):
//! absolute POSIX paths as `/a/b/c`, with `.` and `..` resolved. The shell reads and writes
//! the files; the rules that name them stay here.

/// The path `path` from `cwd`, as Node's `path.resolve` gives it for `/` paths: absolute, with
/// `.` and `..` resolved and no trailing `/`.
pub(crate) fn resolve(cwd: &str, path: &str) -> String {
    let raw = if path.starts_with('/') {
        path.to_string()
    } else if cwd.starts_with('/') {
        format!("{}/{}", cwd.trim_end_matches('/'), path)
    } else {
        format!("/{cwd}/{path}")
    };
    let mut parts: Vec<&str> = Vec::new();
    for part in raw.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    format!("/{}", parts.join("/"))
}

/// The path `to` from `from`, as Node's `path.relative` gives it for `/` paths: `""` when they
/// are the same, `..` for each folder above `from`, and `/` between the parts.
pub(crate) fn relative(from: &str, to: &str) -> String {
    let from = resolve("/", from);
    let to = resolve("/", to);
    let a: Vec<&str> = from.split('/').filter(|part| !part.is_empty()).collect();
    let b: Vec<&str> = to.split('/').filter(|part| !part.is_empty()).collect();
    let mut same = 0;
    while same < a.len() && same < b.len() && a[same] == b[same] {
        same += 1;
    }
    let mut parts: Vec<&str> = vec![".."; a.len() - same];
    parts.extend(&b[same..]);
    parts.join("/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_gives_an_absolute_normal_path() {
        assert_eq!(resolve("/work", "out/video.mp4"), "/work/out/video.mp4");
        assert_eq!(resolve("/work", "/abs/clip.mp4"), "/abs/clip.mp4");
        assert_eq!(resolve("/repo", "./fixtures/../fixtures/a.ts"), "/repo/fixtures/a.ts");
        assert_eq!(resolve("/repo/", "a.ts"), "/repo/a.ts");
    }

    #[test]
    fn relative_walks_up_from_the_common_folder() {
        assert_eq!(relative("/repo", "/repo/fixtures/a.ts"), "fixtures/a.ts");
        assert_eq!(relative("/repo/fixtures", "/repo/fixtures/a.ts"), "a.ts");
        assert_eq!(relative("/repo/fixtures", "/repo/a.ts"), "../a.ts");
        assert_eq!(relative("/repo/a", "/repo/a"), "");
        assert_eq!(relative("/repo/a/b", "/repo/a/c/d"), "../c/d");
    }
}
