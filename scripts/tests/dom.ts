import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { act, type ReactElement } from "react";

const dom = new Window({
  url: "https://dp.arasmehmet.com/",
  settings: {
    navigation: { disableMainFrameNavigation: true, disableFallbackToSetURL: false },
    navigator: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)" },
  },
});

for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLIFrameElement"]) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === "window" ? dom : dom[name as "document"],
  });
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { hydrateRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");

export const scrolledIntoView: Element[] = [];
window.HTMLElement.prototype.scrollIntoView = function (options) {
  if (typeof options === "object" && options.block === "nearest") scrolledIntoView.push(this);
};

export const tracked: [string, Record<string, unknown> | undefined][] = [];
window.umami = {
  track: (name, props) => {
    tracked.push([name, props]);
    return undefined;
  },
};

export const assertSame = (actual: unknown, expected: unknown) =>
  assert.ok(actual === expected, `expected ${expected}, got ${actual}`);

export const wait = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

export async function mount(element: ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = renderToString(element);
  document.body.append(container);
  const root = await act(async () =>
    hydrateRoot(container, element, {
      onRecoverableError: (error) => {
        throw error;
      },
    })
  );
  const unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return { container, unmount };
}

export async function fire(
  target: EventTarget,
  type: string,
  init: Record<string, unknown> = {}
): Promise<Event> {
  const { bubbles = true, ...fields } = init;
  const event = new window.Event(type, { bubbles: bubbles as boolean, cancelable: true });
  for (const [name, value] of Object.entries(fields)) Object.defineProperty(event, name, { value });
  await act(async () => target.dispatchEvent(event));
  return event;
}

export const press = (target: EventTarget, key: string, init: Record<string, unknown> = {}) =>
  fire(target, "keydown", { key, ...init });

export async function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(
    input,
    value
  );
  await fire(input, "input");
}

export const focus = (element: HTMLElement) => act(async () => element.focus());
export const blur = (element: HTMLElement) => act(async () => element.blur());
