import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fontsDir = join(process.cwd(), "src/assets/fonts");

const sansMedium = readFileSync(join(fontsDir, "Recursive-SansMedium.ttf"));
const sansBold = readFileSync(join(fontsDir, "Recursive-SansBold.ttf"));
const monoMedium = readFileSync(join(fontsDir, "Recursive-MonoMedium.ttf"));
const monoBold = readFileSync(join(fontsDir, "Recursive-MonoBold.ttf"));
const casualItalic = readFileSync(join(fontsDir, "Recursive-CasualItalic.ttf"));

const WIDTH = 1200;
const HEIGHT = 630;

export async function renderOgImage(element: React.ReactNode): Promise<Buffer> {
  const svg = await satori(element, {
    width: WIDTH,
    height: HEIGHT,
    fonts: [
      { name: "Recursive Sans", data: sansMedium, weight: 500, style: "normal" },
      { name: "Recursive Sans", data: sansBold, weight: 700, style: "normal" },
      // Loaded for backward compat; no template uses italic since 2026-05-03 D1 (decision engine scarlet color-only). Safe to remove if 6+ months pass with no italic usage.
      { name: "Recursive Sans", data: casualItalic, weight: 500, style: "italic" },
      { name: "Recursive Mono", data: monoMedium, weight: 500, style: "normal" },
      { name: "Recursive Mono", data: monoBold, weight: 700, style: "normal" },
    ],
  });

  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: WIDTH },
  });

  return resvg.render().asPng();
}
