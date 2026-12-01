/**
 * Preview a print: the Edit view shows the photo as a printer and paper,
 * described by an ICC profile the user keeps in the library, would print
 * it, and can mark in grey what the printer cannot make. A view setting,
 * never part of the recipe: it is in memory for this page load, and it
 * turns off when the Edit view closes (the profile and options chosen are
 * kept for the next photo). The engine draws it on the live frame only
 * (`setPrintPreview`, `showPrintPreview`), and exports and previews hold it
 * off as they hold every screen-only view (screen-views.ts).
 *
 * The kept profiles reach the Edit view as a `PrintProfileShelf`: the
 * library's (`useLibraryPrintShelf`, photos-core `print-profiles.ts`, files
 * under `Library data/print profiles/`), or the harness's in memory.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { readPrintProfiles, type NewPrintProfile, type PrintProfile } from '@lopsy/photos-core/library/print-profiles';
import type { DevelopEngine } from '../engine/develop-engine';
import type { PrintIntent } from '../engine/print-intent';
import { getBackend } from '../app/backend-registry';
import { useLibraryView, useSession } from '../app/hooks';
import { showErrorToast } from '../app/toasts';

/** Where the Edit view's printer profiles are kept. */
export interface PrintProfileShelf {
  /** By name. */
  readonly profiles: readonly PrintProfile[];
  add(profile: NewPrintProfile): Promise<PrintProfile>;
  read(profile: PrintProfile): Promise<Blob>;
  remove(profile: PrintProfile): Promise<void>;
}

export interface PrintPreviewChoice {
  readonly isOn: boolean;
  /** The kept profile chosen; null for none. */
  readonly profileId: string | null;
  readonly intent: PrintIntent;
  /** Show the paper's own white and the ink's black (the engine's absolute rendering). */
  readonly paperWhite: boolean;
  /** Mark in grey what the printer cannot make. */
  readonly warn: boolean;
}

interface PrintPreviewState extends PrintPreviewChoice {
  set(changes: Partial<PrintPreviewChoice>): void;
  /** Off; the profile and options stay. */
  turnOff(): void;
}

export const usePrintPreview = create<PrintPreviewState>()((set) => ({
  isOn: false,
  profileId: null,
  intent: 'fit',
  paperWhite: true,
  warn: false,
  set: (changes) => set(changes),
  turnOff: () => set({ isOn: false }),
}));

/** The library's kept profiles, as a shelf for the Edit view. */
export function useLibraryPrintShelf(): PrintProfileShelf {
  const session = useSession();
  const view = useLibraryView();
  const profiles = useMemo(() => readPrintProfiles(view), [view]);
  return useMemo(
    () => ({
      profiles,
      add: (profile) => getBackend().addPrintProfile(session, profile),
      read: (profile) => getBackend().readPrintProfile(session, profile),
      remove: (profile) => getBackend().removePrintProfile(session, profile),
    }),
    [session, profiles],
  );
}

/** The profile a choice names, or the only one there is; null for none. */
export function chosenProfile(profiles: readonly PrintProfile[], profileId: string | null): PrintProfile | null {
  return profiles.find((p) => p.id === profileId) ?? (profiles.length === 1 ? (profiles[0] ?? null) : null);
}

/** A profile's bytes, read once a page load (a profile's file never changes). */
const bytesCache = new Map<string, Promise<Uint8Array>>();

function profileBytes(shelf: PrintProfileShelf, profile: PrintProfile): Promise<Uint8Array> {
  let bytes = bytesCache.get(profile.fileId);
  if (!bytes) {
    bytes = shelf.read(profile).then(async (blob) => new Uint8Array(await blob.arrayBuffer()));
    bytesCache.set(profile.fileId, bytes);
    bytes.catch(() => bytesCache.delete(profile.fileId));
  }
  return bytes;
}

/** Keeps a profile's bytes from an add, so turning it on reads nothing again. */
export function rememberProfileBytes(profile: PrintProfile, bytes: Uint8Array): void {
  bytesCache.set(profile.fileId, Promise.resolve(bytes));
}

/**
 * Keeps the engine's print preview in step with the choice while the Edit
 * view is open: the chosen profile's table baked when it or the options
 * change (and only once the preview is on), the view shown while it is on,
 * and off when the view closes.
 */
export function usePrintPreviewOnEngine(engine: DevelopEngine | null, shelf: PrintProfileShelf | undefined): void {
  const { isOn, profileId, intent, paperWhite, warn } = usePrintPreview();
  const found = shelf ? chosenProfile(shelf.profiles, profileId) : null;
  // The same profile from a new list is the same profile: followed by its file, so nothing is baked again.
  const profileKey = found ? `${found.fileId}\n${found.name}` : null;
  const foundRef = useRef(found);
  foundRef.current = found;
  const shelfRef = useRef(shelf);
  shelfRef.current = shelf;
  // The table the engine holds: its profile, intent and paper white, once baked.
  const [baked, setBaked] = useState<string | null>(null);
  const bakedRef = useRef<{ engine: DevelopEngine; key: string } | null>(null);
  const wantedKey = found ? `${found.fileId}:${intent}:${paperWhite}` : null;

  useEffect(() => {
    if (!engine) return;
    const profile = foundRef.current;
    const currentShelf = shelfRef.current;
    if (profileKey === null || !profile || !currentShelf) {
      engine.setPrintProfile(null);
      bakedRef.current = null;
      setBaked(null);
      return;
    }
    // Nothing is read or baked until the preview is turned on; a table baked stays while it is off.
    const key = `${profile.fileId}:${intent}:${paperWhite}`;
    if (!isOn || (bakedRef.current?.engine === engine && bakedRef.current.key === key)) return;
    let isCancelled = false;
    profileBytes(currentShelf, profile)
      .then((bytes) => {
        if (isCancelled) return;
        engine.setPrintProfile({ bytes, intent, paperWhite });
        bakedRef.current = { engine, key };
        setBaked(key);
      })
      .catch((err: unknown) => {
        if (isCancelled) return;
        showErrorToast(`The print preview could not use “${profile.name}”. ${err instanceof Error ? err.message : String(err)}`);
        usePrintPreview.getState().turnOff();
      });
    return () => {
      isCancelled = true;
    };
  }, [engine, profileKey, intent, paperWhite, isOn]);

  const isShown = isOn && baked !== null && baked === wantedKey && bakedRef.current?.engine === engine;
  useEffect(() => {
    engine?.setPrintView(isShown ? (warn ? 'warn' : 'on') : 'off');
  }, [engine, isShown, warn]);

  // Closing the Edit view turns the preview off; the profile and options are kept for the next photo.
  useEffect(() => () => usePrintPreview.getState().turnOff(), []);
}
