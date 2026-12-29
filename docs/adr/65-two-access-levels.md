# ADR 65: A person has one of two levels

| Level | What the person can do in an organization |
| --- | --- |
| `write` | All but the actions of an admin. A new person has this level. |
| `admin` | All. Only an admin archives a project, [reads an archived one](25-cloud-visibility.md#who-reads-an-archived-project), makes a project [public](25-cloud-visibility.md#a-public-project), sees the people of the organization, changes a level, and makes, lists and expires a [narration URL](#a-narration-url). |

- A level is for one [organization](77-organizations-own-the-projects.md): an admin of an organization is not an admin of another one. No level is above the organizations.
- A person who makes an organization is its admin. Nobody can take the level of its last admin.
- The setting `seedOrg.adminEmail` names one person who is always an admin of that organization, and nobody can change that.
- The issuer does not give the level: each company names its groups in another way.

## The check

- The level is read with each request, so a change works at the next one.
- A page that only an admin has, and its tab, have the tag **Admin**.
- An action that needs a right takes the proof of the check as a value.

## A narration URL

A narration URL is a secret URL, for the voices of the install on the computer of a person. Its use can cost money, so only an admin makes, lists or expires one. It answers [the two requests of a speech server](../contracts/speech-server.md#aula-cloud-is-a-speech-server), and nothing else: it opens no project and no video.

- **An agent makes and expires it**, with the MCP tools `make_narration_url`, `narration_urls` and `expire_narration_url`. The page **Narration URLs** only lists them.
- **Each person sees the tools in the list of tools.** The server checks the level at each call. The refusal says that no other way exists, so the agent stops.
- **It works for 1, 7 or 30 days**, or until an admin expires it. It never works again after that.
- **The URL shows one time.** The database has only the hash of its secret.
- **Nobody deletes one.** The list has the expired ones too.
- Only an admin sees in the activity that a URL was made or expired.

## Who a person is

A person is an account, with an id that never changes. The issuer and its subject together find the account. Only the table `people` has the email, and each sign-in writes it again. So a person keeps their level when their email changes.
