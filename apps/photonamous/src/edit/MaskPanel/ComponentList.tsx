import { ChevronDown, Plus, X } from 'lucide-react';
import { MAX_BRUSHES, MAX_COMPONENTS, componentPath, removeComponent, type Area, type MaskComponent, type Recipe } from '@lopsy/photos-core/library/recipe';
import { COMPONENT_NAMES, OP_LABELS, componentNames, neighbourComponent, opStepLabel, removeComponentLabel } from '../area-edit';
import { KINDS, KIND_DETAILS, KIND_ICONS, OPS, OP_DETAILS } from './mask-kinds';
import type { ComponentEditing, FocusTarget } from './mask-panel-types';
import { MenuButton, type MenuChoice } from './MenuButton';
import styles from './MaskPanel.module.css';
import icon from '../icon-button.module.css';

export interface ComponentListProps {
  readonly area: Area;
  /** The mask's name, for labels and history steps. */
  readonly label: string;
  readonly recipe: Recipe;
  readonly selected: MaskComponent | undefined;
  /** Whether the panel is disabled (the components can't be chosen). */
  readonly isDisabled: boolean;
  /** Whether the mask's controls are off (disabled, or the mask hidden). */
  readonly isOff: boolean;
  readonly components: ComponentEditing;
  readonly onFocusAfter: (target: FocusTarget) => void;
}

/**
 * What the mask is made of: a row for each component (its kind, which
 * selects it; how it combines, for all but the first; Remove), then Add
 * to mask. The first combines with nothing, whatever its part says.
 */
export function ComponentList({ area, label, recipe, selected, isDisabled, isOff, components, onFocusAfter }: ComponentListProps) {
  const names = componentNames(area);
  const brushes = area.components.filter((c) => c.kind === 'brush').length;
  const isFull = area.components.length >= MAX_COMPONENTS;
  const remove = (component: MaskComponent, name: string) => {
    const next = component.id === selected?.id ? neighbourComponent(area, component.id) : selected?.id ?? null;
    components.onChange(removeComponent(recipe, area.id, component.id), removeComponentLabel(label, name));
    if (next !== null) components.onSelect(area.id, next);
    onFocusAfter({ kind: 'component', id: area.id, componentId: next });
  };
  const choices: readonly MenuChoice[] = KINDS.map((kind) => {
    const isBrushFull = kind === 'brush' && brushes >= MAX_BRUSHES;
    return {
      key: kind,
      label: COMPONENT_NAMES[kind],
      detail: isBrushFull ? `A mask holds ${MAX_BRUSHES} brushes` : KIND_DETAILS[kind].detail,
      icon: KIND_ICONS[kind](16),
      isDisabled: isBrushFull,
      onSelect: () => components.onAdd(area.id, kind),
    };
  });
  return (
    <div className={styles.components}>
      {area.components.length === 0 ? (
        <p className={styles.empty}>Nothing yet: add a component</p>
      ) : (
        <ul className={styles.componentList} role="list" aria-label={`${label} components`}>
          {area.components.map((component, i) => {
            const name = names[i] ?? COMPONENT_NAMES[component.kind];
            const isSelected = component.id === selected?.id;
            return (
              <li key={component.id} className={styles.componentRow} data-component={component.id} data-selected={isSelected || undefined}>
                <button
                  type="button"
                  className={styles.componentButton}
                  aria-pressed={isSelected}
                  disabled={isDisabled}
                  onClick={() => components.onSelect(area.id, component.id)}
                >
                  {KIND_ICONS[component.kind](14)}
                  <span className={styles.componentName}>{name}</span>
                </button>
                {i > 0 && (
                  <MenuButton
                    label={`How ${name} combines`}
                    ariaLabel={`How ${name} combines: ${OP_LABELS[component.op]}`}
                    title={`How ${name} combines with what is above it`}
                    className={styles.opButton}
                    isDisabled={isOff}
                    choices={OPS.map((op) => ({
                      key: op,
                      label: OP_LABELS[op],
                      detail: OP_DETAILS[op],
                      onSelect: () => {
                        if (op !== component.op) components.onChange({ [`${componentPath(area.id, component.id)}op`]: op }, opStepLabel(label, name, op));
                      },
                    }))}
                  >
                    <span>{OP_LABELS[component.op]}</span>
                    <ChevronDown size={12} aria-hidden />
                  </MenuButton>
                )}
                <button
                  type="button"
                  className={icon.icon}
                  aria-label={`Remove ${name} from ${label}`}
                  title={`Remove ${name}`}
                  disabled={isOff}
                  onClick={() => remove(component, name)}
                >
                  <X size={13} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className={styles.addRow}>
        <MenuButton
          label="Add to mask"
          title={isFull ? `A mask holds ${MAX_COMPONENTS} components` : undefined}
          className={styles.addAdjustment}
          isDisabled={isOff || isFull}
          buttonData={{ 'data-add-component': '' }}
          choices={choices}
        >
          <Plus size={12} aria-hidden />
          <span>Add to mask</span>
        </MenuButton>
      </div>
    </div>
  );
}
