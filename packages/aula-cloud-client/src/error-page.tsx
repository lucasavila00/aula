// The page of an error answer of the server: the HTTP status, why, and the ways to go on.
import type { Capabilities } from "@beff/diy";
import { Text } from "@cloudflare/kumo";
import { fill } from "aula-ui/ui-catalog";

import type { CloudShellCapability } from "./capabilities.ts";
import type { ErrorProps } from "./generated/contract.ts";
import { PageButton } from "./page-button.tsx";
import { textOfRefusal } from "./refusals.ts";
import { Shell } from "./shell.tsx";
import { cloudStrings } from "./ui-catalog/index.ts";

/** The ways to go on are the page that the person came from, and `/`. */
export function ErrorPage({
  capabilities,
  bar,
  head,
  status,
  refusal,
  back,
}: ErrorProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const strings = cloudStrings(bar.language);
  const title = fill(strings.error.title, { status });
  return (
    <Shell capabilities={capabilities} bar={bar} head={head} title={title}>
      <Text variant="heading" size="lg" as="h1">
        {title}
      </Text>
      <p className="text-lg leading-6 text-kumo-subtle">{textOfRefusal(strings, refusal)}</p>
      <div className="flex gap-2">
        {back != null && (
          <PageButton capabilities={capabilities} variant="primary" href={back}>
            {strings.error.back}
          </PageButton>
        )}
        <PageButton capabilities={capabilities} variant={back == null ? "primary" : "secondary"} to="/">
          {strings.error.home}
        </PageButton>
      </div>
    </Shell>
  );
}
