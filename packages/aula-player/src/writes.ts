// The one way that the page writes the DOM of the player on each animation frame (#837). A write
// costs work after the frame, even when the value is the same: the browser does the style, the
// layout and the paint of the page again, and its compositor draws the window again. So the page
// keeps the last value of each element and property that it wrote, and writes only a new value.
// On a frame where nothing that shows changes, the page does not touch the DOM.
//
// A property that this module writes must have no other writer: a write from other code makes the
// kept value wrong, and the next write of the same value does not occur.

type Last = WeakMap<Element, Map<string, string | boolean | null | undefined>>;

export class Writes {
  /** The last value written to each element, by the name of its attribute, `.text` or `.hidden`. */
  private readonly last: Last = new WeakMap();
  /** The same for the inline style of each element, by the name of the property. */
  private readonly lastStyle: Last = new WeakMap();

  /** True, and the new value is kept, when `value` is not the last value of `key` on `element`. */
  private changed(last: Last, element: Element, key: string, value: string | boolean | null | undefined): boolean {
    let values = last.get(element);
    if (!values) {
      values = new Map();
      last.set(element, values);
    }
    if (values.has(key) && values.get(key) === value) return false;
    values.set(key, value);
    return true;
  }

  /** The text of `element`. */
  text(element: HTMLElement, text: string): void {
    if (this.changed(this.last, element, ".text", text) && element.textContent !== text) element.textContent = text;
  }

  /** The `hidden` of `element`. */
  hidden(element: HTMLElement, hidden: boolean): void {
    if (this.changed(this.last, element, ".hidden", hidden) && element.hidden !== hidden) element.hidden = hidden;
  }

  /** The attribute `name` of `element`; null removes it. */
  attribute(element: Element, name: string, value: string | null | undefined): void {
    if (!this.changed(this.last, element, name, value) || element.getAttribute(name) === value) return;
    if (value == null) element.removeAttribute(name);
    else element.setAttribute(name, value);
  }

  /** The inline style property `name` of `element` (for example "transform"). */
  style(element: HTMLElement, name: string, value: string): void {
    if (this.changed(this.lastStyle, element, name, value) && element.style.getPropertyValue(name) !== value)
      element.style.setProperty(name, value);
  }

  /** The value of the input `element`. The viewer changes it too, so the page compares it with the
   * value that the input has now, not with the last value that it wrote. */
  value(element: HTMLInputElement, value: string): void {
    if (element.value !== value) element.value = value;
  }
}
