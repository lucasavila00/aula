// The versions of the workspace's modules, for `lonim web`'s reloads.
//
// Node never forgets a module it imported. To import an edited module again, its URL must be
// new: cli.ts's resolve hook gives each workspace module (a relative import below the entry)
// the URL `<file>?lonim=<version>`. A change gives the changed files, and every module that
// imports them, a new version. The next import of the entry module then evaluates only those
// modules again; the others stay one instance, so an unchanged scene is the same object.

/** The import graph of the workspace's modules and their versions. Paths are absolute. */
export class Modules {
  private readonly versions = new Map<string, number>();
  /** child -> the modules that import it. */
  private readonly importers = new Map<string, Set<string>>();
  private readonly known = new Set<string>();

  /** The version of `file`: 0 until it changes. */
  version(file: string): number {
    this.known.add(file);
    return this.versions.get(file) ?? 0;
  }

  /** Records that `parent` imports `child`. */
  imports(parent: string, child: string): void {
    this.known.add(parent);
    this.known.add(child);
    const set = this.importers.get(child) ?? new Set();
    set.add(parent);
    this.importers.set(child, set);
  }

  /** Every module seen so far. */
  files(): string[] {
    return [...this.known];
  }

  /** Gives `files` (null: any file) and the modules that import them a new version; the
   * modules that changed. Files that no module imports change nothing. */
  change(files: Iterable<string> | null): Set<string> {
    const changed = new Set<string>();
    const visit = (file: string): void => {
      if (changed.has(file) || !this.known.has(file)) return;
      changed.add(file);
      this.versions.set(file, (this.versions.get(file) ?? 0) + 1);
      for (const parent of this.importers.get(file) ?? []) visit(parent);
    };
    for (const file of files ?? [...this.known]) visit(file);
    return changed;
  }
}
