import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length, false);
  const typeBytes = new TextEncoder().encode(type);
  const crcInput = new Uint8Array(typeBytes.length + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, typeBytes.length);
  const crcBytes = new Uint8Array(4);
  new DataView(crcBytes.buffer).setUint32(0, crc32(crcInput), false);

  const out = new Uint8Array(4 + typeBytes.length + data.length + 4);
  out.set(len, 0);
  out.set(typeBytes, 4);
  out.set(data, 8);
  out.set(crcBytes, 8 + data.length);
  return out;
}

function renderIconPng(size: number): Uint8Array {
  const raw = new Uint8Array(size * (size * 4 + 1));
  const radius = size * 0.24;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter None

    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(radius - x, 0, x - (size - 1 - radius));
      const dy = Math.max(radius - y, 0, y - (size - 1 - radius));
      const dist = Math.hypot(dx, dy);
      const inSquare = dist <= radius + 0.5;
      if (!inSquare) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Rich emerald-to-teal gradient background (WeChat green inspired)
      const t = (x + y) / (size * 2);
      let r = Math.round(7 + t * 14);
      let g = Math.round(193 - t * 48);
      let b = Math.round(96 + t * 52);

      // Draw crisp white waveform / music bars in center
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const bars = [
        { cx: 0.28, h: 0.22 },
        { cx: 0.42, h: 0.44 },
        { cx: 0.58, h: 0.34 },
        { cx: 0.72, h: 0.50 },
      ];
      const barWidth = 0.085;
      const inBar = bars.some(
        (bar) => Math.abs(nx - bar.cx) <= barWidth / 2 && Math.abs(ny - 0.5) <= bar.h / 2,
      );

      if (inBar) {
        r = 255;
        g = 255;
        b = 255;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, size, false);
  dv.setUint32(4, size, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = pngChunk("IHDR", ihdr);
  const idatChunk = pngChunk("IDAT", new Uint8Array(deflateSync(raw)));
  const iendChunk = pngChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(
    signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let offset = 0;
  for (const part of [signature, ihdrChunk, idatChunk, iendChunk]) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const iconsDir = resolve(import.meta.dir, "..", "public", "icons");
mkdirSync(iconsDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(resolve(iconsDir, `icon-${size}.png`), renderIconPng(size));
}
console.log("[extension] Generated icons in public/icons/");
