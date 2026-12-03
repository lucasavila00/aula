import { expect, test } from "vitest";

import { downloadStep, readDownload } from "./download.ts";

/** A response whose body gives chunks of `chunks` bytes. */
const body = (chunks: number[]): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start: (controller) => {
        for (const size of chunks) controller.enqueue(new Uint8Array(size));
        controller.close();
      },
    }),
  );

test("the download step has the megabytes received and the total", () => {
  expect(downloadStep(12_400_000, 33_478_208)).toBe("downloading the narrator, 12 of 33 MB");
  expect(downloadStep(0, 300_000)).toBe("downloading the narrator, 0 of 1 MB");
});

test("a download posts a step for each new megabyte, and gives all the bytes", async () => {
  const steps: string[] = [];
  const bytes = await readDownload(body([500_000, 600_000, 1_000_000, 900_000]), 3_000_000, (step) => steps.push(step));
  expect(bytes.byteLength).toBe(3_000_000);
  expect(steps).toEqual([
    "downloading the narrator, 1 of 3 MB",
    "downloading the narrator, 2 of 3 MB",
    "downloading the narrator, 3 of 3 MB",
  ]);
});
