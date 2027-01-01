// The consent page of a sign-in of an MCP client.
import { Banner, Button, Text } from "@cloudflare/kumo";
import { fill } from "aula-ui/ui-catalog";

import { Filled } from "./filled.tsx";
import type { AuthorizeProps } from "./generated/contract.ts";
import { PAGE } from "./shell.tsx";
import { cloudStrings } from "./ui-catalog/index.ts";

/** Allow sends the browser to sign in at the issuer, then back to the client. The form is a plain post, not an Inertia visit: the
 * answer is a redirect out of the app. */
export function Authorize({ client, redirectHost, local, handle, language }: AuthorizeProps) {
  const { authorize } = cloudStrings(language);
  return (
    <main className={`${PAGE} mx-auto flex max-w-[560px] flex-col gap-4 px-10 py-16 upto640:p-4`}>
      <Text variant="heading" size="lg" as="h1">
        {client == null ? authorize.titleNoName : fill(authorize.title, { client })}
      </Text>
      <Text variant="secondary">
        {client != null && `${authorize.notChecked} `}
        <Filled text={authorize.whoGetsAccess} parts={{ host: <strong>{redirectHost}</strong> }} />
      </Text>
      {local && <Banner variant="alert" title={authorize.local} description={authorize.localMeans} />}
      <form method="post" action="/authorize" className="flex gap-2">
        <input type="hidden" name="handle" value={handle} />
        <Button type="submit" variant="primary" name="decision" value="allow">
          {authorize.allow}
        </Button>
        <Button type="submit" variant="secondary" name="decision" value="deny">
          {authorize.deny}
        </Button>
      </form>
    </main>
  );
}
