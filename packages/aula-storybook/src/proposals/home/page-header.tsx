// Level 1 of the home page: the title of the page, and its one primary button on the same line.
import { Button } from "@cloudflare/kumo";

export function PageHeader({
  title,
  action,
  onAction,
}: {
  readonly title: string;
  readonly action: string;
  readonly onAction: () => void;
}) {
  return (
    <header className="flex items-center justify-between gap-4">
      <h1 className="m-0 min-w-0 text-[32px] leading-10 font-bold tracking-tight text-kumo-default upto640:text-[28px]">
        {title}
      </h1>
      <Button variant="primary" size="lg" onClick={onAction}>
        {action}
      </Button>
    </header>
  );
}
