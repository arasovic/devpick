import assert from "node:assert/strict";
import { createElement } from "react";
import type { SearchIndexItem } from "../../src/lib/types";
import {
  assertSame,
  blur,
  fire,
  focus,
  mount,
  press,
  scrolledIntoView,
  tracked,
  type,
  wait,
} from "./dom";
import SearchBar from "../../src/components/SearchBar.tsx";
import SearchCommand from "../../src/components/SearchCommand.tsx";

const DEBOUNCE_MS = 170;

const pkg = (name: string, url = `/pkg/${name}`): SearchIndexItem => ({
  type: "package",
  name,
  slug: name,
  url,
});
const items: SearchIndexItem[] = [
  pkg("react"),
  pkg("react-dom"),
  pkg("react-router"),
  pkg("zod"),
  pkg("evil", "//evil.invalid/pkg"),
  { type: "comparison", name: "react vs vue", slug: "react-vs-vue", url: "/react-vs-vue" },
];

let respond: () => Promise<unknown> = async () => items;
let requests = 0;
globalThis.fetch = (async () => {
  requests += 1;
  return { json: respond };
}) as unknown as typeof fetch;

const home = window.location.href;
const options = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('[role="option"]')];
const names = (root: ParentNode) =>
  options(root).map((option) => option.children[1].firstElementChild?.textContent);
const activeIndex = (root: ParentNode) =>
  options(root).findIndex((option) => option.getAttribute("aria-selected") === "true");
const takeTracked = () => tracked.splice(0);
const takeNavigation = () => {
  const { pathname } = window.location;
  window.history.replaceState(null, "", home);
  return pathname === "/" ? null : pathname;
};
const assertActive = (root: ParentNode, index: number) => {
  assert.equal(activeIndex(root), index);
  assert.equal(
    root.querySelector("input")?.getAttribute("aria-activedescendant") ?? undefined,
    options(root)[index]?.id
  );
};

async function mountBar() {
  const { container, unmount } = await mount(createElement(SearchBar));
  const input = container.querySelector("input")!;
  const search = async (value: string) => {
    await type(input, value);
    await wait(DEBOUNCE_MS);
  };
  return { container, unmount, input, search };
}

