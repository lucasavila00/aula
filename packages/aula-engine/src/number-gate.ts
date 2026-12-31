// The check of each number that enters the engine. WebAssembly takes NaN and infinity with no error, and changes a
// number to a whole number when it asks for one (-1 is 4294967295, 2.5 is 2). The object then has a wrong place and
// nothing says why. So a wrong number is an error here, in one place, before the call. The table comes from
// engine.wit: scripts/number-arguments.ts.

/** The numbers in a value for the engine. */
export type NumberShape =
  | "number"
  | "point"
  | "whole"
  | { readonly option: NumberShape }
  | { readonly list: NumberShape }
  | { readonly tuple: readonly (NumberShape | null | undefined)[] }
  /** The key of each field, the name that the author gives it, and its shape. */
  | { readonly record: readonly (readonly [key: string, name: string, shape: NumberShape])[] }
  | { readonly variant: Readonly<Record<string, NumberShape>> };

/** A function of the engine: the call of the author, and the arguments with numbers. `{0}` in a name is the value of
 * the argument 0. */
export interface NumberCall {
  readonly call: string;
  readonly args: readonly (readonly [at: number, name: string, shape: NumberShape])[];
  /** The argument that is the place of the author's call, when the function has one: the engine then gets the call
   * after the line of the author ran. */
  readonly place?: number | null | undefined;
}

/** A wrong number: its place in the argument, and the end of the message. */
interface Wrong {
  readonly at: string;
  readonly message: string;
}

/** The largest number of 32 bits. */
const LARGEST = 2 ** 32 - 1;

const inside = (outer: string, inner: string): string =>
  outer === "" || inner === "" || inner.startsWith("[") ? outer + inner : `${outer}.${inner}`;

const given = (value: unknown): string =>
  typeof value === "number"
    ? `the number ${String(value)}`
    : typeof value === "string"
      ? `the string ${JSON.stringify(value)}`
      : String(value);

/** Finds the first wrong number of a value. */
type Find = (value: unknown) => Wrong | null | undefined;

const under = (at: string, wrong: Wrong): Wrong => ({ at: inside(at, wrong.at), message: wrong.message });

const findNumber: Find = (value) =>
  Number.isFinite(value) ? undefined : { at: "", message: `must be a finite number; got ${given(value)}` };

const findPoint: Find = (value) => {
  const list = Array.isArray(value);
  if (list && Number.isFinite(value[0]) && Number.isFinite(value[1])) return undefined;
  const got = list ? `[${value.map(String).join(", ")}]` : given(value);
  return { at: "", message: `must be a point [x, y] of two finite numbers; got ${got}` };
};

const findWhole: Find = (value) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= LARGEST
    ? undefined
    : { at: "", message: `must be a whole number from 0 to ${String(LARGEST)}; got ${given(value)}` };

/** True for a value with parts. For a wrong type that is no number, the engine says it. */
const hasParts = (value: unknown): value is object => typeof value === "object" && value != null;

/** The function that finds the first wrong number of a value of `shape`. A video makes thousands of calls: the shape
 * is read here one time for each function of the engine, and not at each call. */
function finder(shape: NumberShape): Find {
  if (shape === "number") return findNumber;
  if (shape === "point") return findPoint;
  if (shape === "whole") return findWhole;
  if ("option" in shape) {
    const find = finder(shape.option);
    return (value) => (value == null ? undefined : find(value));
  }
  if ("list" in shape) {
    const find = finder(shape.list);
    return (value) => {
      // These have only whole numbers, and the bytes of a photo are millions of them.
      if (!hasParts(value) || value instanceof Uint8Array || value instanceof Uint32Array) return undefined;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the interface of the engine has a list here
      const list = value as ArrayLike<unknown>;
      for (let i = 0; i < list.length; i++) {
        const wrong = find(list[i]);
        if (wrong != null) return under(`[${String(i)}]`, wrong);
      }
      return undefined;
    };
  }
  if ("variant" in shape) {
    const finds = new Map(Object.entries(shape.variant).map(([tag, of]) => [tag, finder(of)]));
    return (value) => {
      if (!hasParts(value)) return undefined;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the interface of the engine has a variant here
      const { tag, val } = value as Readonly<Record<string, unknown>>;
      return finds.get(String(tag))?.(val);
    };
  }
  const parts =
    "tuple" in shape
      ? shape.tuple.flatMap((of, i) =>
          of == null ? [] : [{ key: String(i), name: `[${String(i)}]`, find: finder(of) }],
        )
      : shape.record.map(([key, name, of]) => ({ key, name, find: finder(of) }));
  return (value) => {
    if (!hasParts(value)) return undefined;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the interface of the engine has an object here
    const fields = value as Readonly<Record<string, unknown>>;
    for (const { key, name, find } of parts) {
      const wrong = find(fields[key]);
      if (wrong != null) return under(name, wrong);
    }
    return undefined;
  };
}

/** The check of the arguments of `call`. It gives the message of the first wrong number: "Circle: radius must be a
 * finite number; got the number NaN". Undefined when each number is right. */
export function numberCheck(call: NumberCall): (args: readonly unknown[]) => string | null | undefined {
  const finds = call.args.map(([at, name, shape]) => ({ at, name, find: finder(shape) }));
  return (args) => {
    for (const { at, name, find } of finds) {
      const wrong = find(args[at]);
      if (wrong == null) continue;
      const text = (template: string): string =>
        template.replaceAll(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)]));
      return `${text(call.call)}: ${inside(text(name), wrong.at)} ${wrong.message}`;
    }
    return undefined;
  };
}
