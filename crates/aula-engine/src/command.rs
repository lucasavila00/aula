//! The command-line rules of the CLI: the plan of a command, the language option of
//! `aula tokens`, the one version of the aula packages and the package paths. TypeScript
//! only does the I/O and passes the values here.

use aula_diagnostic as d;

use crate::bindings::aula::engine::types::{Diagnostic, NarrationLanguage};
use crate::bindings::exports::aula::engine::engine::{
    CommandName, CommandPlan, HostName, HostPackage, PackageParts,
};

/// The plan of `command` (`plan-command`). A command that narrates, or times the narration, has cues as
/// its first tasks, so the CLI starts the voice of the language of its repository before it loads the
/// repository.
pub(crate) fn plan_command(command: CommandName) -> CommandPlan {
    use CommandName::{Build, Check, Export, Install, Preview, Timeline};
    CommandPlan {
        narrates: matches!(command, Check | Build | Preview | Export | Timeline),
        checks_version: command != Install,
        checks_videos: command == Build,
    }
}

/// The tags of the languages of the catalog, joined with `, `.
fn tags() -> String {
    aula_site::catalog::languages().iter().map(|row| row.tag).collect::<Vec<_>>().join(", ")
}

/// The language of `aula tokens` from `--language <tag>` and `--video <id>`
/// (`tokens-language`): the tag must be one of the catalog's, `--language` takes no `--video` and no
/// chapter, and a language is needed without `--video` and with no chapter (`chapters` false).
pub(crate) fn tokens_language(
    language: Option<String>,
    video: Option<String>,
    chapters: bool,
) -> Result<Option<NarrationLanguage>, Diagnostic> {
    let hint = "run `aula tokens --help`";
    if let Some(tag) = language {
        let found = aula_site::catalog::languages().iter().find(|row| row.tag == tag);
        let Some(language) = found.map(|row| row.language) else {
            return Err(crate::convert::err_code(
                format!("--language {tag} must be one of {}", tags()),
                Some(hint),
                "wrong-argument",
            ));
        };
        if video.is_some() || chapters {
            let other = if video.is_some() { "--video" } else { "<chapter>" };
            return Err(crate::convert::err_code(
                format!("aula tokens --language {tag} takes no {other}"),
                Some(hint),
                "wrong-argument",
            ));
        }
        return Ok(Some(language.into()));
    }
    if video.is_none() && !chapters {
        return Err(crate::convert::err_code(
            format!("aula tokens needs --language <language> ({}) or --video <id>", tags()),
            Some(hint),
            "wrong-argument",
        ));
    }
    Ok(None)
}

/// The `version-mismatch` diagnostic when the installed `@beff/aula` (`aula`) or
/// `@beff/aula-method` (`method`) has another version than the running CLI `cli`; none when
/// each installed package has the CLI's version (`one-version`).
pub(crate) fn one_version(
    cli: &str,
    aula: Option<&str>,
    method: Option<&str>,
) -> Option<Diagnostic> {
    let matches = |version: Option<&str>| version.is_none_or(|version| version == cli);
    if matches(aula) && matches(method) {
        return None;
    }
    let error = d::Diagnostic::error(format!(
        "the aula packages have different versions: @beff/aula {}, @beff/aula-cli {cli}, @beff/aula-method {}",
        aula.unwrap_or("not installed"),
        method.unwrap_or("not installed"),
    ))
    .code("version-mismatch")
    .hint(format!("run {}", aula_install::INSTALL_COMMAND));
    Some(crate::convert::diagnostic(&error))
}

/// The separators of a path of Node: `/` and `\`.
fn is_separator(byte: u8) -> bool {
    byte == b'/' || byte == b'\\'
}

