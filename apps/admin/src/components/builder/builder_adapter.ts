/**
 * Builder Adapter — converts between BuilderBlock[] contract and Puck Data.
 *
 * Preserves block IDs and prop values so the existing save/load contract
 * (`meta.builder_data: BuilderBlock[]`) remains unchanged.
 */
import type { Data as PuckData, ComponentData } from '@puckeditor/core';
import type { BuilderBlock, BuilderBlockPropValue, BuilderBlockType } from '@typepress/shared-types';
import { builder_block_types, get_block_default_props } from './puck_config';

/** Puck root props used by the builder. Kept minimal; root is not persisted. */
export interface BuilderPuckRootProps {
  title: string;
  [key: string]: unknown;
}

/** Builder block types as a set for fast runtime validation. */
const BUILDER_BLOCK_TYPE_SET: ReadonlySet<string> = new Set<string>(builder_block_types);

/** Type guard for supported builder block types. */
function is_builder_block_type(value: string): value is BuilderBlockType {
  return BUILDER_BLOCK_TYPE_SET.has(value);
}

/** Type guard for serializable builder prop values. */
function is_builder_prop_value(value: unknown): value is BuilderBlockPropValue {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

/** Sanitizes an unknown props record into BuilderBlock props. */
function sanitize_builder_props(props: unknown): Record<string, BuilderBlockPropValue> {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return {};

  const sanitized: Record<string, BuilderBlockPropValue> = {};
  for (const [key, value] of Object.entries(props as Record<string, unknown>)) {
    // Skip Puck internal/slot fields; BuilderBlock props are flat primitives.
    if (key === 'id' || key === 'puck') continue;
    if (is_builder_prop_value(value)) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/** Builds a stable block id when source data is missing one. */
function create_block_id(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `block_${crypto.randomUUID()}`;
  }
  return `block_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Converts persisted BuilderBlock[] into Puck Data.
 * Unknown block types are skipped with a dev warning to avoid crashing the editor.
 */
export function builder_blocks_to_puck_data(blocks: readonly BuilderBlock[]): PuckData {
  const content: ComponentData[] = [];

  for (const block of blocks) {
    if (!is_builder_block_type(block.type)) {
      console.warn(`[builder_adapter] Skipping unknown block type: ${String(block.type)}`);
      continue;
    }

    const defaults = get_block_default_props(block.type);
    content.push({
      type: block.type,
      props: {
        ...defaults,
        ...sanitize_builder_props(block.props),
        id: block.id || create_block_id(),
      },
    });
  }

  return {
    root: { props: { title: '' } },
    content,
    zones: {},
  };
}

/**
 * Converts Puck Data back into persisted BuilderBlock[].
 * Preserves IDs, filters to known types, and keeps only serializable prop values.
 */
export function puck_data_to_builder_blocks(data: PuckData): BuilderBlock[] {
  const blocks: BuilderBlock[] = [];

  for (const item of data.content) {
    if (!is_builder_block_type(item.type)) {
      console.warn(`[builder_adapter] Skipping unknown Puck component type: ${String(item.type)}`);
      continue;
    }

    const props_record = item.props as Record<string, unknown>;
    const id_value = props_record.id;
    const id = typeof id_value === 'string' && id_value.length > 0 ? id_value : create_block_id();

    const defaults = get_block_default_props(item.type);
    const sanitized = sanitize_builder_props(props_record);

    // Merge defaults so missing props remain stable across editor versions.
    const props: Record<string, BuilderBlockPropValue> = { ...defaults, ...sanitized };

    blocks.push({ id, type: item.type, props });
  }

  return blocks;
}
