import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { assertSame, blur, fire, focus, mount, press } from "./dom";
import DownloadChart, { rankSeriesAt } from "../../src/components/DownloadChart.tsx";

const buildData = readFileSync("src/lib/build-data.ts", "utf8");

assert.match(buildData, /\.where\(monthlyDownloadsWindow\)/);

const ranked = rankSeriesAt(
  [
    { name: "missing", color: "", data: [{ month: "2026-01-01", downloads: 9 }] },
    { name: "zero", color: "", data: [{ month: "2026-02-01", downloads: 0 }] },
    { name: "top", color: "", data: [{ month: "2026-02-01", downloads: 5 }] },
  ],
  "2026-02-01"
);
assert.deepEqual(
  ranked.map(({ name, value }) => [name, value]),
  [
    ["top", 5],
    ["zero", 0],
    ["missing", undefined],
  ]
);

const media = new window.EventTarget() as MediaQueryList;
Object.assign(media, { matches: false });
window.matchMedia = (query) => {
  assert.equal(query, "(max-width: 640px)");
  return media;
};
const setCompact = (matches: boolean) =>
  act(async () => {
    Object.assign(media, { matches });
    media.dispatchEvent(new window.Event("change"));
  });

const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}-01`);
const series = [
  {
    name: "react",
    color: "red",
    data: months.map((month, i) => ({ month, downloads: 1000 * (i + 1) })),
  },
  { name: "vue", color: "green", data: [{ month: months[11], downloads: 500 }] },
];
const { container, unmount } = await mount(createElement(DownloadChart, { series }));
const svg = container.querySelector("svg")!;
const plot = svg.querySelector("rect")!;
const tooltip = () => container.querySelector('[role="status"]');
const shownMonth = () => tooltip()?.firstElementChild?.textContent;
svg.getBoundingClientRect = () => ({ left: 100, width: 400 }) as DOMRect;
const clientX = (month: number) => {
  const [, , width] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  const left = Number(plot.getAttribute("x"));
  const x = left + (month / 11) * Number(plot.getAttribute("width"));
  return 100 + (x / width) * 400;
};
const touch = (type: string, month: number) =>
  fire(svg, type, { touches: [{ clientX: clientX(month) }] });

assert.equal(svg.getAttribute("viewBox"), "0 0 800 300");
assert.equal(svg.querySelectorAll("line").length, 5);
const desktopLabels = svg.querySelectorAll("text").length - 5;
await setCompact(true);
assert.equal(svg.getAttribute("viewBox"), "0 0 360 280");
assert.equal(svg.querySelectorAll("line").length, 3);
assert.ok(svg.querySelectorAll("text").length - 3 <= 3);
assert.ok(svg.querySelectorAll("text").length - 3 < desktopLabels);

const labelledBy = svg.getAttribute("aria-labelledby")!.split(" ");
assert.deepEqual(
  labelledBy.map((id) => document.getElementById(id)?.tagName.toLowerCase()),
  ["title", "desc"]
);
assert.equal(svg.getAttribute("role"), "img");
assert.equal(svg.getAttribute("aria-roledescription"), "line chart");
assert.equal(svg.getAttribute("tabindex"), "0");
assert.equal(svg.style.touchAction, "pan-y");

for (const compact of [true, false]) {
  await setCompact(compact);
  for (const type of ["touchstart", "touchmove"]) {
    const event = await touch(type, 3);
    assert.equal(event.defaultPrevented, false);
    assert.equal(shownMonth(), "Apr 2026");
    await touch(type, 40);
    assert.equal(shownMonth(), "Dec 2026");
    await touch(type, -40);
    assert.equal(shownMonth(), "Jan 2026");
  }
  await fire(svg, "touchend");
  assertSame(tooltip(), null);
  await touch("touchstart", 5);
  assert.equal(shownMonth(), "Jun 2026");
  await fire(svg, "touchcancel");
  assertSame(tooltip(), null);

  await fire(plot, "pointermove", { pointerType: "touch", clientX: clientX(5) });
  assertSame(tooltip(), null);
  await fire(plot, "pointermove", { pointerType: "mouse", clientX: clientX(5) });
  assert.equal(shownMonth(), "Jun 2026");
  await fire(plot, "mouseout", { relatedTarget: document.body });
  assertSame(tooltip(), null);
}

await focus(svg as unknown as HTMLElement);
assert.equal(shownMonth(), "Dec 2026");
assert.equal(svg.getAttribute("aria-describedby"), tooltip()?.id);
assert.match(tooltip()?.textContent ?? "", /react:12\.0Kvue:500/);
assert.equal((await press(svg, "ArrowRight")).defaultPrevented, true);
assert.equal(shownMonth(), "Dec 2026");
await press(svg, "ArrowLeft");
assert.equal(shownMonth(), "Nov 2026");
assert.match(tooltip()?.textContent ?? "", /react:11\.0Kvue:no data/);
await press(svg, "Home");
assert.equal(shownMonth(), "Jan 2026");
await press(svg, "ArrowLeft");
assert.equal(shownMonth(), "Jan 2026");
await press(svg, "End");
assert.equal(shownMonth(), "Dec 2026");
await press(svg, "Escape");
assertSame(tooltip(), null);
assert.equal(svg.hasAttribute("aria-describedby"), false);
await press(svg, "ArrowLeft");
await blur(svg as unknown as HTMLElement);
assertSame(tooltip(), null);

const matches = svg.matches.bind(svg);
svg.matches = (selector: string) => selector !== ":focus-visible" && matches(selector);
await focus(svg as unknown as HTMLElement);
assertSame(tooltip(), null);
await unmount();

const tooShort = [{ ...series[0], data: series[0].data.slice(0, 1) }];
const empty = await mount(createElement(DownloadChart, { series: tooShort }));
assert.equal(empty.container.innerHTML, "");
await empty.unmount();

const twins = await mount(
  createElement(
    "div",
    null,
    createElement(DownloadChart, { series }),
    createElement(DownloadChart, { series })
  )
);
const titles = [...twins.container.querySelectorAll("title")].map(({ id }) => id);
assert.equal(new Set(titles).size, 2);
await twins.unmount();
