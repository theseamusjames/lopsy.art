/**
 * What the films recorded from the app share (demo-reel.record.ts,
 * reddit-ad.record.ts): a drawn pointer, the hand-like moves that steer
 * it, Chromium's screencast of the page, and ffmpeg.
 */
import type { CDPSession, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The pointer the films draw: white with a dark edge, 22 CSS pixels. */
export const POINTER_SVG =
  '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2l15 8.2-6.4 1.7L8.9 18z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';

/**
 * A script for `addInitScript` that draws the pointer (headless Chromium
 * draws none) and moves it with the page's own `pointermove`s. It is put
 * outside the app's root, so a camera move on the root does not move it.
 * `pointermove`, not `mousemove`: a control that cancels its pointerdown
 * gets no mousemove while it is held. While `window.__reelPointerMap` is
 * set (a drag steered through the camera), the pointer is drawn where the
 * drag shows rather than where the mouse is.
 */
export function drawnPointerScript(): string {
  return `(() => {
  const build = () => {
    if (document.getElementById('reel-pointer')) return;
    const style = document.createElement('style');
    style.textContent = '#reel-pointer { position: fixed; left: 0; top: 0; width: 22px; height: 22px; z-index: 2147483647; pointer-events: none; transform: translate(-100px, -100px); }';
    document.documentElement.appendChild(style);
    const pointer = document.createElement('div');
    pointer.id = 'reel-pointer';
    pointer.innerHTML = ${JSON.stringify(POINTER_SVG)};
    document.documentElement.appendChild(pointer);
    document.addEventListener('pointermove', (e) => {
      const map = window.__reelPointerMap;
      const x = map ? map.origin + (e.clientX - map.origin) * map.scale : e.clientX;
      pointer.style.transform = 'translate(' + (x - 3) + 'px,' + (e.clientY - 2) + 'px)';
    }, true);
  };
  if (document.documentElement) build();
  document.addEventListener('DOMContentLoaded', build);
})();`;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Moves the pointer there the way a hand does: eased in and out, over `ms`. */
export async function glide(page: Page, from: Point, to: Point, ms: number): Promise<void> {
  const steps = Math.max(2, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    await page.mouse.move(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
    await page.waitForTimeout(16);
  }
}

/**
 * Takes the pointer out of the picture. Moving the mouse out of the window is not enough: the page is
 * told nothing about a mouse outside it, so the drawn pointer would stay where it last was.
 */
export async function pointerAway(page: Page): Promise<void> {
  await page.mouse.move(-50, -50);
  await page.evaluate(() => {
    const pointer = document.getElementById('reel-pointer');
    if (pointer) pointer.style.transform = 'translate(-100px, -100px)';
  });
}

export function ffmpeg(args: readonly string[]): void {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
}

/** A frame Chromium drew, written to a file, and when it was drawn (seconds). */
export interface ScreenFrame {
  readonly file: string;
  readonly at: number;
}

/**
 * Starts capturing what the page draws, as JPEGs in `dir`; `stop` ends it
 * and gives the frames in order. Chromium sends frames at the window's CSS
 * size unless `maxWidth` and `maxHeight` ask for more: pass the window's
 * device pixels to keep a page drawn at a device scale of 2 sharp. A frame
 * comes only when the page draws something new, so a still page gives
 * few: each frame is shown until the next one's time.
 */
export interface Screencast {
  /** Ends the capture: the frames, in order. */
  readonly stop: () => Promise<ScreenFrame[]>;
  /** How many frames have come so far. */
  readonly count: () => number;
  /** When the last frame came (`Date.now()`), 0 before the first: the page has drawn nothing new since. */
  readonly lastFrameAt: () => number;
}

export async function startScreencast(
  page: Page,
  dir: string,
  options: { readonly quality?: number; readonly maxWidth?: number; readonly maxHeight?: number } = {},
): Promise<Screencast> {
  const client: CDPSession = await page.context().newCDPSession(page);
  const frames: ScreenFrame[] = [];
  let last = 0;
  client.on('Page.screencastFrame', (event) => {
    const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
    writeFileSync(join(dir, file), Buffer.from(event.data, 'base64'));
    frames.push({ file, at: event.metadata.timestamp ?? Date.now() / 1000 });
    last = Date.now();
    void client.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
  });
  await client.send('Page.startScreencast', {
    format: 'jpeg',
    quality: options.quality ?? 94,
    everyNthFrame: 1,
    ...(options.maxWidth ? { maxWidth: options.maxWidth } : {}),
    ...(options.maxHeight ? { maxHeight: options.maxHeight } : {}),
  });
  return {
    count: () => frames.length,
    lastFrameAt: () => last,
    stop: async () => {
      await client.send('Page.stopScreencast');
      await client.detach();
      return frames;
    },
  };
}
