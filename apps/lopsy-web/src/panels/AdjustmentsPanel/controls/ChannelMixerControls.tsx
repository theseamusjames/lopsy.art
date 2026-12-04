import { Slider } from '@lopsy/ui/Slider';
import { useTabs } from '@lopsy/ui/use-tabs';
import type { ChannelMixerNode } from '../../../types/adjustment-nodes';
import type { NodeControlProps } from './types';
import styles from '../AdjustmentsPanel.module.css';

const OUTPUTS = ['red', 'green', 'blue'] as const;

export function ChannelMixerControls({ node, onChange }: NodeControlProps<ChannelMixerNode>) {
  const { tabProps, panelProps } = useTabs(OUTPUTS, node.outputChannel, (ch) => onChange({ outputChannel: ch }));
  return (
    <div className={styles.sliders}>
      <div className={styles.channelTabs} role="tablist" aria-label="Output channel">
        {OUTPUTS.map((ch) => (
          <button key={ch} type="button" {...tabProps(ch)}
            className={`${styles.channelTab} ${node.outputChannel === ch ? styles.channelTabActive : ''}`}
            style={{ '--channel-color': ch === 'red' ? '#ff5e5e' : ch === 'green' ? '#5eff7e' : '#5e9eff' } as React.CSSProperties}
          >
            {ch.charAt(0).toUpperCase()}
          </button>
        ))}
      </div>
      <div className={styles.tabPanel} {...panelProps}>
      <Slider label="Red" value={node.red} min={-200} max={200} step={1} defaultValue={node.outputChannel === 'red' ? 100 : 0}
        onChange={(v) => onChange({ red: v })} />
      <Slider label="Green" value={node.green} min={-200} max={200} step={1} defaultValue={node.outputChannel === 'green' ? 100 : 0}
        onChange={(v) => onChange({ green: v })} />
      <Slider label="Blue" value={node.blue} min={-200} max={200} step={1} defaultValue={node.outputChannel === 'blue' ? 100 : 0}
        onChange={(v) => onChange({ blue: v })} />
      <Slider label="Constant" value={node.constant} min={-200} max={200} step={1} defaultValue={0}
        onChange={(v) => onChange({ constant: v })} />
      </div>
    </div>
  );
}
