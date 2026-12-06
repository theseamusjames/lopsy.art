/**
 * The generic merge store (spec 6.6). Entities are bags of last-writer-wins
 * field registers plus last-writer-wins set members, keyed by kind and ID.
 * A register is replaced only by a write with a greater (hlc, opId), so
 * applying ops is idempotent and gives the same state in any order.
 *
 * It also keeps each version's recipe writes, grouped by history step, for
 * undo and the history list. That log is not part of the merged view.
 */

import { isHlc } from './hlc';
import { DEFAULT_RECIPE, recipeToPaths } from './recipe';
import type { EntityKind, Json, OpEnvelope, OpStep } from './types';
import { isBoundedJson, isEntityKind, isSafePath, LIMITS } from './validate';
import { isRecord } from '../core/json';

/**
 * The write that set a value, as `<hlc> <opId>`: one string per op, shared
 * by every field and member that op wrote, and kept as the saved data has
 * it (no pair of slices per op). Stamps compare as their (hlc, opId) pairs
 * do, since every character of an HLC sorts after the space.
 */
export type Stamp = string;

export function stampOf(hlc: string, opId: string): Stamp {
  return `${hlc} ${opId}`;
}

/** The ID of the op that wrote the stamp. */
export function stampOpId(stamp: Stamp): string {
  return stamp.slice(stamp.indexOf(' ') + 1);
}

function stampHlc(stamp: Stamp): string {
  return stamp.slice(0, stamp.indexOf(' '));
}

export interface Register {
  readonly value: Json;
  readonly stamp: Stamp;
}

export interface MemberRegister {
  readonly present: boolean;
  readonly stamp: Stamp;
}

/** An entity's fields: the value each path holds and the write that set it. */
export interface FieldReader {
  /** The register (made on the call for a field of the creating write). */
  get(path: string): Register | undefined;
  /** The value alone, with nothing made. */
  value(path: string): Json | undefined;
  has(path: string): boolean;
  /** Every field's value, with nothing made per field. */
  forEachValue(callback: (value: Json, path: string) => void): void;
  [Symbol.iterator](): IterableIterator<[string, Register]>;
}

export interface EntityRecord {
  readonly fields: FieldReader;
  readonly sets: ReadonlyMap<string, ReadonlyMap<string, MemberRegister>>;
}

/** One write to a version's recipe, as history sees it. */
export interface RecipeWrite {
  readonly opId: string;
  readonly hlc: string;
  readonly step: OpStep | null;
  /** Recipe paths without the `recipe.` prefix. */
  readonly fields: Readonly<Record<string, Json>>;
}

interface VersionHistory {
  /** Writes folded away from the log, merged last-writer-wins per path. */
  readonly base: Map<string, Register>;
  /**
   * The newest write folded into `base`. A write that sorts before it (a
   * segment read again, or one that arrived late) goes straight into
   * `base`: the log never takes back what it folded away.
   */
  folded: Stamp | null;
  /** Sorted by (hlc, opId). */
  entries: RecipeWrite[];
  /** The op IDs in `entries`. */
  readonly opIds: Set<string>;
}

export interface ChangedEntity {
  readonly kind: EntityKind;
  readonly id: string;
}

export const RECIPE_PREFIX = 'recipe.';

/** Default recipe leaves as JSON text, so array and object leaves compare by value. */
const DEFAULT_LEAVES: ReadonlyMap<string, string> = new Map(
  Object.entries(recipeToPaths(DEFAULT_RECIPE)).map(([path, value]) => [path, JSON.stringify(value)]),
);

const EMPTY_BASE: ReadonlyMap<string, Register> = new Map();

/** The log keeps at least this many writes per version (spec: the last 200 steps). */
const HISTORY_KEEP = 200;
const HISTORY_FOLD_AT = 250;

/** Whether the write (aHlc, aOp) beats (bHlc, bOp). Op IDs break ties so every device agrees. */
export function wins(aHlc: string, aOp: string, bHlc: string, bOp: string): boolean {
  if (aHlc !== bHlc) return aHlc > bHlc;
  return aOp > bOp;
}

function beats(a: Stamp, b: Stamp): boolean {
  return a > b;
}

function writeOrder(a: RecipeWrite, b: RecipeWrite): number {
  if (a.hlc !== b.hlc) return a.hlc < b.hlc ? -1 : 1;
  return a.opId < b.opId ? -1 : a.opId > b.opId ? 1 : 0;
}

