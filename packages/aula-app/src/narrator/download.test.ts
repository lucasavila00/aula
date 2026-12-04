import { expect, test } from "vitest";

import { readWithProgress } from "./download.ts";

/** A response that sends `chunks`, with `headers`. */
function sent(chunks: number[][], headers: Record<string, string>): Response {
  const stream = new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk));
      controller.close();
    },
  });
  return new Response(stream, { headers });
}

test("it gives the bytes and reports the bytes that arrived, of the length that the server said", async () => {
  const reports: [number, number | null][] = [];
  let clock = 0;
  const bytes = await readWithProgress(
    sent([[1, 2], [3], [4, 5, 6]], { "content-length": "6" }),
    (received, total) => reports.push([received, total]),
    () => (clock += 100),
  );
  expect([...bytes]).toEqual([1, 2, 3, 4, 5, 6]);
  expect(reports[0]).toEqual([0, 6]);
  expect(reports.at(-1)).toEqual([6, 6]);
  const arrived = reports.map(([received]) => received);
  expect(arrived).toEqual(arrived.toSorted((a, b) => a - b));
});

test("it reports at most once in the interval", async () => {
  const reports: number[] = [];
  const bytes = await readWithProgress(
    sent([[1], [2], [3], [4]], { "content-length": "4" }),
    (received) => reports.push(received),
    () => 0,
  );
  expect(bytes.length).toBe(4);
  expect(reports).toEqual([0, 4]);
});

test("the length is unknown without a content length, and with a content encoding", async () => {
  const none: (number | null)[] = [];
  await readWithProgress(
    sent([[1]], {}),
    (_, total) => none.push(total),
    () => 0,
  );
  expect(none.every((total) => total === null)).toBe(true);
  const gzip: (number | null)[] = [];
  await readWithProgress(
    sent([[1]], { "content-length": "1", "content-encoding": "gzip" }),
    (_, total) => gzip.push(total),
    () => 0,
  );
  expect(gzip.every((total) => total === null)).toBe(true);
});
