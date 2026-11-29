/**
 * Builder Block Renderer — Safely renders persisted builder blocks on the public renderer.
 *
 * Security: renders text as React children (escaped), validates URLs, and restricts
 * style values to safe patterns to avoid dangerous HTML/CSS injection.
 *
 * Robustness: normalizes malformed/unknown/Puck-adapted builder data into safe typed
 * blocks so rendering never crashes on unexpected content meta shapes.
 */
import type { BuilderBlock, BuilderBlockPropValue, BuilderBlockType } from '@typepress/shared-types';

/** Allowed CSS color pattern: hex, rgb/rgba, hsl/hsla, or simple named colors. */
const SAFE_COLOR_PATTERN = /^(#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%\s]+\)|[a-zA-Z]{1,32})$/;

/** Allowed border styles for divider blocks. */
const SAFE_BORDER_STYLES = new Set(['solid', 'dashed', 'dotted', 'double', 'none']);

/** Known block types that the renderer can safely display. */
const BUILDER_BLOCK_TYPES = new Set<BuilderBlockType>(['heading', 'text', 'image', 'button', 'divider', 'container']);

/** Maximum number of blocks to render to avoid pathological payloads. */
const MAX_BUILDER_BLOCKS = 200;

/** Maximum nesting depth for container children to prevent stack overflow. */
const MAX_BUILDER_DEPTH = 10;

/** Type guard for primitive builder prop values. */
function is_builder_prop_value(value: unknown): value is BuilderBlockPropValue {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/** Type guard for plain object records. */
function is_record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Extracts a candidate block array from various builder_data shapes.
 * Supports current format (array), Puck-adapted objects ({ content: [...] }),
 * and common wrapper shapes ({ blocks: [...] }).
 */
function extract_builder_items(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!is_record(value)) return [];

  // Puck Data shape: { content: [...], root: {...}, zones?: {...} }
  if (Array.isArray(value.content) && value.content.length > 0) return value.content;
  // Alternate wrapper shapes seen in integrations/migrations.
  if (Array.isArray(value.blocks)) return value.blocks;
  if (Array.isArray(value.data)) return value.data;

  // Puck zones: flatten zone arrays when top-level content is empty/missing.
  if (is_record(value.zones)) {
    const zone_items: unknown[] = [];
    for (const zone_value of Object.values(value.zones)) {
      if (Array.isArray(zone_value)) {
        for (const entry of zone_value) zone_items.push(entry);
      }
    }
    if (zone_items.length > 0) return zone_items;
  }

  // If content exists but was empty, prefer it over falling through to single-block detection.
  if (Array.isArray(value.content)) return value.content;
  // Single block object.
  if (typeof value.type === 'string') return [value];

  return [];
}

/** Normalizes block type strings, including Puck-style capitalized names. */
function normalize_block_type(value: unknown): BuilderBlockType | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return BUILDER_BLOCK_TYPES.has(normalized as BuilderBlockType)
    ? (normalized as BuilderBlockType)
    : null;
}

/** Resolves a stable block id from current or Puck-adapted shapes. */
function resolve_block_id(record: Record<string, unknown>, props_source: Record<string, unknown>, index: number): string {
  if (typeof record.id === 'string' && record.id.trim().length > 0) return record.id;
  if (typeof props_source.id === 'string' && props_source.id.trim().length > 0) return props_source.id;
  if (typeof record.key === 'string' && record.key.trim().length > 0) return record.key;
  return `builder-block-${index}`;
}

/**
 * Extracts nested children from container-capable block shapes.
 * Supports `children` on the block and common slot-like prop arrays.
 */
function extract_nested_children(record: Record<string, unknown>, props_source: Record<string, unknown>): unknown[] {
  if (Array.isArray(record.children)) return record.children;

  // Puck slot-style props may carry arrays of component data.
  const slot_keys = ['children', 'content', 'blocks', 'items'] as const;
  for (const key of slot_keys) {
    const candidate = props_source[key];
    if (!Array.isArray(candidate)) continue;
    // Heuristic: treat as child blocks only when entries look block-like.
    if (candidate.some((entry) => is_record(entry) && typeof entry.type === 'string')) {
      return candidate;
    }
  }

  return [];
}

/** Sanitizes one builder block; returns null for invalid/unsafe entries. */
function sanitize_builder_block(value: unknown, index: number, depth: number): BuilderBlock | null {
  if (!is_record(value)) return null;

  const props_source = is_record(value.props) ? value.props : {};
  const type = normalize_block_type(value.type);
  if (!type) return null;

  const id = resolve_block_id(value, props_source, index);
  const props: Record<string, BuilderBlockPropValue> = {};

  for (const [key, prop_value] of Object.entries(props_source)) {
    // Skip internal/Puck metadata and slot payloads from primitive props.
    if (key === 'id' || key === 'children' || key === 'content' || key === 'blocks' || key === 'items') {
      // Preserve slot-like keys only when not used as children; checked below.
      if (key === 'id') continue;
    }
    if (is_builder_prop_value(prop_value)) {
      props[key] = prop_value;
    }
  }

  const block: BuilderBlock = { id, type, props };

  if (type === 'container' && depth < MAX_BUILDER_DEPTH) {
    const nested_items = extract_nested_children(value, props_source);
    if (nested_items.length > 0) {
      const children: BuilderBlock[] = [];
      for (let child_index = 0; child_index < nested_items.length; child_index += 1) {
        const child = sanitize_builder_block(nested_items[child_index], child_index, depth + 1);
        if (child) children.push(child);
        if (children.length >= MAX_BUILDER_BLOCKS) break;
      }
      if (children.length > 0) {
        block.children = children;
      }
    }
  }

  return block;
}

