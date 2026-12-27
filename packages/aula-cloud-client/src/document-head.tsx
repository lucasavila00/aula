// The title of the tab of the browser, and the description of a page for anyone, in the head of the document. The server writes the same two in the
// HTML (`html_head` of crates/aula-cloud-bff/src/pages/mod.rs), and this keeps them right from page to page.
import { Head } from "@inertiajs/react";

import type { PageHead } from "./generated/contract.ts";

export function DocumentHead({ head: { title, description } }: { readonly head: PageHead }) {
  return (
    <Head title={title}>
      {description != null && <meta head-key="description" name="description" content={description} />}
    </Head>
  );
}