const hasOwn = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

/** Index into `SerializedStore.stamps`. */
export type StampRef = number;
/** The fields one op set on an entity, sharing that op's stamp. */
export type SerializedWrite = [stamp: StampRef, fields: Readonly<Record<string, Json>>];
export type SerializedMember = [member: string, present: boolean, stamp: StampRef];

export interface SerializedEntity {
  readonly kind: EntityKind;
  readonly id: string;
  readonly writes: readonly SerializedWrite[];
  readonly sets: readonly [set: string, members: readonly SerializedMember[]][];
}

export interface SerializedHistory {
  readonly versionId: string;
  readonly base: readonly SerializedWrite[];
  /** The newest write folded into `base`; null when none was. */
  readonly folded: StampRef | null;
  readonly entries: readonly [stamp: StampRef, step: OpStep | null, fields: Readonly<Record<string, Json>>][];
}

/**
 * The whole store as plain data: snapshots and the device's saved state.
 * Each op's stamp (`<hlc> <opId>`) is stored once and referenced by index,
 * and the fields one op wrote are grouped, which keeps a 50,000-photo
 * library to a size that can be written and parsed (spec 11).
 */
export interface SerializedStore {
  readonly format: 2;
  readonly maxHlc: string | null;
  readonly stamps: readonly string[];
  readonly entities: readonly SerializedEntity[];
  readonly history: readonly SerializedHistory[];
}

/**
 * One entity, or one version's history, as the device saves it (one
 * IndexedDB row each): with its own stamps, so a row stands alone.
 */
export interface StateRow {
  /** `<kind>/<id>` for an entity, `history/<versionId>` for a history (`entityKey`, `historyKey`). */
  readonly key: string;
  readonly stamps: readonly string[];
  readonly entity?: SerializedEntity;
  readonly history?: SerializedHistory;
}

const HISTORY_KEY = 'history';

export function entityKey(kind: EntityKind, id: string): string {
  return `${kind}/${id}`;
}

export function historyKey(versionId: string): string {
  return `${HISTORY_KEY}/${versionId}`;
}

function serializeEntity(kind: EntityKind, id: string, record: Entity, table: StampTable): SerializedEntity {
  return {
    kind,
    id,
    writes: record.writes(table),
    sets: [...record.sets].map(([set, members]) => [
      set,
      [...members].map(([member, r]): SerializedMember => [member, r.present, table.ref(r.stamp)]),
    ]),
  };
}

function serializeHistory(versionId: string, h: VersionHistory, table: StampTable): SerializedHistory {
  return {
    versionId,
    base: groupByStamp(table, h.base),
    folded: h.folded ? table.ref(h.folded) : null,
    entries: h.entries.map((w) => [table.ref(stampOf(w.hlc, w.opId)), w.step, w.fields]),
  };
}

/** Parses a stamp table; the reader resolves a reference into it, throwing on a bad one. */
function stampReader(raw: readonly unknown[]): (ref: unknown) => Stamp {
  const stamps: Stamp[] = [];
  for (const text of raw) {
    const space = typeof text === 'string' ? text.indexOf(' ') : -1;
    const hlc = space > 0 ? (text as string).slice(0, space) : '';
    const opId = space > 0 ? (text as string).slice(space + 1) : '';
    if (!isHlc(hlc) || !isId(opId)) throw new Error('Store data has an invalid stamp');
    stamps.push(text as string);
  }
  return (ref) => {
    const s = typeof ref === 'number' ? stamps[ref] : undefined;
    if (!s) throw new Error('Store data has an invalid stamp reference');
    return s;
  };
}

/**
 * Shares one copy of each short string, and of each small flat object, a
 * load reads: saved data holds a fresh copy of every value per photo (a
 * format, a MIME type, a lens, an import's time, a camera), most of them
 * repeated thousands of times. Values are never changed in place, so
 * sharing is safe. Bounded: past `MAX` distinct values it only looks up.
 */
