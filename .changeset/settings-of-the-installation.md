---
"@beff/aula-cli": minor
---

aula-cloud: an admin of the installation changes the limits and the other settings on a page of the web app, **Installation settings**. The servers use a change in one minute at most, with no restart. The first admin of the installation is in the config file, and an admin can add others on the same page. An admin of an organization is not an admin of the installation.

After the update:

| File | Change |
| --- | --- |
| `aula-cloud-bff.jsonc` | Add `seedOrg` if it is not there: it is now required. In it, write `orgAdminEmail` in place of `adminEmail`, and add `installationAdminEmail`. |
| `aula-cloud-bff.jsonc` | Remove `autoJoinOrg`, `canCreateOrgs`, `agentSetups` and `limits`. |
| `aula-cloud-git-build.jsonc` | Remove `appUrl`, `videoLanguage`, `s3`, `limits.maxProjectMediaMegabytes` and `limits.maxFileMegabytes`. |

If your install had no `seedOrg`, write the address of the organization that it has now. Another address makes a second, empty organization. The person of `orgAdminEmail` becomes a member of the organization at their next sign-in.

Then open **Installation settings** in the menu of your profile. It starts with the values of the example files, nobody joins an organization at the sign-in, and only the server makes organizations. If your install had other values, set them there.