{
  const { container, unmount, input, search } = await mountBar();
  assert.equal(input.placeholder, "Search packages, categories, comparisons...");
  assert.equal(input.getAttribute("aria-expanded"), "false");
  assertSame(document.activeElement, document.body);

  await type(input, "react");
  assert.equal(options(container).length, 0);
  await wait(DEBOUNCE_MS);
  assert.deepEqual(names(container), ["react", "react-dom", "react-router", "react vs vue"]);
  assert.equal(input.getAttribute("aria-expanded"), "true");
  assert.equal(
    input.getAttribute("aria-controls"),
    container.querySelector('[role="listbox"]')?.id
  );
  assertActive(container, -1);

  scrolledIntoView.length = 0;
  await press(input, "ArrowDown");
  assertActive(container, 0);
  assertSame(scrolledIntoView.pop(), options(container)[0]);
  assert.equal(scrolledIntoView.length, 0);
  await press(input, "ArrowUp");
  assertActive(container, 3);
  await press(input, "ArrowDown");
  assertActive(container, 0);
  await fire(options(container)[2], "mouseover");
  assertActive(container, 0);
  await fire(options(container)[2], "mousemove");
  assertActive(container, 2);
  await press(input, "Enter");
  assert.equal(takeNavigation(), "/pkg/react-router");
  assert.deepEqual(takeTracked(), [
    ["search", { q: "react", results: 4, to: "/pkg/react-router" }],
  ]);

  await search("reac");
  assertActive(container, -1);
  await press(input, "Enter");
  assert.equal(takeNavigation(), "/pkg/react");
  takeTracked();

  await type(input, "zod");
  await press(input, "Enter");
  assert.equal(takeNavigation(), "/pkg/zod");
  await wait(DEBOUNCE_MS);
  takeTracked();

  await search("react");
  await press(input, "ArrowDown");
  await press(input, "Escape");
  assert.equal(options(container).length, 0);
  assert.equal(input.getAttribute("aria-expanded"), "false");
  assert.equal(input.value, "react");
  await press(input, "ArrowDown");
  await press(input, "Enter");
  assert.equal(takeNavigation(), null);
  await focus(input);
  assert.equal(options(container).length, 4);
  assertActive(container, -1);

  await fire(input, "mousedown", { button: 0 });
  assert.equal(options(container).length, 4);
  await fire(container, "mousedown", { button: 0 });
  assert.equal(options(container).length, 0);

  await search("react-dom");
  assert.ok(options(container).length > 0);
  await fire(options(container)[0], "mousedown", { button: 2 });
  assert.equal(takeNavigation(), null);
  const click = await fire(options(container)[0], "mousedown", { button: 0 });
  assert.equal(click.defaultPrevented, true);
  assert.equal(takeNavigation(), "/pkg/react-dom");
  takeTracked();

  await search("evil");
  await press(input, "Enter");
  await fire(options(container)[0], "mousedown", { button: 0 });
  assert.equal(window.location.href, home);
  assert.deepEqual(takeTracked(), []);

  await search("qjxkwv");
  assert.equal(options(container).length, 0);
  await type(input, "qjxkwvp");
  await blur(input);
  assert.deepEqual(takeTracked(), []);
  await wait(DEBOUNCE_MS);
  await focus(input);
  await blur(input);
  assert.deepEqual(takeTracked(), [["search_zero", { q: "qjxkwvp" }]]);

  await search("qjxkwvpb");
  assert.deepEqual(takeTracked(), []);
  await unmount();
  assert.deepEqual(takeTracked(), [["search_zero", { q: "qjxkwvpb" }]]);
}

{
  window.history.replaceState(null, "", "/?q=react%20vs%20vue");
  const { container, unmount, input } = await mountBar();
  await wait(0);
  assert.equal(input.value, "react vs vue");
  assertSame(document.activeElement, input);
  assert.deepEqual(names(container), ["react vs vue"]);
  await type(input, "");
  assert.equal(input.value, "");
  await wait(DEBOUNCE_MS);
  assert.equal(options(container).length, 0);
  await unmount();
  window.history.replaceState(null, "", home);
}