class Interner {
  private static readonly MAX = 20_000;
  private static readonly LONGEST = 40;
  private static readonly FLAT_KEYS = 4;
  private readonly seen = new Map<string, string>();
  private readonly objects = new Map<string, Json>();
  get(value: string): string {
    if (value.length > Interner.LONGEST) return value;
    const known = this.seen.get(value);
    if (known !== undefined) return known;
    if (this.seen.size < Interner.MAX) this.seen.set(value, value);
    return value;
  }
  /** A field's value: a short string or a small object of scalars shared, anything else as it is. */
  value(value: Json): Json {
    if (typeof value === 'string') return this.get(value);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    let keys = 0;
    for (const key in value) {
      if (!hasOwn(value, key)) continue;
      const v = (value as Readonly<Record<string, Json>>)[key];
      if (++keys > Interner.FLAT_KEYS || (v !== null && typeof v === 'object')) return value;
    }
    const text = JSON.stringify(value);
    if (text.length > Interner.LONGEST * 2) return value;
    const known = this.objects.get(text);
    if (known !== undefined) return known;
    if (this.objects.size < Interner.MAX) this.objects.set(text, value);
    return value;
  }
}

/**
 * Checks serialized writes and hands each one's stamp and fields object to
 * `apply`. The object is kept, not copied; its short string values are
 * replaced by the load's shared copies (the load owns the data).
 */
function readWrites(
  raw: unknown,
  stamp: (ref: unknown) => Stamp,
  strings: Interner,
  apply: (stamp: Stamp, fields: Readonly<Record<string, Json>>) => void,
): void {
  if (!Array.isArray(raw)) throw new Error('Store data has invalid fields');
  for (const w of raw as unknown[]) {
    if (!Array.isArray(w) || w.length !== 2 || !isRecord(w[1])) throw new Error('Store data has invalid fields');
    const fields = w[1];
    for (const path in fields) {
      if (!hasOwn(fields, path)) continue;
      const value = fields[path];
      if (!isFieldPath(path) || !isBoundedJson(value)) throw new Error('Store data has an invalid field');
      if (value !== null && typeof value === 'object') fields[path] = strings.value(value);
      else if (typeof value === 'string') fields[path] = strings.get(value);
    }
    apply(stamp(w[0]), fields as Readonly<Record<string, Json>>);
  }
}

class StampTable {
  readonly stamps: Stamp[] = [];
  /** Searched while the table is small (a row holds a handful); a map past that. */
  private index: Map<Stamp, number> | null = null;
  ref(stamp: Stamp): StampRef {
    let i = this.index ? this.index.get(stamp) : this.stamps.indexOf(stamp);
    if (i === undefined || i < 0) {
      i = this.stamps.length;
      this.stamps.push(stamp);
      if (this.index) this.index.set(stamp, i);
      else if (this.stamps.length > 16) this.index = new Map(this.stamps.map((t, n) => [t, n]));
    }
    return i;
  }
}

function groupByStamp(table: StampTable, registers: Iterable<[string, Register]>): SerializedWrite[] {
  const groups = new Map<StampRef, Record<string, Json>>();
  for (const [path, r] of registers) {
    const ref = table.ref(r.stamp);
    let fields = groups.get(ref);
    if (!fields) {
      fields = {};
      groups.set(ref, fields);
    }
    fields[path] = r.value;
  }
  return [...groups];
}

const NO_SETS: ReadonlyMap<string, ReadonlyMap<string, MemberRegister>> = new Map();

/**
 * One entity, held compactly (2.12: a map of `{value, hlc, opId}` objects
 * cost about 4 KB a photo). Most entities are written whole by the op that
 * creates them (an imported photo, a new version) and touched little after,
 * so that op's fields object is kept as it is, never changed: objects with
 * the same keys share one layout, so it costs about a pointer a field.
 * Later writes that win go in a map beside it, made when there is one.
 */
class Entity implements EntityRecord, FieldReader {
  /** The fields of the first write applied, and its stamp. Never mutated (it may be the op's own object). */
  private base: Readonly<Record<string, Json>> | null = null;
  private baseStamp: Stamp | null = null;
  /** Writes since that beat the base, by path. */
  private over: Map<string, Register> | null = null;
  private setMap: Map<string, Map<string, MemberRegister>> | null = null;

  get fields(): FieldReader {
    return this;
  }

  get sets(): ReadonlyMap<string, ReadonlyMap<string, MemberRegister>> {
    return this.setMap ?? NO_SETS;
  }

