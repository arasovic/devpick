import sharp from "sharp";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

const svgBuffer = readFileSync("public/favicon.svg");

const sizes = [
  { name: "favicon-16x16.png", size: 16 },
  { name: "favicon-32x32.png", size: 32 },
  { name: "apple-touch-icon.png", size: 180 },
  { name: "android-chrome-192x192.png", size: 192 },
  { name: "android-chrome-512x512.png", size: 512 },
];

console.log("Generating favicons...");

for (const { name, size } of sizes) {
  await sharp(svgBuffer)
    .resize(size, size)
    .png()
    .toFile(join("public", name));
  console.log(`  ✓ ${name} (${size}x${size})`);
}

console.log("Done!");
