# aula-site

<!-- cargo-rdme start -->

The files of a site of `aula build`: every file of a site and
where its bytes come from, the HTML of each page (its title, its head, its language and its
data), the site list (`site-<hash>.json`) and `llms.txt` as text, the Markdown of a video (`markdown`), the paths
of the site (the page of each view of each video and of each playlist, the folder of each video), and the hosted files
that a site has and the place of each. It also diffs the snapshots of two builds (`snapshot`), for aula-cloud, and writes
the page of the sounds of `aula speak` and `aula music`. TypeScript has the types of a site from this crate, and the
constants that a page or a build script reads (`src/bin/typescript.rs`).

It is a separate crate because every file and every path of a site is made here and only here.
The CLI reads the built page, gives it here with what its project says (`site_files`), and writes
each file of the list; the page reads the paths from the site list and builds
none. It also reads the folder of an earlier
site (`out::earlier_site`), checks that the project folder and the output folder do not hold each other,
and writes the summary line of `aula build`. The `localId` of a video or the `id` of a playlist is percent-encoded
in a URL as `encodeURIComponent` does, and stays as written in the name of a file. A page loads
the files of the live voice of its language (`aula-voices`) and the instruments of its videos (`aula-music-library`):
`aula-cdn` gives the URL of each. No drawing code.

<!-- cargo-rdme end -->
