import { afterEach, describe, expect, it } from 'vitest';
import { useUi } from './store';
import { readId } from '@lopsy/photos-core/core/id';

afterEach(() => {
  useUi.getState().closeDialog();
  useUi.getState().setPopover(null);
});

describe('the dialog slot', () => {
  it('holds what a dialog was opened for, and opens nothing for nothing', () => {
    const files = [new File(['x'], 'a.jpg')];
    useUi.getState().askImport([]);
    expect(useUi.getState().dialog).toBeNull();
    useUi.getState().askImport(files);
    expect(useUi.getState().dialog).toEqual({ kind: 'import', files });
    useUi.getState().askDelete([]);
    expect(useUi.getState().dialog?.kind).toBe('import');
    useUi.getState().askDelete([readId('a1')]);
    expect(useUi.getState().dialog).toEqual({ kind: 'delete', ids: ['a1'] });
  });

  it('keeps popovers apart: a dialog closes one, closing a dialog leaves it', () => {
    useUi.getState().setPopover('help');
    useUi.getState().openDialog('settings');
    expect(useUi.getState().popover).toBeNull();
    useUi.getState().setPopover('sync');
    useUi.getState().closeDialog();
    expect(useUi.getState().popover).toBe('sync');
  });
});

describe('a new connection', () => {
  it("drops the last library's search and copies, and keeps the device's view preferences", () => {
    const ui = useUi.getState();
    ui.setText('beach');
    ui.setSort({ key: 'rating', descending: false });
    ui.toggleBurst(readId('a1'));
    ui.setMobilePanel('details');
    ui.setThumbSize(240);
    ui.setGroupBursts(true);
    ui.toggleInfo();
    ui.setCompareSize(4);
    const infoOpen = useUi.getState().infoOpen;
    ui.setConnection(null);
    const after = useUi.getState();
    expect(after.text).toBe('');
    expect(after.sort).toEqual({ key: 'captured', descending: true });
    expect(after.expandedBursts.size).toBe(0);
    expect(after.mobilePanel).toBeNull();
    expect(after.copiedEdits).toBeNull();
    expect(after.thumbSize).toBe(240);
    expect(after.groupBursts).toBe(true);
    expect(after.infoOpen).toBe(infoOpen);
    expect(after.compareSize).toBe(4);
  });
});
