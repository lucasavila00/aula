//! The npm packages of the hosted files. Each group of hosted files (the weight file of aula-voice
//! of a language, the Phonon models and voices, the tagger of a language, the stems of aula-ost)
//! is also an npm package, at the version of its files: the package holds each file at its
//! place on its host, `<sha256>/<name>`. Code that runs in Node gets a hosted file only from its
//! package on the npm registry; a page gets it from its host or from the site. The folder of each
//! package is `packages/assets/<name>/` (its `package.json` and `files.json`, the list of its
//! files); its tarball is made at publish time from the host.
//!
//! Its rules: the package of a hosted file, the URL of the tarball of a package on the registry,
//! and the entries of a tarball (`tar_entry`), which the CLI reads one header at a time.

/// The npm registry.
pub(crate) const REGISTRY: &str = "https://registry.npmjs.org/";

/// The npm scope of the packages.
const SCOPE: &str = "@beff/";

/// An npm package of hosted files: its name without the scope, its version (the version of its
/// files: a change of a file is a new version), and the host of its files.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct AssetPackage {
    /// Its name without the scope `@beff/`.
    pub(crate) name: &'static str,
    /// Its version.
    pub(crate) version: &'static str,
    /// The host of its files: the base URL of the files on the asset host.
    pub(crate) host: &'static str,
}

/// The packages, one for each host of the hosted files.
pub(crate) const PACKAGES: [AssetPackage; 7] = [
    AssetPackage {
        name: "aula-voice-en",
        version: "1.0.0",
        host: "https://aula.lucasavila.com/aula-voice/models/aula-voice/",
    },
    AssetPackage {
        name: "aula-voice-pt-br",
        version: "1.0.0",
        host: "https://aula.lucasavila.com/aula-voice/models/aula-voice-pt-br/",
    },
    AssetPackage {
        name: "aula-voice-es-419",
        version: "1.0.0",
        host: "https://aula.lucasavila.com/aula-voice/models/aula-voice-es-419/",
    },
    AssetPackage {
        name: "aula-phonon",
        version: "1.0.0",
        host: "https://aula.lucasavila.com/aula-models/phonon/",
    },
    AssetPackage {
        name: "aula-tagger-pt-br",
        version: "1.0.0",
        host: "https://aula.lucasavila.com/aula-models/spacy/pt_core_news_sm-3.8.0/",
    },
    AssetPackage {
        name: "aula-tagger-es",
        version: "1.0.0",
        host: "https://aula.lucasavila.com/aula-models/spacy/es_core_news_sm-3.8.0/",
    },
    AssetPackage {
        name: "aula-ost",
        version: "1.0.0",
        host: "https://aula.lucasavila.com/aula-ost/stems/",
    },
];

/// The package of the files of `host`, if a package has them.
pub(crate) fn package_of(host: &str) -> Option<&'static AssetPackage> {
    PACKAGES.iter().find(|package| package.host == host)
}

impl AssetPackage {
    /// Its name with the scope: `@beff/<name>`.
    pub(crate) fn full_name(&self) -> String {
        format!("{SCOPE}{}", self.name)
    }

    /// The URL of its tarball on the registry:
    /// `https://registry.npmjs.org/@beff/<name>/-/<name>-<version>.tgz`.
    pub(crate) fn tarball(&self) -> String {
        format!("{REGISTRY}{SCOPE}{0}/-/{0}-{1}.tgz", self.name, self.version)
    }
}

/// One entry of a tar archive, from its header: its size in bytes, the bytes from the start of
/// its header to the next header, and its place in the asset cache when it is a hosted file of
/// the package (`package/<sha256>/<name>` in the tarball).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TarEntry {
    /// The size of its content.
    pub size: u32,
    /// The bytes from the start of its header to the next header: the header and the content,
    /// padded to blocks of 512 bytes.
    pub next: u32,
    /// The hosted file, if the entry is one.
    pub file: Option<PackageFile>,
}