/// The `node_modules` folder at the start of a path, or its last one in an absolute path:
/// `(start of the folder in path, separator, start of the package name)`.
fn anchor(path: &str) -> Option<(usize, char, usize)> {
    let bytes = path.as_bytes();
    let module = b"node_modules";
    let starts = path.starts_with("node_modules/") || path.starts_with("node_modules\\");
    if starts {
        return Some((
            0,
            path.as_bytes().get(module.len()).copied().map(char::from)?,
            module.len() + 1,
        ));
    }
    if !path.starts_with('/') {
        return None;
    }
    let mut found = None;
    let mut at = 0;
    while at + 1 + module.len() < path.len() {
        if is_separator(bytes[at])
            && bytes[at + 1..].starts_with(module)
            && is_separator(bytes[at + 1 + module.len()])
        {
            let sep = char::from(bytes[at]);
            found = Some((at, sep, at + 2 + module.len()));
        }
        at += 1;
    }
    found
}

/// The package of `path` in `node_modules` (`package-path`): the package at the start of a
/// path that starts with `node_modules/`, else the last `node_modules` folder of an absolute
/// path. None when there is no package there or no name after it.
pub(crate) fn package_path(path: &str) -> Option<PackageParts> {
    let (start, sep, name_start) = anchor(path)?;
    let prefix = &path[..start];
    let tail = &path[name_start..];
    let parts: Vec<&str> =
        tail.split(|c: char| is_separator(c as u8)).filter(|part| !part.is_empty()).collect();
    let first = *parts.first()?;
    let (name, rest) = if first.starts_with('@') {
        let second = *parts.get(1)?;
        (format!("{first}/{second}"), &parts[2..])
    } else {
        (first.to_string(), &parts[1..])
    };
    let inside = rest.join("/");
    let folder = if prefix.is_empty() {
        format!("node_modules{sep}{name}")
    } else {
        format!("{prefix}{sep}node_modules{sep}{name}")
    };
    Some(PackageParts { prefix: prefix.to_string(), name, inside, folder })
}