  get(path: string): Register | undefined {
    const over = this.over?.get(path);
    if (over) return over;
    const base = this.base;
    return base !== null && hasOwn(base, path) ? { value: base[path] as Json, stamp: this.baseStamp as Stamp } : undefined;
  }

  value(path: string): Json | undefined {
    const over = this.over?.get(path);
    if (over) return over.value;
    const base = this.base;
    return base !== null && hasOwn(base, path) ? base[path] : undefined;
  }

  has(path: string): boolean {
    return (this.over?.has(path) ?? false) || (this.base !== null && hasOwn(this.base, path));
  }

  forEachValue(callback: (value: Json, path: string) => void): void {
    const { base, over } = this;
    if (base !== null) {
      for (const path in base) if (hasOwn(base, path) && !over?.has(path)) callback(base[path] as Json, path);
    }
    if (over) for (const [path, r] of over) callback(r.value, path);
  }

  *[Symbol.iterator](): IterableIterator<[string, Register]> {
    const { base, over } = this;
    if (base !== null) {
      const stamp = this.baseStamp as Stamp;
      for (const path in base) if (hasOwn(base, path) && !over?.has(path)) yield [path, { value: base[path] as Json, stamp }];
    }
    if (over) yield* over;
  }

  /** Writes each field `stamp` wins; returns whether any changed. `fields` is kept, so it must never change. */
  setFields(stamp: Stamp, fields: Readonly<Record<string, Json>>): boolean {
    if (this.base === null && this.over === null) {
      for (const path in fields) {
        if (!hasOwn(fields, path)) continue;
        this.base = fields;
        this.baseStamp = stamp;
        return true;
      }
      return false;
    }
    let changed = false;
    for (const path in fields) {
      if (!hasOwn(fields, path)) continue;
      const current = this.stampAt(path);
      if (!current || beats(stamp, current)) {
        (this.over ??= new Map()).set(path, { value: fields[path] as Json, stamp });
        changed = true;
      }
    }
    return changed;
  }

  /** Writes a member if `stamp` wins; returns whether it changed. */
  setMember(set: string, member: string, present: boolean, stamp: Stamp): boolean {
    const sets = (this.setMap ??= new Map());
    let members = sets.get(set);
    if (!members) {
      members = new Map();
      sets.set(set, members);
    }
    const current = members.get(member);
    if (current && !beats(stamp, current.stamp)) return false;
    members.set(member, { present, stamp });
    return true;
  }

  /** The fields grouped by the write that set them: the creating write's own object when nothing beat any of it. */
  writes(table: StampTable): SerializedWrite[] {
    const out: SerializedWrite[] = [];
    const { base, over } = this;
    if (base !== null) {
      let fields: Readonly<Record<string, Json>> = base;
      let shadowed = false;
      if (over) for (const path of over.keys()) if (hasOwn(base, path)) shadowed = true;
      if (shadowed) {
        const left: Record<string, Json> = {};
        for (const path in base) if (hasOwn(base, path) && !over?.has(path)) left[path] = base[path] as Json;
        fields = left;
      }
      if (Object.keys(fields).length > 0) out.push([table.ref(this.baseStamp as Stamp), fields]);
    }
    if (over) for (const w of groupByStamp(table, over)) out.push(w);
    return out;
  }

  private stampAt(path: string): Stamp | undefined {
    const over = this.over?.get(path);
    if (over) return over.stamp;
    return this.base !== null && hasOwn(this.base, path) ? (this.baseStamp as Stamp) : undefined;
  }
}

export class MergeStore {
  private readonly records = new Map<EntityKind, Map<string, Entity>>();
  private readonly histories = new Map<string, VersionHistory>();
  /** What changed since the last `takeRows`, by kind; and the versions whose history did. */
  private readonly dirtyEntities = new Map<EntityKind, Set<string>>();
  private readonly dirtyHistories = new Set<string>();
  private latest: string | null = null;

  /** The greatest HLC applied so far; the device clock moves past it. */
  get maxHlc(): string | null {
    return this.latest;
  }

