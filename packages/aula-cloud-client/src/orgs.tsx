// The page `/`: the organizations of a person. Each one is a section of about one screen: its name, and a row for each of its
// newest projects with the pictures of its videos (`ProjectRows`). The server decides how many.
import type { Capabilities } from "@beff/diy";
import { Button, Empty, LayerCard } from "@cloudflare/kumo";
import { InertiaLink } from "aula-inertia/react";
import { PageHeader } from "aula-ui/page-header";
import { useState } from "react";

import type { CloudInertiaCapability, CloudShellCapability } from "./capabilities.ts";
import { OrgFace } from "./face.tsx";
import type { OrgSection, OrgsProps } from "./generated/contract.ts";
import { CreateOrgDialog } from "./name-dialog.tsx";
import { PageButton } from "./page-button.tsx";
import { ProjectRows } from "./project.tsx";
import { Shell } from "./shell.tsx";

/** An organization: its name is the link of its page, and the name of a project is that of the page of the project. */
function Org({
  capabilities,
  org: { address: org, name, projects, projectCount },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: OrgSection;
}) {
  const page = { to: "/{org}", params: { org } } as const;
  return (
    <section aria-label={name} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <OrgFace name={name} address={org} />
          <h2 className="m-0 min-w-0 text-[24px] leading-8 font-bold tracking-tight wrap-anywhere upto640:text-[22px] upto640:leading-7">
            <InertiaLink
              capabilities={capabilities}
              {...page}
              className="text-kumo-default no-underline hover:underline"
            >
              {name}
            </InertiaLink>
          </h2>
        </div>
        {projectCount > projects.length && (
          <PageButton capabilities={capabilities} variant="secondary" {...page}>
            All {projectCount} projects
          </PageButton>
        )}
      </div>
      {projects.length === 0 ? (
        <Empty size="sm" title="No project yet" />
      ) : (
        <LayerCard>
          <ProjectRows capabilities={capabilities} org={org} projects={projects} />
        </LayerCard>
      )}
    </section>
  );
}

export function Orgs({
  capabilities,
  bar,
  head,
  app,
  canCreate,
  orgs,
}: OrgsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const [creating, setCreating] = useState(false);
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Your organizations" stacked>
        {canCreate && (
          <Button variant="primary" size="lg" onClick={() => setCreating(true)}>
            Create organization
          </Button>
        )}
      </PageHeader>
      {orgs.length === 0 ? (
        <Empty title="No organization yet" />
      ) : (
        <div className="flex flex-col gap-14 upto640:gap-10">
          {orgs.map((org) => (
            <Org key={org.address} capabilities={capabilities} org={org} />
          ))}
        </div>
      )}
      <CreateOrgDialog capabilities={capabilities} app={app} open={creating} onOpenChange={setCreating} />
    </Shell>
  );
}
