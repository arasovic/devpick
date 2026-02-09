import sharp from "sharp";
import { writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = join(__dirname, "..", "public");

const svgPath = join(publicDir, "favicon.svg");

const sizes = [16, 32, 48, 180, 192, 512];

async function generate() {
  for (const size of sizes) {
    const png = await sharp(svgPath)
      .resize(size, size)
      .png()
      .toBuffer();

    if (size === 180) {
      writeFileSync(join(publicDir, "apple-touch-icon.png"), png);
    } else if (size === 192) {
      writeFileSync(join(publicDir, "icon-192.png"), png);
    } else if (size === 512) {
      writeFileSync(join(publicDir, "icon-512.png"), png);
    } else {
      writeFileSync(join(publicDir, `favicon-${size}x${size}.png`), png);
    }
  }

  const ico16 = await sharp(svgPath).resize(16, 16).png().toBuffer();
  const ico32 = await sharp(svgPath).resize(32, 32).png().toBuffer();
  const ico48 = await sharp(svgPath).resize(48, 48).png().toBuffer();

  const icoBuffer = createIco([
    { size: 16, data: ico16 },
    { size: 32, data: ico32 },
    { size: 48, data: ico48 },
  ]);
  writeFileSync(join(publicDir, "favicon.ico"), icoBuffer);

  console.log("Favicons generated successfully!");
}

function createIco(images) {
  const headerSize = 6;
  const dirEntrySize = 16;
  let offset = headerSize + dirEntrySize * images.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const dirEntries = [];
  const pngBuffers = [];

  for (const img of images) {
    const entry = Buffer.alloc(dirEntrySize);
    entry.writeUInt8(img.size < 256 ? img.size : 0, 0);
    entry.writeUInt8(img.size < 256 ? img.size : 0, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(img.data.length, 8);
    entry.writeUInt32LE(offset, 12);

    dirEntries.push(entry);
    pngBuffers.push(img.data);
    offset += img.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngBuffers]);
}

generate();