  /** Applies envelopes and returns the entities whose merged state changed. */
  applyOps(envelopes: Iterable<OpEnvelope>): ChangedEntity[] {
    const changed = new Map<string, ChangedEntity>();
    for (const env of envelopes) {
      if (this.latest === null || env.hlc > this.latest) this.latest = env.hlc;
      const { op } = env;
      const stamp = stampOf(env.hlc, env.id);
      const record = this.record(op.kind, op.id);
      let didChange: boolean;
      if (op.t === 'set') {
        didChange = record.setFields(stamp, op.fields);
        if (op.kind === 'version') this.recordHistory(op.id, env, stamp, op.fields);
      } else {
        didChange = record.setMember(op.set, op.member, op.present, stamp);
      }
      if (didChange) {
        changed.set(`${op.kind}/${op.id}`, { kind: op.kind, id: op.id });
        this.dirtySet(op.kind).add(op.id);
      }
    }
    return [...changed.values()];
  }

  get(kind: EntityKind, id: string): EntityRecord | undefined {
    return this.records.get(kind)?.get(id);
  }

  ids(kind: EntityKind): IterableIterator<string> {
    return (this.records.get(kind) ?? new Map<string, Entity>()).keys();
  }

  /** The version's recipe writes still in the log, oldest first. */
  recipeWrites(versionId: string): readonly RecipeWrite[] {
    return this.histories.get(versionId)?.entries ?? [];
  }

  /** The value a recipe path had from writes folded out of the log, if any. */
  foldedRecipeValue(versionId: string, path: string): Json | undefined {
    return this.histories.get(versionId)?.base.get(path)?.value;
  }

  /** Every recipe path folded out of the log, with the value it had there. */
  foldedRecipeValues(versionId: string): ReadonlyMap<string, Register> {
    return this.histories.get(versionId)?.base ?? EMPTY_BASE;
  }

  serialize(): SerializedStore {
    const table = new StampTable();
    const entities: SerializedEntity[] = [];
    for (const [kind, byId] of this.records) {
      for (const [id, record] of byId) entities.push(serializeEntity(kind, id, record, table));
    }
    const history: SerializedHistory[] = [];
    for (const [versionId, h] of this.histories) history.push(serializeHistory(versionId, h, table));
    return { format: 2, maxHlc: this.latest, stamps: table.stamps, entities, history };
  }

  /**
   * Rebuilds a store from `serialize()` output; throws on anything
   * malformed. The fields objects in `data` are kept, not copied (their
   * short strings swapped for shared copies): the caller hands `data`
   * over and must not use or change it after.
   */
  static deserialize(data: unknown): MergeStore {
    if (!isRecord(data) || data.format !== 2) throw new Error('Store data has an unknown format');
    const store = new MergeStore();
    if (data.maxHlc !== null && !isHlc(data.maxHlc)) throw new Error('Store data has an invalid maxHlc');
    store.latest = data.maxHlc;
    if (!Array.isArray(data.stamps) || !Array.isArray(data.entities) || !Array.isArray(data.history)) {
      throw new Error('Store data is incomplete');
    }
    const stamp = stampReader(data.stamps);
    const strings = new Interner();
    for (const raw of data.entities as unknown[]) store.loadEntity(raw, stamp, strings);
    for (const raw of data.history as unknown[]) store.loadHistory(raw, stamp, strings);
    return store;
  }

  /**
   * Rebuilds a store from the rows the device saved (`takeRows`); throws
   * on anything malformed. As with `deserialize`, the rows' fields objects
   * are kept. The clock bound is the newest stamp in any row or `maxHlc`,
   * whichever is later: rows can be saved ahead of the mark that says
   * what they hold.
   */
  static fromRows(rows: readonly unknown[], maxHlc: string | null): MergeStore {
    const store = new MergeStore();
    if (maxHlc !== null && !isHlc(maxHlc)) throw new Error('Store data has an invalid maxHlc');
    store.latest = maxHlc;
    const strings = new Interner();
    for (const row of rows) {
      if (!isRecord(row) || !Array.isArray(row.stamps)) throw new Error('Store data has an invalid row');
      const stamp = stampReader(row.stamps);
      for (const s of row.stamps as string[]) {
        const hlc = s.slice(0, s.indexOf(' '));
        if (store.latest === null || hlc > store.latest) store.latest = hlc;
      }
      if (row.entity !== undefined) store.loadEntity(row.entity, stamp, strings);
      else if (row.history !== undefined) store.loadHistory(row.history, stamp, strings);
      else throw new Error('Store data has an empty row');
    }
    return store;
  }

