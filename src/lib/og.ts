import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fontsDir = join(process.cwd(), "src/assets/fonts");

const manropeBold = readFileSync(join(fontsDir, "Manrope-Bold.ttf"));
const jetbrainsMonoBold = readFileSync(join(fontsDir, "JetBrainsMono-Bold.ttf"));

const WIDTH = 1200;
const HEIGHT = 630;

export async function renderOgImage(element: React.ReactNode): Promise<Buffer> {
  const svg = await satori(element, {
    width: WIDTH,
    height: HEIGHT,
    fonts: [
      { name: "Manrope", data: manropeBold, weight: 700, style: "normal" },
      { name: "JetBrains Mono", data: jetbrainsMonoBold, weight: 700, style: "normal" },
    ],
  });

  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: WIDTH },
  });

  return resvg.render().asPng();
}

export function ogResponse(png: Buffer): Response {
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
