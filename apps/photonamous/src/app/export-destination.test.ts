import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/settings';
import { destinationWords, exportResultWords, exportStoppedWords, parseDestination, rememberSettings, rememberedSettings } from './export-destination';

describe('where exports go', () => {
  it('opens on the library unless another was chosen', () => {
    expect(parseDestination(null)).toBe('library');
    expect(parseDestination('nonsense')).toBe('library');
    expect(parseDestination('download')).toBe('download');
    expect(parseDestination('both')).toBe('both');
  });

  it('names each destination for the storage in use', () => {
    const drive = destinationWords('Google Drive');
    expect(drive.library.label).toBe('Save to Google Drive');
    expect(drive.both.label).toBe('Save and download');
    expect(drive.download.hint).toMatch(/Nothing is added to Google Drive/);
    expect(destinationWords('your library').library.label).toBe('Save to your library');
  });

  it('says what a finished export did', () => {
    expect(exportResultWords('library', 3, 'Trip', 'Google Drive', null)).toBe('Exported 3 photos to Exports › Trip in Google Drive.');
    expect(exportResultWords('both', 3, 'Trip', 'Google Drive', 'Trip.zip', 'Photonamous')).toBe(
      'Exported 3 photos to Photonamous › Exports › Trip in Google Drive, and downloaded as Trip.zip.',
    );
    expect(exportResultWords('download', 3, 'Trip', 'Google Drive', 'Trip.zip')).toBe('Exported 3 photos: downloaded as Trip.zip.');
    expect(exportResultWords('download', 1, 'Trip', 'Google Drive', null)).toBe('Exported 1 photo: downloaded.');
    expect(exportResultWords('download', 2, 'Trip', 'your library', null)).toBe('Exported 2 photos: downloaded as separate files.');
    expect(exportResultWords('both', 2, 'Trip', 'your library', 'Trip.zip')).toBe('Exported 2 photos to Exports › Trip in your library, and downloaded as Trip.zip.');
    expect(exportResultWords('both', 0, 'Trip', 'your library', 'Trip.zip')).toBe('No photo was exported.');
  });

  it('says what an export stopped part way left', () => {
    expect(exportStoppedWords('library', 7, 50, 'Trip', 'Google Drive', 'Photonamous')).toBe(
      'Export stopped: 7 of 50 photos were saved to Photonamous › Exports › Trip in Google Drive.',
    );
    expect(exportStoppedWords('both', 1, 50, 'Trip', 'your library')).toBe(
      'Export stopped: 1 of 50 photos was saved to Exports › Trip in your library. Nothing was downloaded.',
    );
    expect(exportStoppedWords('download', 7, 50, 'Trip', 'your library')).toBe('Export stopped. Nothing was downloaded.');
    expect(exportStoppedWords('both', 0, 50, 'Trip', 'your library')).toBe('Export stopped. No photo was exported.');
  });

  it('remembers the last export’s choices on this device, read back as a preset is', () => {
    const store = new Map<string, string>();
    const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true });
    try {
      expect(rememberedSettings()).toBeNull();
      const frame = { canvas: { width: 1080, height: 1350 }, background: '#ffffff', border: null };
      rememberSettings({ ...DEFAULT_EXPORT_SETTINGS, format: 'png', creator: 'A. Photographer', frame });
      expect(rememberedSettings()).toMatchObject({ format: 'png', creator: 'A. Photographer', frame });
      // Keeping the location is never remembered.
      rememberSettings({ ...DEFAULT_EXPORT_SETTINGS, removeLocation: false });
      expect(rememberedSettings()?.removeLocation).toBe(true);
      store.set('photonamous.exportSettings', '{"format":"gif","quality":7,"frame":{"canvas":{"width":2,"height":2}}}');
      expect(rememberedSettings()).toMatchObject({ format: 'jpeg', quality: DEFAULT_EXPORT_SETTINGS.quality });
      expect('frame' in (rememberedSettings() ?? {})).toBe(false);
      store.set('photonamous.exportSettings', 'not json');
      expect(rememberedSettings()).toBeNull();
    } finally {
      if (real) Object.defineProperty(globalThis, 'localStorage', real);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });
});