/// The name of `file` as the host over the disk gives it from `repository` (`host-file-name`).
pub(crate) fn host_file_name(repository: &str, file: &str, glue: &[String]) -> HostName {
    let unnamed = |name| HostName { name, package: None };
    if !file.starts_with('/') || glue.iter().any(|g| file.starts_with(g)) {
        return unnamed(None);
    }
    if let Some(found) = package_path(file)
        && !found.inside.is_empty()
    {
        if found.name.starts_with("@beff/aula") {
            return unnamed(None);
        }
        return HostName {
            name: Some(format!("node_modules/{}/{}", found.name, found.inside)),
            package: Some(HostPackage { name: found.name, folder: found.folder }),
        };
    }
    unnamed(Some(aula_site::paths::relative(repository, file)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_plan_has_the_narrating_version_and_site_rules() {
        use CommandName::{Build, Check, Export, Install, Mix, Preview, Timeline, Tokens};
        for command in [Check, Build, Preview, Export, Timeline] {
            assert!(plan_command(command).narrates, "{command:?}");
        }
        for command in [Install, Mix, Tokens] {
            assert!(!plan_command(command).narrates, "{command:?}");
        }
        assert!(!plan_command(Install).checks_version);
        for command in [Check, Build, Mix, Tokens, Preview, Export, Timeline] {
            assert!(plan_command(command).checks_version, "{command:?}");
        }
        assert!(plan_command(Build).checks_videos);
        for command in [Check, Tokens, Install] {
            assert!(!plan_command(command).checks_videos, "{command:?}");
        }
    }

    #[test]
    fn tokens_language_checks_the_tag_the_video_and_the_requirement() {
        assert_eq!(
            tokens_language(Some("pt-BR".into()), None, false).unwrap(),
            Some(NarrationLanguage::PtBr)
        );
        assert_eq!(tokens_language(None, Some("talk".into()), false).unwrap(), None);
        assert_eq!(tokens_language(None, None, true).unwrap(), None);
        let chapter = tokens_language(Some("en".into()), None, true).unwrap_err();
        assert_eq!(chapter.message, "aula tokens --language en takes no <chapter>");
        let wrong = tokens_language(Some("fr".into()), None, false).unwrap_err();
        assert_eq!(wrong.code.as_deref(), Some("wrong-argument"));
        assert_eq!(wrong.message, "--language fr must be one of en, pt-BR, es");
        assert_eq!(wrong.hint.as_deref(), Some("run `aula tokens --help`"));
        let both = tokens_language(Some("en".into()), Some("talk".into()), false).unwrap_err();
        assert_eq!(both.message, "aula tokens --language en takes no --video");
        assert_eq!(both.hint.as_deref(), Some("run `aula tokens --help`"));
        let absent = tokens_language(None, None, false).unwrap_err();
        assert_eq!(
            absent.message,
            "aula tokens needs --language <language> (en, pt-BR, es) or --video <id>"
        );
        assert_eq!(absent.hint.as_deref(), Some("run `aula tokens --help`"));
    }

    #[test]
    fn one_version_compares_the_installed_packages_with_the_cli() {
        assert!(one_version("0.33.0", None, None).is_none());
        assert!(one_version("0.33.0", Some("0.33.0"), Some("0.33.0")).is_none());
        let error = one_version("0.33.0", Some("0.32.0"), None).unwrap();
        assert_eq!(error.code.as_deref(), Some("version-mismatch"));
        assert_eq!(
            error.message,
            "the aula packages have different versions: @beff/aula 0.32.0, @beff/aula-cli 0.33.0, @beff/aula-method not installed"
        );
        assert_eq!(error.hint.as_deref(), Some("run npx -y @beff/aula-cli@latest install"));
    }

    #[test]
    fn package_path_parses_a_scoped_and_an_unscoped_package() {
        let scoped = package_path("node_modules/@scope/pkg/a/b.ts").unwrap();
        assert_eq!(
            (scoped.prefix.as_str(), scoped.name.as_str(), scoped.inside.as_str()),
            ("", "@scope/pkg", "a/b.ts")
        );
        let plain = package_path("node_modules/pkg/a.ts").unwrap();
        assert_eq!(
            (plain.prefix.as_str(), plain.name.as_str(), plain.inside.as_str()),
            ("", "pkg", "a.ts")
        );
        let absolute = package_path("/root/node_modules/pkg/a.ts").unwrap();
        assert_eq!(
            (
                absolute.prefix.as_str(),
                absolute.name.as_str(),
                absolute.inside.as_str(),
                absolute.folder.as_str()
            ),
            ("/root", "pkg", "a.ts", "/root/node_modules/pkg")
        );
        let nested = package_path("/root/node_modules/kit/node_modules/nested/logo.svg").unwrap();
        assert_eq!(
            (
                nested.prefix.as_str(),
                nested.name.as_str(),
                nested.inside.as_str(),
                nested.folder.as_str()
            ),
            (
                "/root/node_modules/kit",
                "nested",
                "logo.svg",
                "/root/node_modules/kit/node_modules/nested"
            )
        );
        assert!(package_path("src/a.ts").is_none());
        assert!(package_path("web/node_modules/pkg/a.ts").is_none());
        assert!(package_path("/root/other/a.ts").is_none());
        assert!(package_path("/root/node_modules").is_none());
        assert!(package_path("/root/node_modules/@scope").is_none());
    }

    #[test]
    fn host_file_name_names_package_and_repository_files_and_drops_glue_and_aula() {
        let glue = ["/repo/aula-engine/src/lib.rs".to_string(), "/repo/aula-engine/".to_string()];
        assert_eq!(host_file_name("/repo", "rel/a.ts", &glue).name, None);
        assert_eq!(host_file_name("/repo", "/repo/aula-engine/src/lib.rs", &glue).name, None);
        let pkg = host_file_name("/repo", "/repo/node_modules/kit/logo.svg", &glue);
        assert_eq!(pkg.name.as_deref(), Some("node_modules/kit/logo.svg"));
        assert_eq!(
            pkg.package.as_ref().map(|p| (p.name.as_str(), p.folder.as_str())),
            Some(("kit", "/repo/node_modules/kit"))
        );
        let aula = host_file_name("/repo", "/repo/node_modules/@beff/aula/x.ts", &glue);
        assert_eq!(aula.name, None);
        assert!(aula.package.is_none());
        assert_eq!(
            host_file_name("/repo", "/repo/fixtures/a.ts", &glue).name.as_deref(),
            Some("fixtures/a.ts")
        );
    }
}