{
  respond = async () => {
    throw new Error("offline");
  };
  const { container, unmount } = await mountBar();
  assert.match(container.textContent ?? "", /Search unavailable/);
  await unmount();
  respond = async () => items;
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const status = () => dialog()?.querySelector('[role="status"]');
const paletteInput = () => dialog()!.querySelector("input")!;
const openPalette = async (init: Record<string, unknown> = { ctrlKey: true }) => {
  await press(window, "k", init);
  await wait(5);
};

{
  requests = 0;
  const { container, unmount } = await mount(createElement(SearchCommand));
  const trigger = container.querySelector("button")!;
  assert.equal(container.querySelector("kbd")?.textContent, "Ctrl K");
  assertSame(dialog(), null);
  assert.equal(requests, 0);

  await press(window, "k");
  assertSame(dialog(), null);
  document.body.style.overflow = "clip";
  await focus(trigger);
  await fire(trigger, "click");
  await wait(5);
  assert.equal(requests, 1);
  assert.equal(dialog()?.getAttribute("aria-modal"), "true");
  assertSame(document.activeElement, paletteInput());
  assert.equal(document.body.style.overflow, "hidden");
  assert.ok(status());
  assert.equal(status()?.textContent, "");
  assert.match(dialog()?.textContent ?? "", /Type a package/);

  await type(paletteInput(), "react");
  assert.deepEqual(names(dialog()!), ["react", "react-dom", "react-router", "react vs vue"]);
  assertActive(dialog()!, 0);
  assert.equal(
    paletteInput().getAttribute("aria-controls"),
    dialog()!.querySelector('[role="listbox"]')?.id
  );
  scrolledIntoView.length = 0;
  await press(paletteInput(), "ArrowUp");
  assertActive(dialog()!, 3);
  assertSame(scrolledIntoView.pop(), options(dialog()!)[3]);
  assert.equal(scrolledIntoView.length, 0);
  await press(paletteInput(), "ArrowDown");
  assertActive(dialog()!, 0);
  await fire(options(dialog()!)[1], "mouseover");
  assertActive(dialog()!, 0);
  await fire(options(dialog()!)[1], "mousemove");
  assertActive(dialog()!, 1);
  await press(paletteInput(), "Enter");
  assert.equal(takeNavigation(), "/pkg/react-dom");
  assert.deepEqual(takeTracked(), [["search", { q: "react", results: 4, to: "/pkg/react-dom" }]]);

  await type(paletteInput(), "reac");
  assertActive(dialog()!, 0);
  await fire(options(dialog()!)[2], "mousedown", { button: 2 });
  assert.equal(takeNavigation(), null);
  await fire(options(dialog()!)[2], "mousedown", { button: 0 });
  assert.equal(takeNavigation(), "/pkg/react-router");
  takeTracked();

  await type(paletteInput(), "evil");
  await press(paletteInput(), "Enter");
  assert.equal(window.location.href, home);
  assert.deepEqual(takeTracked(), []);

  const close = dialog()!.querySelector("button")!;
  await focus(close);
  assert.equal((await press(close, "Tab")).defaultPrevented, true);
  assertSame(document.activeElement, paletteInput());
  assert.equal((await press(paletteInput(), "Tab")).defaultPrevented, false);
  await press(paletteInput(), "Tab", { shiftKey: true });
  assertSame(document.activeElement, close);
  await focus(trigger);
  await press(trigger, "Tab");
  assertSame(document.activeElement, paletteInput());

  const announcer = status();
  await type(paletteInput(), "qjxkwvpb");
  assertSame(status(), announcer);
  assert.equal(status()?.textContent, "No results");
  assert.equal(options(dialog()!).length, 0);
  await press(paletteInput(), "Enter");
  assert.equal(takeNavigation(), null);
  assert.deepEqual(takeTracked(), []);
  await press(paletteInput(), "Escape");
  assertSame(dialog(), null);
  assert.deepEqual(takeTracked(), [["search_zero", { q: "qjxkwvpb" }]]);
  assertSame(document.activeElement, trigger);
  assert.equal(document.body.style.overflow, "clip");
  document.body.style.overflow = "";

  await openPalette({ metaKey: true });
  assert.equal(requests, 1);
  assert.equal(paletteInput().value, "");
  assert.equal(options(dialog()!).length, 0);
  await type(paletteInput(), "zod");
  const inside = await fire(dialog()!.firstElementChild!, "mousedown", { button: 0 });
  assert.equal(inside.defaultPrevented, false);
  assert.ok(dialog());
  const backdrop = await fire(dialog()!, "mousedown", { button: 0 });
  assert.equal(backdrop.defaultPrevented, true);
  assertSame(dialog(), null);
  assertSame(document.activeElement, trigger);

  await openPalette();
  await type(paletteInput(), "qjxk");
  await unmount();
  assert.deepEqual(takeTracked(), [["search_zero", { q: "qjxk" }]]);
}

{
  respond = async () => {
    throw new Error("offline");
  };
  const { container, unmount } = await mount(createElement(SearchCommand, { showTrigger: false }));
  assertSame(container.querySelector("button"), null);
  await openPalette();
  assert.equal(status()?.textContent, "Search unavailable");
  await press(paletteInput(), "Escape");
  respond = async () => items;
  await openPalette();
  await type(paletteInput(), "zod");
  assert.deepEqual(names(dialog()!), ["zod"]);
  assert.equal(status()?.textContent, "");
  await unmount();
}
