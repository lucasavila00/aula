// Typed JSON lines between the playlist check parent and a long-lived check worker.
// Data that aula writes in the same run is read as its type (AGENTS.md): each side parses with
// field checks, with no casts. A bad JSON line returns undefined (same idea as importUserModule).

/** A check job from the parent to a worker. */
export interface CheckJob {
  readonly kind: "check";
  readonly id: number;
  readonly cwd: string;
  readonly projectFolder: string;
  readonly json: boolean;
  readonly includeDrafts: boolean;
}

/** The parent asks a worker to exit. */
export interface ShutdownJob {
  readonly kind: "shutdown";
  readonly id: number;
}

/** One message from the parent. */
export type ParentMessage = CheckJob | ShutdownJob;

/** The worker is up and can take jobs. */
export interface ReadyMessage {
  readonly kind: "ready";
}

/** A finished check: stdout lines and the worker's RSS after the job. */
export interface ResultMessage {
  readonly kind: "result";
  readonly id: number;
  readonly ok: boolean;
  readonly lines: readonly string[];
  readonly rss: number;
}

/** A job failed inside the worker (the process still runs). */
export interface FailMessage {
  readonly kind: "fail";
  readonly id: number;
  readonly message: string;
  readonly rss: number;
}

/** One message from the worker. */
export type WorkerMessage = ReadyMessage | ResultMessage | FailMessage;

/** True when `value` is a plain object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A string field of `value`, or undefined. */
function stringField(value: Record<string, unknown>, key: string): string | undefined {
  const field = Reflect.get(value, key);
  return typeof field === "string" ? field : undefined;
}

/** A number field of `value`, or undefined. */
function numberField(value: Record<string, unknown>, key: string): number | undefined {
  const field = Reflect.get(value, key);
  return typeof field === "number" && Number.isFinite(field) ? field : undefined;
}

/** A boolean field of `value`, or undefined. */
function booleanField(value: Record<string, unknown>, key: string): boolean | undefined {
  const field = Reflect.get(value, key);
  return typeof field === "boolean" ? field : undefined;
}

/** The string lines of a JSON array field, or undefined. */
function stringLines(value: Record<string, unknown>, key: string): string[] | undefined {
  const field = Reflect.get(value, key);
  if (!Array.isArray(field)) return undefined;
  const lines: string[] = [];
  for (const item of field) {
    if (typeof item !== "string") return undefined;
    lines.push(item);
  }
  return lines;
}

/** The value of one JSON line, or undefined when the text is not JSON. */
function jsonLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/** Parses one parent → worker line. Returns undefined when the line is not a parent message. */
export function parseParentMessage(line: string): ParentMessage | undefined {
  const raw = jsonLine(line);
  if (!isObject(raw)) return undefined;
  const kind = stringField(raw, "kind");
  const id = numberField(raw, "id");
  if (id === undefined) return undefined;
  if (kind === "shutdown") return { kind, id };
  if (kind !== "check") return undefined;
  const cwd = stringField(raw, "cwd");
  const projectFolder = stringField(raw, "projectFolder");
  const json = booleanField(raw, "json");
  const includeDrafts = booleanField(raw, "includeDrafts");
  if (cwd === undefined || projectFolder === undefined || json === undefined || includeDrafts === undefined) {
    return undefined;
  }
  return { kind: "check", id, cwd, projectFolder, json, includeDrafts };
}

/** Parses one worker → parent line. Returns undefined when the line is not a worker message. */
export function parseWorkerMessage(line: string): WorkerMessage | undefined {
  const raw = jsonLine(line);
  if (!isObject(raw)) return undefined;
  const kind = stringField(raw, "kind");
  if (kind === "ready") return { kind: "ready" };
  const id = numberField(raw, "id");
  const rss = numberField(raw, "rss");
  if (id === undefined || rss === undefined) return undefined;
  if (kind === "fail") {
    const message = stringField(raw, "message");
    if (message === undefined) return undefined;
    return { kind: "fail", id, message, rss };
  }
  if (kind !== "result") return undefined;
  const ok = booleanField(raw, "ok");
  const lines = stringLines(raw, "lines");
  if (ok === undefined || lines === undefined) return undefined;
  return { kind: "result", id, ok, lines, rss };
}

/** One JSON line for a parent or worker message. */
export function encodeMessage(message: ParentMessage | WorkerMessage): string {
  return `${JSON.stringify(message)}\n`;
}
