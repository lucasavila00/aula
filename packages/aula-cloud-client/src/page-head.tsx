// The title of the tab of the browser, and the description of a page for anyone, in the head of the document. The server writes the same two in the
// HTML (`html_head` of crates/aula-cloud-server/src/pages/mod.rs), and this keeps them right from page to page.
import { Head } from "@inertiajs/react";

import type { PageHead as PageHeadData } from "./generated/contract.ts";

export function PageHead({ head: { title, description } }: { readonly head: PageHeadData }) {
  return (
    <Head title={title}>
      {description != null && <meta head-key="description" name="description" content={description} />}
    </Head>
  );
}
