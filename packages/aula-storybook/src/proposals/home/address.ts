// The address of a project: the made-up install of the mock, and the last part that a name gives.

/** The address of the install, as a person writes it. */
export const INSTALL = "videos.example.com";

/** The last part of the address while a person types it: lowercase letters and digits with no
 * accent, joined by `-`. */
export const typedSlug = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 63);

/** The last part of the address that the name `name` gives, as `idOf` of the app makes it. */
export const slugOf = (name: string): string => typedSlug(name).replace(/-$/, "");
