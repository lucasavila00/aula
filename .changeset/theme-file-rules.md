---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

The theme has rules for the files of the repository. `aula check` runs them one time for the repository.

- `file-names` is new in the theme of the method. It warns when the name of a file or a folder is not in `kebab-case`. The option `names` gives the style of each glob pattern: `kebab-case`, `camelCase`, `PascalCase`, `snake_case` or `any`.
- `repository-layout` and `repository-import` are now rules of the method. The theme can turn them off or make them errors. A theme without the rules of the method does not get their warnings.
- A kit can write its own rule with the new hook `repository`. The hook gets the files, the modules, the videos and the imports of the repository (`RepositoryFacts`). `@beff/aula` exports the type of each part: `RepositoryFile`, `FileKind`, `RepositoryModule`, `RepositoryVideo` and `RepositoryImport`. `matchesGlob(pattern, path)` of `@beff/aula` compares a path with a glob pattern.

```ts
export default m.mergeTheme(method, {
  rules: {
    "file-names": ["error", { names: { "**/": "kebab-case", "**": "snake_case" } }],
    "repository-import": "off",
  },
});
```
