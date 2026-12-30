---
"@beff/aula-cli": minor
---

aula-cloud: an install admin changes the limits and the other settings on a page of the web app: **Install Admin Panel** in the menu of the profile. The servers use a change in one minute at most, with no restart. The config file names the install admins. An organization admin is not an install admin.

After the update:

| File | Change |
| --- | --- |
| `aula-cloud-bff.jsonc` | Add `installAdmins`, a list with your email: `"installAdmins": ["maria@example.com"]`. |
| `aula-cloud-bff.jsonc` | Remove `seedOrg`, `autoJoinOrg`, `canCreateOrgs`, `agentSetups` and `limits`. |
| `aula-cloud-git-build.jsonc` | Remove `appUrl`, `videoLanguage`, `s3`, `limits.maxProjectMediaMegabytes` and `limits.maxFileMegabytes`. |

Then open **Install Admin Panel** in the menu of your profile. Its page **Settings** starts with the values of the example files, and nobody can make an organization. If your install had other values, set them there.
