import { afterEach, describe, expect, it } from 'vitest';
import { useUi } from './store';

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
    useUi.getState().askDelete(['a1']);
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
