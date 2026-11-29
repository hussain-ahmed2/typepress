/**
 * Block Editor — Puck-based visual page builder.
 *
 * Preserves the external contract used by builder/content editors:
 * - accepts `initial_blocks` (BuilderBlock[])
 * - emits `onChange` with BuilderBlock[] for persistence
 *
 * Internally adapts BuilderBlock[] <-> Puck Data.
 */
'use client';

import { useCallback, useState } from 'react';
import { Puck, type Data as PuckData } from '@puckeditor/core';
import type { BuilderBlock } from '@typepress/shared-types';
import { builder_puck_config } from './puck_config';
import { builder_blocks_to_puck_data, puck_data_to_builder_blocks } from './builder_adapter';
import '@puckeditor/core/puck.css';
import './puck_overrides.css';

/** Serializable block model used by builder consumers. */
export type Block = BuilderBlock;

/** Props for the block editor. */
export interface BlockEditorProps {
  initial_blocks?: Block[];
  /** Called whenever blocks change, for persistence by parent. */
  onChange?: (blocks: Block[]) => void;
}

/**
 * Visual page builder backed by Puck.
 * Initializes from initial_blocks once; subsequent edits emit BuilderBlock[].
 */
export function BlockEditor({ initial_blocks = [], onChange }: BlockEditorProps) {
  const [puck_data, set_puck_data] = useState<PuckData>(() => builder_blocks_to_puck_data(initial_blocks));

  const handle_change = useCallback(
    (next_data: PuckData) => {
      set_puck_data(next_data);
      onChange?.(puck_data_to_builder_blocks(next_data));
    },
    [onChange],
  );

  return (
    <div className="tp-puck h-full min-h-[720px] w-full">
      <Puck
        config={builder_puck_config}
        data={puck_data}
        onChange={handle_change}
        headerTitle="Page Builder"
        iframe={{ enabled: false }}
        overrides={{
          headerActions: () => <></>,
        }}
      />
    </div>
  );
}
