/**
 * Journal segments (spec 6.6): one gzipped JSON-lines file of consecutive
 * ops from one device, `<firstSeq>-<lastSeq>.jsonl.gz`. Segments are read
 * from storage any device can write to, so every line is validated and a
 * bad line is reported and skipped rather than trusted.
 */

import { gunzipText, gzipText } from './gzip';
import type { OpEnvelope } from './types';
import { OP_SCHEMA_VERSION, validateEnvelope } from './validate';
import { isRecord } from '../core/json';

const SEQ_DIGITS = 12;
const SEGMENT_PATTERN = /^(\d{12})-(\d{12})\.jsonl\.gz$/;

/** A decoded segment may not inflate past this. */
export const MAX_SEGMENT_BYTES = 64 * 1024 * 1024;
/**
 * A writer cuts segments at this much text or `MAX_OPS_PER_SEGMENT` ops,
 * whichever comes first: well under the reader's cap, and a size a phone
 * parses in tens of milliseconds.
 */
export const SEGMENT_TARGET_BYTES = 8 * 1024 * 1024;
/** Segments hold at most this many ops, so one huge import does not make one huge file. */
export const MAX_OPS_PER_SEGMENT = 10_000;
/** Lines longer than this are rejected without parsing. */
export const MAX_LINE_LENGTH = 256 * 1024;
/**
 * What one op's fields may take, as JSON: half a line, leaving the
 * envelope (IDs, stamp, step) ample room. A larger change is written as
 * several ops (`LibrarySession`'s `emit`); a preset's values must fit in it.
 */
export const OP_SIZE_BUDGET = MAX_LINE_LENGTH / 2;

export const SEGMENT_MIME_TYPE = 'application/gzip';

export function segmentName(firstSeq: number, lastSeq: number): string {
  return `${String(firstSeq).padStart(SEQ_DIGITS, '0')}-${String(lastSeq).padStart(SEQ_DIGITS, '0')}.jsonl.gz`;
}

export function parseSegmentName(name: string): { firstSeq: number; lastSeq: number } | null {
  const match = SEGMENT_PATTERN.exec(name);
  if (!match) return null;
  const firstSeq = Number(match[1]);
  const lastSeq = Number(match[2]);
  if (firstSeq < 1 || lastSeq < firstSeq) return null;
  return { firstSeq, lastSeq };
}

/** UTF-8 bytes of `text`, without encoding it. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      // A surrogate pair is one four-byte character.
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * The next segment's lines: ops from `from` on, as many as fit in
 * `SEGMENT_TARGET_BYTES` of text and `MAX_OPS_PER_SEGMENT` ops (at least
 * one), stopping before the first op `take` refuses.
 */
export function nextSegmentLines(
  ops: readonly OpEnvelope[],
  from: number,
  take: (op: OpEnvelope) => boolean = () => true,
): string[] {
  const lines: string[] = [];
  let bytes = 0;
  for (let i = from; i < ops.length && lines.length < MAX_OPS_PER_SEGMENT; i++) {
    const op = ops[i] as OpEnvelope;
    if (!take(op)) break;
    const line = JSON.stringify(op);
    const size = utf8Length(line) + 1;
    if (lines.length > 0 && bytes + size > SEGMENT_TARGET_BYTES) break;
    lines.push(line);
    bytes += size;
  }
  return lines;
}

/** Throws `EncodeLimitError` when the text is past what a reader inflates (MAX_SEGMENT_BYTES). */
export async function encodeSegmentLines(lines: readonly string[]): Promise<Blob> {
  return gzipText(lines.join('\n') + '\n', MAX_SEGMENT_BYTES);
}

export async function encodeSegment(ops: readonly OpEnvelope[]): Promise<Blob> {
  return encodeSegmentLines(ops.map((op) => JSON.stringify(op)));
}

export interface SegmentLineError {
  /** 1-based. */
  readonly line: number;
  readonly reason: string;
  /** The op was written by a newer app; it may be valid there. */
  readonly newer?: boolean;
}

export interface DecodedSegment {
  readonly ops: OpEnvelope[];
  readonly errors: SegmentLineError[];
}

export interface DecodeSegmentOptions {
  /** When set, ops from any other device are rejected (a segment lives in its device's folder). */
  readonly device?: string;
  /** When set, ops outside the seq range in the file name are rejected. */
  readonly range?: { readonly firstSeq: number; readonly lastSeq: number };
}

/**
 * Decodes a segment. Throws `DecodeError` when the file as a whole is
 * unreadable (not gzip, too large, not UTF-8); bad lines go to `errors`.
 */
export async function decodeSegment(blob: Blob, options: DecodeSegmentOptions = {}): Promise<DecodedSegment> {
  const text = await gunzipText(blob, MAX_SEGMENT_BYTES);
  const ops: OpEnvelope[] = [];
  const errors: SegmentLineError[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line.trim() === '') continue;
    const report = (reason: string) => errors.push({ line: i + 1, reason });
    if (line.length > MAX_LINE_LENGTH) {
      report('line is too long');
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      report('line is not JSON');
      continue;
    }
    if (isRecord(parsed) && typeof parsed.v === 'number' && parsed.v > OP_SCHEMA_VERSION) {
      errors.push({ line: i + 1, reason: `op schema ${parsed.v} is newer than this app reads`, newer: true });
      continue;
    }
    const env = validateEnvelope(parsed);
    if (typeof env === 'string') {
      report(env);
      continue;
    }
    if (options.device !== undefined && env.device !== options.device) {
      report('op is from another device than its folder');
      continue;
    }
    if (options.range && (env.seq < options.range.firstSeq || env.seq > options.range.lastSeq)) {
      report('seq is outside the segment range');
      continue;
    }
    ops.push(env);
  }
  return { ops, errors };
}
