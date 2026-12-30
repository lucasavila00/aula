# bundle-tools

What the builds of aula's JavaScript have in common.

| Entry | Contents | Used by |
| --- | --- | --- |
| `./web` | `reactCompiler`, the plugin of the React Compiler ([ADR 35](../../docs/adr/35-one-react-approach.md)), and `nameFiles`, which puts the hash of each file in its name ([ADR 44](../../docs/adr/44-each-name-has-a-hash.md)) | The player, the web app of aula-cloud, the Storybook |
| `./bundled-names` | `namedFiles`, the rule of these names | `./web`, and the tests that check a finished site |
| `./npm-licenses` | `inlinedPackages`, the licenses of the npm packages in a bundle | The web app of aula-cloud, the `aula` program |

These tools know files and bundles, but no video, so the package imports no other package of aula.
