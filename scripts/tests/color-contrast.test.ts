import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("src/styles/global.css", "utf8");

function readColors(selector: string): Record<string, string> {
  const block = css.slice(css.indexOf(`\n${selector} {`)).split("\n}")[0];
  return Object.fromEntries(
    [...block.matchAll(/--color-([\w-]+): (#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]])
  );
}

const theme = readColors("@theme");
const dark = readColors(".dark");

const channels = (hex: string) =>
  [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
const tint = (base: string, overlay: string, alpha: number) =>
  channels(overlay).map((value, i) => value * alpha + channels(base)[i] * (1 - alpha));

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((value) => {
    const unit = value / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(text: string, surface: number[]): number {
  const [low, high] = [luminance(channels(text)), luminance(surface)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

const accents = ["amber", "scarlet", "go"];
const cases = [
  ...[...accents, "mute"].flatMap((name) =>
    [0, 0.05].map((alpha) => ({
      name: `${name} on lab + ${alpha} ink`,
      text: theme[name],
      surface: tint(theme.lab, theme.ink, alpha),
    }))
  ),
  ...accents.flatMap((name) =>
    [0, 0.05].map((alpha) => ({
      name: `dark ${name} on coal + ${alpha} bone`,
      text: dark[name],
      surface: tint(theme.coal, theme.bone, alpha),
    }))
  ),
  ...[0, 0.05, 0.1].map((alpha) => ({
    name: `mute-dark on coal + ${alpha} bone`,
    text: theme["mute-dark"],
    surface: tint(theme.coal, theme.bone, alpha),
  })),
];

for (const { name, text, surface } of cases) {
  const ratio = contrast(text, surface);
  assert.ok(ratio >= 4.5, `${name}: ${ratio.toFixed(2)}`);
}
