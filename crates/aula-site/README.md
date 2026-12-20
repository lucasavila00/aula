# aula-site

<!-- cargo-rdme start -->

The files of a site of `aula site` and `aula web`: every file of a site, its media type and
where its bytes come from, the HTML of each page (its title, its head, its language and its
data), the site list (`site-<build>.json`) and `llms.txt` as text, the bundle of each video
(`<video>/`: its manifest `aula-bundle.json`, its code and its media files), the paths of the
site (the page of each view of each video and of each series, the folder of each video
bundle, the name of the site list), the
hosted files that a site has and the place of each, and the headers of cross-origin isolation. It also has the one registry of the narration languages and
of the voices (`catalog`), the tagger files (`taggers`) and the music stem library (`stems`):
a site lists them, and each hosted file is pinned there. It reads and checks `aula.json`
(`aula_json`) with that catalog, and writes its diagnostics. It diffs two snapshots
of `aula check --snapshot` (`snapshot`), for `aula diff` and the aula-cloud Worker.

It is a separate crate because every file and every path of a site is made here and only here.
The CLI reads the built page, gives it here with what its repository says (`site_files`), and writes
or serves each file of the list; the page reads the paths from the site list and builds
none. A video bundle has the same bytes at every URL: its code imports each package that the
player provides from a module of its own bundle, which reads it from the page. A player of the
same version of aula reads its manifest, checks its format and its version, and imports its
entry file. It also reads the folder of an earlier site through the engine's `files` import
(`out::earlier_files_in`), checks that the repository folder and the output folder do not hold each other,
and writes the summary line of `aula site`. The id of a video or of a series is percent-encoded
in a URL as `encodeURIComponent` does, and stays as written in the name of a file. A hosted
file (a weight file of a voice, a stem of the music, a file of a tagger) is at
`<sha256>/<file>` of its host, so its URL never changes and a copy kept by its URL cannot be
old. Each file of aula's host is a row of the manifest `hosted.tsv`, and the origin of the host
is one constant (`hosted`): [docs/adr/38-asset-host.md](../../docs/adr/38-asset-host.md) says how to make
and upload each file. No drawing code.

<!-- cargo-rdme end -->
