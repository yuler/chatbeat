import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "..");
const masterSvgPath = resolve(repoRoot, "assets/brand/logo.svg");
const websiteBrandDir = resolve(repoRoot, "website/src/assets/brand");
const extensionIconsDir = resolve(repoRoot, "extension/public/icons");

function renderPngBuffer(svgPath: string, size: number): Buffer {
  try {
    return execFileSync(
      "rsvg-convert",
      ["-w", String(size), "-h", String(size), svgPath],
      { maxBuffer: 16 * 1024 * 1024 },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to rasterize ${svgPath} at ${size}px using rsvg-convert (install via 'brew install librsvg'): ${msg}`,
    );
  }
}

/**
 * Packs one or more PNG buffers into a standard multi-resolution ICO binary
 * (PNG-in-ICO format supported by all modern browsers and OSes).
 */
function buildIcoFromPngs(entries: Array<{ size: number; png: Buffer }>): Buffer {
  const headerSize = 6;
  const dirEntrySize = 16;
  const dataStart = headerSize + dirEntrySize * entries.length;
  const totalSize =
    dataStart + entries.reduce((sum, entry) => sum + entry.png.length, 0);

  const out = Buffer.alloc(totalSize);
  out.writeUInt16LE(0, 0); // Reserved
  out.writeUInt16LE(1, 2); // Type: 1 = ICO
  out.writeUInt16LE(entries.length, 4); // Image count

  let dataOffset = dataStart;
  entries.forEach((entry, index) => {
    const entryOffset = headerSize + index * dirEntrySize;
    const dim = entry.size >= 256 ? 0 : entry.size;
    out.writeUInt8(dim, entryOffset + 0); // Width
    out.writeUInt8(dim, entryOffset + 1); // Height
    out.writeUInt8(0, entryOffset + 2); // Color palette
    out.writeUInt8(0, entryOffset + 3); // Reserved
    out.writeUInt16LE(1, entryOffset + 4); // Color planes
    out.writeUInt16LE(32, entryOffset + 6); // Bits per pixel
    out.writeUInt32LE(entry.png.length, entryOffset + 8); // Image data size
    out.writeUInt32LE(dataOffset, entryOffset + 12); // Image data offset
    entry.png.copy(out, dataOffset);
    dataOffset += entry.png.length;
  });

  return out;
}

export function generateBrandAssets(): void {
  mkdirSync(websiteBrandDir, { recursive: true });
  mkdirSync(extensionIconsDir, { recursive: true });

  const png16 = renderPngBuffer(masterSvgPath, 16);
  const png32 = renderPngBuffer(masterSvgPath, 32);
  const png48 = renderPngBuffer(masterSvgPath, 48);
  const png128 = renderPngBuffer(masterSvgPath, 128);
  const png180 = renderPngBuffer(masterSvgPath, 180);

  // Website favicons & touch icon
  copyFileSync(masterSvgPath, resolve(websiteBrandDir, "favicon.svg"));
  writeFileSync(resolve(websiteBrandDir, "favicon-32x32.png"), png32);
  writeFileSync(resolve(websiteBrandDir, "apple-touch-icon.png"), png180);
  writeFileSync(
    resolve(websiteBrandDir, "favicon.ico"),
    buildIcoFromPngs([
      { size: 16, png: png16 },
      { size: 32, png: png32 },
    ]),
  );

  // Chrome extension icons
  writeFileSync(resolve(extensionIconsDir, "icon-16.png"), png16);
  writeFileSync(resolve(extensionIconsDir, "icon-32.png"), png32);
  writeFileSync(resolve(extensionIconsDir, "icon-48.png"), png48);
  writeFileSync(resolve(extensionIconsDir, "icon-128.png"), png128);

  console.log("[brand] Generated icons from assets/brand/logo.svg:");
  console.log("  - website/src/assets/brand/{favicon.svg,favicon.ico,favicon-32x32.png,apple-touch-icon.png}");
  console.log("  - extension/public/icons/icon-{16,32,48,128}.png");
}

if (import.meta.main) {
  generateBrandAssets();
}