  /**
   * The rows of what changed since the last call (entities and version
   * histories), each standing alone with its own stamps, for the device
   * to save one row per entity rather than the whole store (2.4).
   */
  takeRows(): StateRow[] {
    const rows: StateRow[] = [];
    for (const [kind, ids] of this.dirtyEntities) {
      const byId = this.records.get(kind);
      for (const id of ids) {
        const record = byId?.get(id);
        if (!record) continue;
        const table = new StampTable();
        const entity = serializeEntity(kind, id, record, table);
        rows.push({ key: entityKey(kind, id), stamps: table.stamps, entity });
      }
    }
    for (const versionId of this.dirtyHistories) {
      const h = this.histories.get(versionId);
      if (!h) continue;
      const table = new StampTable();
      const history = serializeHistory(versionId, h, table);
      rows.push({ key: historyKey(versionId), stamps: table.stamps, history });
    }
    this.dirtyEntities.clear();
    this.dirtyHistories.clear();
    return rows;
  }

  /** Marks every entity and history as changed: the next `takeRows` gives the whole store. */
  markAllDirty(): void {
    for (const [kind, byId] of this.records) {
      const ids = this.dirtySet(kind);
      for (const id of byId.keys()) ids.add(id);
    }
    for (const versionId of this.histories.keys()) this.dirtyHistories.add(versionId);
  }

  /** Marks the rows of these keys as changed again (their save failed). */
  markDirty(keys: Iterable<string>): void {
    for (const key of keys) {
      const slash = key.indexOf('/');
      const kind = key.slice(0, slash);
      const id = key.slice(slash + 1);
      if (kind === HISTORY_KEY) this.dirtyHistories.add(id);
      else if (isEntityKind(kind)) this.dirtySet(kind).add(id);
    }
  }

  private dirtySet(kind: EntityKind): Set<string> {
    let ids = this.dirtyEntities.get(kind);
    if (!ids) {
      ids = new Set();
      this.dirtyEntities.set(kind, ids);
    }
    return ids;
  }

  private loadEntity(raw: unknown, stamp: (ref: unknown) => Stamp, strings: Interner): void {
    if (!isRecord(raw) || !isEntityKind(raw.kind) || !isId(raw.id) || !Array.isArray(raw.sets)) {
      throw new Error('Store data has an invalid entity');
    }
    const record = this.record(raw.kind, raw.id);
    readWrites(raw.writes, stamp, strings, (s, fields) => record.setFields(s, fields));
    for (const s of raw.sets as unknown[]) {
      if (!Array.isArray(s) || s.length !== 2 || !isId(s[0], LIMITS.setNameLength) || !Array.isArray(s[1])) {
        throw new Error('Store data has an invalid set');
      }
      for (const m of s[1] as unknown[]) {
        if (!Array.isArray(m) || m.length !== 3) throw new Error('Store data has an invalid member');
        const [member, present, ref] = m as unknown[];
        if (!isId(member, LIMITS.memberLength) || typeof present !== 'boolean') {
          throw new Error('Store data has an invalid member');
        }
        record.setMember(strings.get(s[0]), strings.get(member), present, stamp(ref));
      }
    }
  }

  private loadHistory(raw: unknown, stamp: (ref: unknown) => Stamp, strings: Interner): void {
    if (!isRecord(raw) || !isId(raw.versionId) || !Array.isArray(raw.entries)) {
      throw new Error('Store data has an invalid history');
    }
    const h = this.history(raw.versionId);
    readWrites(raw.base, stamp, strings, (s, fields) => {
      for (const path in fields) if (hasOwn(fields, path)) h.base.set(path, { value: fields[path] as Json, stamp: s });
    });
    h.folded = raw.folded === null || raw.folded === undefined ? null : stamp(raw.folded);
    for (const e of raw.entries as unknown[]) {
      if (!Array.isArray(e) || e.length !== 3) throw new Error('Store data has an invalid history entry');
      const s = stamp(e[0]);
      const write = parseWrite(stampHlc(s), stampOpId(s), e[1], e[2]);
      h.entries.push(write);
      h.opIds.add(write.opId);
    }
    h.entries.sort(writeOrder);
  }

  private record(kind: EntityKind, id: string): Entity {
    let byId = this.records.get(kind);
    if (!byId) {
      byId = new Map();
      this.records.set(kind, byId);
    }
    let record = byId.get(id);
    if (!record) {
      record = new Entity();
      byId.set(id, record);
    }
    return record;
  }

