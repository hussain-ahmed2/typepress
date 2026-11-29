/**
 * Builder adapter and Puck config tests.
 *
 * Verifies the BuilderBlock[] <-> Puck Data contract remains stable.
 */
import { describe, expect, it, vi } from 'vitest';
import type { BuilderBlock } from '@typepress/shared-types';
import { builder_blocks_to_puck_data, puck_data_to_builder_blocks } from '../builder_adapter';
import { builder_block_default_props, builder_block_types, builder_puck_config } from '../puck_config';

describe('builder_puck_config', () => {
  it('registers all 6 builder block types', () => {
    expect(builder_block_types).toEqual(['heading', 'text', 'image', 'button', 'divider', 'container']);
    expect(Object.keys(builder_puck_config.components)).toHaveLength(6);
    for (const type of builder_block_types) {
      expect(builder_puck_config.components[type]).toBeDefined();
    }
  });

  it('has default props for every block type', () => {
    for (const type of builder_block_types) {
      expect(builder_block_default_props[type]).toBeDefined();
      expect(typeof builder_block_default_props[type]).toBe('object');
    }
  });
});

describe('builder_blocks_to_puck_data', () => {
  it('maps BuilderBlock[] to Puck content and preserves ids/props', () => {
    const blocks: BuilderBlock[] = [
      { id: 'b1', type: 'heading', props: { text: 'Hello', fontSize: 40, color: '#111111', textAlign: 'center' } },
      { id: 'b2', type: 'text', props: { text: 'Body' } },
    ];

    const data = builder_blocks_to_puck_data(blocks);

    expect(data.content).toHaveLength(2);
    expect(data.content[0]).toMatchObject({
      type: 'heading',
      props: { id: 'b1', text: 'Hello', fontSize: 40, color: '#111111', textAlign: 'center' },
    });
    expect(data.content[1]).toMatchObject({
      type: 'text',
      props: { id: 'b2', text: 'Body' },
    });
  });

  it('skips unknown block types without crashing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const blocks = [
      { id: 'b1', type: 'heading', props: { text: 'ok' } },
      { id: 'b2', type: 'unknown', props: { foo: 'bar' } },
    ] as unknown as BuilderBlock[];

    const data = builder_blocks_to_puck_data(blocks);

    expect(data.content).toHaveLength(1);
    expect(data.content[0]?.type).toBe('heading');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('puck_data_to_builder_blocks', () => {
  it('maps Puck data back to BuilderBlock[] with serializable props only', () => {
    const data = builder_blocks_to_puck_data([
      { id: 'b1', type: 'button', props: { text: 'Go', color: '#ff0000', borderRadius: 8, link: '/x' } },
    ]);

    // Inject a non-serializable/internal prop to ensure it is filtered out.
    const first = data.content[0];
    if (first) {
      (first.props as Record<string, unknown>).puck = { internal: true };
      (first.props as Record<string, unknown>).bad = { nested: true };
    }

    const blocks = puck_data_to_builder_blocks(data);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({
      id: 'b1',
      type: 'button',
      props: { text: 'Go', color: '#ff0000', borderRadius: 8, link: '/x' },
    });
  });

  it('skips unknown Puck component types without crashing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const data = {
      root: { props: {} },
      content: [
        { type: 'heading', props: { id: 'h1', text: 'Hi', fontSize: 32, color: '#000', textAlign: 'left' } },
        { type: 'legacy_widget', props: { id: 'x1', foo: 'bar' } },
      ],
      zones: {},
    };

    const blocks = puck_data_to_builder_blocks(data as unknown as Parameters<typeof puck_data_to_builder_blocks>[0]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.type).toBe('heading');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
