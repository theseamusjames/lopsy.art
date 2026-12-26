/**
 * What the recipes are written with: a seeded random, noise whose edges
 * meet, and PNG files. No dependencies, and the same bytes every time.
 */
import { deflateSync, inflateSync } from 'node:zlib';

export const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const mix = (a, b, t) => a + (b - a) * t;
/** 0 below `from`, 1 above `to`, smooth between. */
export function smoothstep(from, to, v) {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** Numbers from 0 to 1, the same ones for the same seed. */
export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/**
 * Smooth noise from 0 to 1 of `across` by `down` bumps to a tile. `x` and `y`
 * are shares of the tile, and the tile's edges meet. Different numbers for the
 * two directions make fibres and weaves.
 */
export function noise(x, y, across, down = across, seed = 1) {
  const cx = x * across;
  const cy = y * down;
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const at = (i, j) => hash((((x0 + i) % across) + across) % across, (((y0 + j) % down) + down) % down, seed);
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const u = ease(cx - x0);
  const v = ease(cy - y0);
  return mix(mix(at(0, 0), at(1, 0), u), mix(at(0, 1), at(1, 1), u), v);
}

/**
 * As `noise`, but of slopes rather than heights, about 0 to 1 and mostly near
 * the middle. Use it where the bumps are a few texels wide and seen: those of
 * `noise` line up with the picture's sides, and look like small squares.
 */
export function grain(x, y, across, down = across, seed = 1) {
  const cx = x * across;
  const cy = y * down;
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const slope = (i, j) => {
    const turn = hash((((x0 + i) % across) + across) % across, (((y0 + j) % down) + down) % down, seed) * 2 * Math.PI;
    return Math.cos(turn) * (cx - x0 - i) + Math.sin(turn) * (cy - y0 - j);
  };
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const u = ease(cx - x0);
  return 0.5 + 0.7 * mix(mix(slope(0, 0), slope(1, 0), u), mix(slope(0, 1), slope(1, 1), u), ease(cy - y0));
}

/** `octaves` of noise, each twice as fine and `gain` as strong; 0 to 1. */
export function fractal(x, y, bumps, octaves, seed = 1, gain = 0.5) {
  let sum = 0;
  let total = 0;
  for (let i = 0, share = 1; i < octaves; i++, share *= gain) {
    sum += share * noise(x, y, bumps << i, bumps << i, seed + i * 101);
    total += share;
  }
  return sum / total;
}

/**
 * Values stretched so that `low` and `high` (shares of the texels) land on 0
 * and 1: how light or dark a texture is then does not depend on the noise.
 */
export function levelled(values, low = 0.01, high = 0.99) {
  const sorted = Float64Array.from(values).sort();
  const min = sorted[Math.floor(low * (sorted.length - 1))];
  const max = sorted[Math.floor(high * (sorted.length - 1))];
  return values.map((v) => clamp((v - min) / (max - min || 1)));
}

/** `value(x, y)` for the middle of each texel, as shares of the picture. */
export function drawn(width, height, value) {
  const out = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[y * width + x] = value((x + 0.5) / width, (y + 0.5) / height);
  }
  return out;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function chunk(type, body) {
  const data = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  data.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 8);
  return out;
}

/** A PNG of 8-bit texels, `channels` 1 (grey) or 3 (RGB). */
export function toPng(width, height, texels, channels) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, channels === 1 ? 0 : 2, 0, 0, 0], 8);
  const row = width * channels;
  const lines = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) lines.set(texels.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(lines, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The texels of a grey PNG `toPng` wrote. */
export function fromPng(png) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const parts = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const lines = inflateSync(Buffer.concat(parts));
  const texels = Buffer.alloc(width * height);
  for (let y = 0; y < height; y++) lines.copy(texels, y * width, y * (width + 1) + 1, (y + 1) * (width + 1));
  return { width, height, texels };
}