  private history(versionId: string): VersionHistory {
    let h = this.histories.get(versionId);
    if (!h) {
      h = { base: new Map(), folded: null, entries: [], opIds: new Set() };
      this.histories.set(versionId, h);
    }
    return h;
  }

  private recordHistory(versionId: string, env: OpEnvelope, stamp: Stamp, fields: Readonly<Record<string, Json>>): void {
    const recipe: Record<string, Json> = {};
    let any = false;
    for (const [path, value] of Object.entries(fields)) {
      if (!path.startsWith(RECIPE_PREFIX)) continue;
      const leaf = path.slice(RECIPE_PREFIX.length);
      // A write outside any step (creating a version) only matters to undo where it differs from the
      // default, which undo falls back to; skipping the rest keeps 50,000 fresh versions' logs empty.
      if (!env.step && DEFAULT_LEAVES.get(leaf) === JSON.stringify(value)) continue;
      recipe[leaf] = value;
      any = true;
    }
    if (!any) return;
    const h = this.history(versionId);
    if (h.opIds.has(env.id)) return;
    // Older than what was folded (or folded already): merged into the base, as folding would.
    if (h.folded !== null && !beats(stamp, h.folded)) {
      foldInto(h.base, stamp, recipe);
      this.dirtyHistories.add(versionId);
      return;
    }
    h.opIds.add(env.id);
    const write: RecipeWrite = { opId: env.id, hlc: env.hlc, step: env.step ?? null, fields: recipe };
    let i = h.entries.length;
    while (i > 0 && writeOrder(h.entries[i - 1] as RecipeWrite, write) > 0) i -= 1;
    h.entries.splice(i, 0, write);
    this.dirtyHistories.add(versionId);
    if (h.entries.length > HISTORY_FOLD_AT) this.fold(h);
  }

  private fold(h: VersionHistory): void {
    // A step written as several ops is kept whole: the cut moves back past its earlier pieces.
    let cut = h.entries.length - HISTORY_KEEP;
    const stepAt = (i: number) => h.entries[i]?.step?.id;
    while (cut > 0 && stepAt(cut) !== undefined && stepAt(cut - 1) === stepAt(cut)) cut -= 1;
    if (cut === 0) return;
    const drop = h.entries.splice(0, cut);
    for (const write of drop) {
      h.opIds.delete(write.opId);
      const stamp = stampOf(write.hlc, write.opId);
      foldInto(h.base, stamp, write.fields);
      h.folded = stamp;
    }
  }
}

function foldInto(base: Map<string, Register>, stamp: Stamp, fields: Readonly<Record<string, Json>>): void {
  for (const [path, value] of Object.entries(fields)) {
    const current = base.get(path);
    if (!current || beats(stamp, current.stamp)) base.set(path, { value, stamp });
  }
}

function isId(value: unknown, max: number = LIMITS.idLength): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

const checkedPaths = new Set<string>();

/** Paths repeat across every entity, so each distinct one is checked once. */
function isFieldPath(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (checkedPaths.has(value)) return true;
  if (!isId(value, LIMITS.fieldPathLength) || !isSafePath(value)) return false;
  if (checkedPaths.size < 10_000) checkedPaths.add(value);
  return true;
}

function parseWrite(hlc: string, opId: string, rawStep: unknown, rawFields: unknown): RecipeWrite {
  if (!isRecord(rawFields)) throw new Error('Store data has an invalid history entry');
  const fields: Record<string, Json> = {};
  for (const [path, v] of Object.entries(rawFields)) {
    if (!isFieldPath(path) || !isBoundedJson(v)) throw new Error('Store data has an invalid history entry');
    fields[path] = v;
  }
  let step: OpStep | null = null;
  if (rawStep !== null) {
    const s = rawStep;
    if (!isRecord(s) || !isId(s.id) || typeof s.label !== 'string') throw new Error('Store data has an invalid step');
    const parsed: { id: string; label: string; undoes?: string; redoes?: string } = { id: s.id, label: s.label };
    if (isId(s.undoes)) parsed.undoes = s.undoes;
    if (isId(s.redoes)) parsed.redoes = s.redoes;
    step = parsed;
  }
  return { opId, hlc, step, fields };
}