/**
 * Sanitizes unknown builder_data into safe typed blocks.
 * Used by the renderer because content meta comes from external/API data.
 */
export function sanitize_builder_blocks(value: unknown): BuilderBlock[] {
  const items = extract_builder_items(value);
  if (items.length === 0) return [];

  const blocks: BuilderBlock[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const block = sanitize_builder_block(items[index], index, 0);
    if (block) {
      blocks.push(block);
      if (blocks.length >= MAX_BUILDER_BLOCKS) break;
    }
  }

  return blocks;
}

function as_string(value: BuilderBlockPropValue | undefined, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function as_number(value: BuilderBlockPropValue | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Sanitizes CSS color values to prevent style injection. */
function sanitize_color(value: BuilderBlockPropValue | undefined, fallback: string): string {
  const color = as_string(value, fallback).trim();
  return SAFE_COLOR_PATTERN.test(color) ? color : fallback;
}

/** Allows only safe http(s) URLs or relative paths for links/images. */
function sanitize_url(value: BuilderBlockPropValue | undefined): string | null {
  const raw = as_string(value).trim();
  if (!raw) return null;
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

/** Clamps numeric values to a safe range. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Renders an array of builder blocks, ignoring unknown/invalid entries. */
export function BuilderBlocksRenderer({ blocks }: { blocks: readonly BuilderBlock[] }) {
  if (!Array.isArray(blocks) || blocks.length === 0) return null;

  return (
    <div className="space-y-4">
      {blocks.map((block, index) => (
        <BuilderBlockRenderer key={block.id || `block-${index}`} block={block} />
      ))}
    </div>
  );
}

/** Renders a single builder block with safe defaults. */
export function BuilderBlockRenderer({ block }: { block: BuilderBlock }) {
  if (!block || typeof block !== 'object') return null;

  const { type, props } = block;
  if (!props || typeof props !== 'object') return null;

  switch (type) {
    case 'heading': {
      const text_align = as_string(props.textAlign, 'left');
      const safe_align = text_align === 'center' || text_align === 'right' ? text_align : 'left';
      return (
        <h2
          className="font-bold"
          style={{
            fontSize: `${clamp(as_number(props.fontSize, 32), 12, 96)}px`,
            color: sanitize_color(props.color, '#1e293b'),
            textAlign: safe_align,
          }}
        >
          {as_string(props.text, 'Heading')}
        </h2>
      );
    }

    case 'text': {
      const text_align = as_string(props.textAlign, 'left');
      const safe_align = text_align === 'center' || text_align === 'right' ? text_align : 'left';
      return (
        <p
          className="leading-relaxed"
          style={{
            fontSize: `${clamp(as_number(props.fontSize, 16), 12, 72)}px`,
            color: sanitize_color(props.color, '#475569'),
            textAlign: safe_align,
          }}
        >
          {as_string(props.text, 'Text')}
        </p>
      );
    }

    case 'image': {
      const src = sanitize_url(props.src);
      const width = as_string(props.width, '100%').trim();
      const safe_width = /^\d{1,3}(?:%|px)$/.test(width) ? width : '100%';
      if (!src) {
        return (
          <div className="rounded-md border border-dashed border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
            Image unavailable
          </div>
        );
      }
      return (
        <img
          src={src}
          alt={as_string(props.alt, '')}
          style={{ width: safe_width }}
          className="rounded-md"
          loading="lazy"
        />
      );
    }

    case 'button': {
      const href = sanitize_url(props.link);
      const label = as_string(props.text, 'Button');
      const background_color = sanitize_color(props.color, '#2563eb');
      const border_radius = clamp(as_number(props.borderRadius, 6), 0, 50);
      const class_name = 'inline-flex rounded-md px-6 py-2.5 font-medium text-white transition-opacity hover:opacity-90';
      if (href) {
        return (
          <a href={href} className={class_name} style={{ backgroundColor: background_color, borderRadius: border_radius }} rel="noreferrer noopener">
            {label}
          </a>
        );
      }
      return (
        <span className={class_name} style={{ backgroundColor: background_color, borderRadius: border_radius }}>
          {label}
        </span>
      );
    }

    case 'divider': {
      const style = as_string(props.style, 'solid');
      const border_style = SAFE_BORDER_STYLES.has(style) ? style : 'solid';
      const thickness = clamp(as_number(props.thickness, 1), 1, 10);
      const margin = clamp(as_number(props.margin, 16), 0, 50);
      return (
        <hr
          style={{
            border: 'none',
            borderTop: `${thickness}px ${border_style} ${sanitize_color(props.color, '#e2e8f0')}`,
            marginTop: `${margin}px`,
            marginBottom: `${margin}px`,
          }}
        />
      );
    }

    case 'container': {
      const children = Array.isArray(block.children) ? block.children : [];
      return (
        <div
          style={{
            background: sanitize_color(props.background, '#f8fafc'),
            padding: `${clamp(as_number(props.padding, 16), 0, 100)}px`,
            minHeight: '60px',
          }}
          className="rounded-md border border-dashed border-border"
        >
          {children.length > 0 ? (
            <div className="space-y-4">
              {children.map((child, index) => (
                <BuilderBlockRenderer key={child.id || `${block.id}-child-${index}`} block={child} />
              ))}
            </div>
          ) : null}
        </div>
      );
    }

    default:
      return null; // Unknown block types are ignored for safety/forward compatibility.
  }
}
