# aula-sounds-page

<!-- cargo-rdme start -->

The page that plays the files of `aula speak` and of `aula music`. A person opens it from the disk.

`sounds_page` puts the data of the page (`SoundList`) in the page that `packages/aula-player` built. The page reads the
data with the TypeScript types of `src/bin/sounds-page-types.rs`.

It is a separate crate because the page is not a page of a website. `aula-runtime` writes the page, but `pnpm install`
runs the program with the types, and a program of `aula-runtime` would then build V8 on each install.

<!-- cargo-rdme end -->
