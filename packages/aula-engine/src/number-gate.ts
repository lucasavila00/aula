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
  | { readonly tuple: readonly (NumberShape | null)[] }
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

const under = (at: string, wrong: Wrong | undefined): Wrong | undefined =>
  wrong == null ? undefined : { at: inside(at, wrong.at), message: wrong.message };

/** The first wrong number of `value`. */
function wrongIn(shape: NumberShape, value: unknown): Wrong | undefined {
  if (shape === "number") {
    if (Number.isFinite(value)) return undefined;
    return { at: "", message: `must be a finite number; got ${given(value)}` };
  }
  if (shape === "point") {
    if (Array.isArray(value)) {
      if (Number.isFinite(value[0]) && Number.isFinite(value[1])) return undefined;
      return {
        at: "",
        message: `must be a point [x, y] of two finite numbers; got [${value.map(String).join(", ")}]`,
      };
    }
    return { at: "", message: `must be a point [x, y] of two finite numbers; got ${given(value)}` };
  }
  if (shape === "whole") {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= LARGEST) return undefined;
    return { at: "", message: `must be a whole number from 0 to ${String(LARGEST)}; got ${given(value)}` };
  }
  if ("option" in shape) return value == null ? undefined : wrongIn(shape.option, value);
  // A wrong type that is no number: the engine says it.
  if (typeof value !== "object" || value == null) return undefined;
  if ("list" in shape) {
    // Such a list has only whole numbers.
    if (value instanceof Uint32Array) return undefined;
    const list = value as ArrayLike<unknown>;
    for (let i = 0; i < list.length; i++) {
      const wrong = wrongIn(shape.list, list[i]);
      if (wrong != null) return under(`[${String(i)}]`, wrong);
    }
    return undefined;
  }
  if ("tuple" in shape) {
    const list = value as ArrayLike<unknown>;
    for (const [i, of] of shape.tuple.entries()) {
      const wrong = of == null ? undefined : wrongIn(of, list[i]);
      if (wrong != null) return under(`[${String(i)}]`, wrong);
    }
    return undefined;
  }
  const fields = value as Readonly<Record<string, unknown>>;
  if ("record" in shape) {
    for (const [key, name, of] of shape.record) {
      const wrong = wrongIn(of, fields[key]);
      if (wrong != null) return under(name, wrong);
    }
    return undefined;
  }
  const of = shape.variant[String(fields["tag"])];
  return of == null ? undefined : wrongIn(of, fields["val"]);
}

/** The message of the first wrong number of `args`, the arguments of `call`: "Circle: radius must be a finite
 * number; got the number NaN". Undefined when each number is right. */
export function wrongNumber(call: NumberCall, args: readonly unknown[]): string | undefined {
  for (const [i, name, shape] of call.args) {
    const wrong = wrongIn(shape, args[i]);
    if (wrong == null) continue;
    const text = (template: string): string =>
      template.replaceAll(/\{(\d+)\}/g, (_, at: string) => String(args[Number(at)]));
    return `${text(call.call)}: ${inside(text(name), wrong.at)} ${wrong.message}`;
  }
  return undefined;
}