/// A hosted file in a tarball: its place (`<sha256>/<name>`) and its SHA-256.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PackageFile {
    /// `<sha256>/<name>`.
    pub path: String,
    /// The SHA-256 of its bytes, in hex: the folder of its place.
    pub sha256: String,
}

/// The size of a block of a tar archive.
const BLOCK: usize = 512;

/// The text of the field `bytes` of a header: up to its first NUL.
fn field(bytes: &[u8]) -> &str {
    let end = bytes.iter().position(|&byte| byte == 0).unwrap_or(bytes.len());
    std::str::from_utf8(&bytes[..end]).unwrap_or("")
}

/// The entry of the header `header` (a block of 512 bytes) of a ustar archive, as npm writes a
/// tarball: none for an empty block, the end of the archive, or for a header that is not 512
/// bytes. The path is the name, after the prefix when the header has one (a path longer than 100
/// bytes).
pub fn tar_entry(header: &[u8]) -> Option<TarEntry> {
    if header.len() != BLOCK || header.iter().all(|&byte| byte == 0) {
        return None;
    }
    let size = u32::from_str_radix(field(&header[124..136]).trim(), 8).unwrap_or(0);
    let padded = (size as usize).div_ceil(BLOCK) * BLOCK;
    let name = field(&header[0..100]);
    let prefix = if &header[257..262] == b"ustar" { field(&header[345..500]) } else { "" };
    let path = if prefix.is_empty() { name.to_string() } else { format!("{prefix}/{name}") };
    let regular = matches!(header[156], b'0' | 0);
    let file = path
        .strip_prefix("package/")
        .filter(|_| regular)
        .and_then(|inside| inside.split_once('/'))
        .filter(|(sha256, name)| {
            sha256.len() == 64
                && sha256.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
                && !name.is_empty()
                && !name.contains('/')
        })
        .map(|(sha256, name)| PackageFile {
            path: format!("{sha256}/{name}"),
            sha256: sha256.to_string(),
        });
    Some(TarEntry { size, next: (BLOCK + padded) as u32, file })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::{languages, voices};
    use crate::stems::tracks;
    use crate::taggers::taggers;
    use crate::{PinnedFile, hosted_file};

    /// Every pinned file of the catalog: the voices, the weight files of aula-voice, the taggers
    /// and the stems.
    fn catalog_files() -> Vec<PinnedFile> {
        let mut files: Vec<PinnedFile> =
            voices().iter().flat_map(|voice| voice.all_files()).collect();
        files.extend(languages().iter().map(|language| language.aula_voice.file()));
        files.extend(taggers().into_iter().flat_map(|(_, tagger)| tagger.files()));
        for track in tracks() {
            for instrument in track.instruments {
                files.extend(instrument.takes.iter().map(|take| take.file()));
            }
        }
        files
    }

    #[test]
    fn every_hosted_file_of_the_catalog_is_in_a_package_on_the_registry() {
        let files = catalog_files();
        assert!(files.len() > 100);
        for file in &files {
            let hosted = hosted_file(file);
            let npm = hosted.npm.unwrap_or_else(|| panic!("{} has no package", hosted.url));
            assert!(npm.tarball.starts_with(REGISTRY), "{}", npm.tarball);
            assert_eq!(npm.name, package_of(&file.host).unwrap().full_name());
        }
        for package in &PACKAGES {
            assert!(
                files.iter().any(|file| file.host == package.host),
                "{} has no file",
                package.name
            );
        }
    }

    #[test]
    fn a_tarball_is_at_its_name_and_version_on_the_registry() {
        let ost = package_of("https://aula.lucasavila.com/aula-ost/stems/").unwrap();
        assert_eq!(ost.full_name(), "@beff/aula-ost");
        assert_eq!(
            ost.tarball(),
            format!("https://registry.npmjs.org/@beff/aula-ost/-/aula-ost-{}.tgz", ost.version)
        );
        assert_eq!(package_of("https://elsewhere.test/"), None);
    }

    /// The folder of the package `package`: `packages/assets/<name>/`.
    fn folder(package: &AssetPackage) -> std::path::PathBuf {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/assets")
            .join(package.name)
    }

    /// The JSON of the file `name` of the folder of `package`.
    fn json(package: &AssetPackage, name: &str) -> serde_json::Value {
        let path = folder(package).join(name);
        let text = std::fs::read_to_string(&path)
            .unwrap_or_else(|error| panic!("cannot read {}: {error}", path.display()));
        serde_json::from_str(&text).unwrap()
    }

    #[test]
    fn the_folder_of_each_package_has_its_name_version_and_files() {
        let files = catalog_files();
        for package in &PACKAGES {
            let manifest = json(package, "package.json");
            assert_eq!(manifest["name"], package.full_name().as_str(), "{}", package.name);
            assert_eq!(manifest["version"], package.version, "{}: change both", package.name);
            let mut listed: Vec<serde_json::Value> = Vec::new();
            for file in files.iter().filter(|file| file.host == package.host) {
                let entry = serde_json::json!({
                    "name": file.name,
                    "sha256": file.sha256,
                    "bytes": file.bytes,
                });
                if !listed.contains(&entry) {
                    listed.push(entry);
                }
            }
            listed.sort_by(|a, b| {
                (a["sha256"].as_str(), a["name"].as_str())
                    .cmp(&(b["sha256"].as_str(), b["name"].as_str()))
            });
            let expected = serde_json::json!({ "host": package.host, "files": listed });
            let written = json(package, "files.json");
            assert!(
                written == expected,
                "packages/assets/{}/files.json is not the catalog: write it as\n{}\nand give the package a new version",
                package.name,
                serde_json::to_string_pretty(&expected).unwrap()
            );
        }
    }

    /// A ustar header of a regular file at `path` (split into a prefix and a name when it is
    /// longer than 100 bytes), of `size` bytes.
    fn header(prefix: &str, name: &str, size: u32, kind: u8) -> Vec<u8> {
        let mut block = vec![0u8; BLOCK];
        block[..name.len()].copy_from_slice(name.as_bytes());
        let octal = format!("{size:011o}");
        block[124..135].copy_from_slice(octal.as_bytes());
        block[156] = kind;
        block[257..263].copy_from_slice(b"ustar\0");
        block[345..345 + prefix.len()].copy_from_slice(prefix.as_bytes());
        block
    }

    #[test]
    fn a_tar_header_gives_its_hosted_file_with_or_without_a_prefix() {
        let sha = "ab".repeat(32);
        let short = tar_entry(&header("", &format!("package/{sha}/x.wav"), 600, b'0')).unwrap();
        assert_eq!(short.size, 600);
        assert_eq!(short.next, 512 + 1024);
        assert_eq!(
            short.file,
            Some(PackageFile { path: format!("{sha}/x.wav"), sha256: sha.clone() })
        );
        let long = tar_entry(&header(
            &format!("package/{sha}"),
            "NbpkqMVS3CJeq2j8.safetensors",
            512,
            b'0',
        ))
        .unwrap();
        assert_eq!(long.next, 1024);
        assert_eq!(long.file.unwrap().path, format!("{sha}/NbpkqMVS3CJeq2j8.safetensors"));
        // Not a hosted file: the manifest, a folder, a short folder name.
        assert_eq!(tar_entry(&header("", "package/package.json", 10, b'0')).unwrap().file, None);
        assert_eq!(tar_entry(&header("", &format!("package/{sha}/"), 0, b'5')).unwrap().file, None);
        assert_eq!(tar_entry(&header("", "package/abc/x.wav", 1, b'0')).unwrap().file, None);
        // The end of the archive.
        assert_eq!(tar_entry(&[0u8; BLOCK]), None);
    }
}
