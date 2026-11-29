/**
 * Puck Config — maps BuilderBlock types to Puck component definitions.
 *
 * Keeps defaults/fields aligned with the existing builder contract so saved
 * BuilderBlock[] data remains compatible across the editor migration.
 */
import type { ReactElement } from 'react';
import type { Config, CustomField } from '@puckeditor/core';
import type { BuilderBlockPropValue, BuilderBlockType } from '@typepress/shared-types';

/** Text alignment options shared by heading/text blocks. */
const TEXT_ALIGN_OPTIONS = [
  { label: 'Left', value: 'left' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
] as const;

/** Divider style options. */
const DIVIDER_STYLE_OPTIONS = [
  { label: 'Solid', value: 'solid' },
  { label: 'Dashed', value: 'dashed' },
  { label: 'Dotted', value: 'dotted' },
] as const;

/** Custom Puck field for color picking with hex text fallback. */
function color_field(label: string): CustomField<string> {
  return {
    type: 'custom',
    label,
    render: ({ value, onChange, id }) => {
      const string_value = typeof value === 'string' ? value : '';
      const picker_value = /^#[0-9a-fA-F]{6}$/.test(string_value) ? string_value : '#000000';
      return (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            id={id}
            type="color"
            value={picker_value}
            onChange={(event) => onChange(event.target.value)}
            aria-label={`${label} color picker`}
            style={{ width: 44, height: 36, padding: 2, border: '1px solid var(--puck-color-grey-04)', borderRadius: 4 }}
          />
          <input
            type="text"
            value={string_value}
            onChange={(event) => onChange(event.target.value)}
            aria-label={`${label} value`}
            style={{
              flex: 1,
              height: 36,
              padding: '0 10px',
              border: '1px solid var(--puck-color-grey-04)',
              borderRadius: 4,
              fontFamily: 'monospace',
              fontSize: 12,
            }}
          />
        </div>
      );
    },
  };
}

/** Props for heading blocks in Puck. */
export interface HeadingBlockProps {
  text: string;
  fontSize: number;
  color: string;
  textAlign: 'left' | 'center' | 'right';
}

/** Props for text blocks in Puck. */
export interface TextBlockProps {
  text: string;
  fontSize: number;
  color: string;
  textAlign: 'left' | 'center' | 'right';
}

/** Props for image blocks in Puck. */
export interface ImageBlockProps {
  src: string;
  alt: string;
  width: string;
}

/** Props for button blocks in Puck. */
export interface ButtonBlockProps {
  text: string;
  color: string;
  borderRadius: number;
  link: string;
}

/** Props for divider blocks in Puck. */
export interface DividerBlockProps {
  style: 'solid' | 'dashed' | 'dotted';
  color: string;
  thickness: number;
  margin: number;
}

/** Props for container blocks in Puck. */
export interface ContainerBlockProps {
  background: string;
  padding: number;
}

/** Map of builder block type to Puck component props. */
export interface BuilderPuckPropsMap {
  heading: HeadingBlockProps;
  text: TextBlockProps;
  image: ImageBlockProps;
  button: ButtonBlockProps;
  divider: DividerBlockProps;
  container: ContainerBlockProps;
}

/** Supported builder block types in display/order form. */
export const builder_block_types: readonly BuilderBlockType[] = [
  'heading',
  'text',
  'image',
  'button',
  'divider',
  'container',
] as const;

/** Default props per builder block type, kept in sync with legacy block_types. */
export const builder_block_default_props: { [K in BuilderBlockType]: Record<string, BuilderBlockPropValue> } = {
  heading: { text: 'Heading', fontSize: 32, color: '#1e293b', textAlign: 'left' },
  text: { text: 'Text content', fontSize: 16, color: '#475569', textAlign: 'left' },
  image: { src: '', alt: 'Image', width: '100%' },
  button: { text: 'Button', color: '#2563eb', borderRadius: 6, link: '' },
  divider: { style: 'solid', color: '#e2e8f0', thickness: 1, margin: 16 },
  container: { background: '#f8fafc', padding: 16 },
};

/** Returns default props for a known builder block type. */
export function get_block_default_props(type: BuilderBlockType): Record<string, BuilderBlockPropValue> {
  return { ...builder_block_default_props[type] };
}

/** Puck config for the Typepress builder. */
export const builder_puck_config: Config<BuilderPuckPropsMap> = {
  categories: {
    basic: {
      title: 'Basic',
      components: ['heading', 'text', 'image', 'button'],
    },
    layout: {
      title: 'Layout',
      components: ['divider', 'container'],
    },
  },
  components: {
    heading: {
      label: 'Heading',
      defaultProps: {
        text: 'Heading',
        fontSize: 32,
        color: '#1e293b',
        textAlign: 'left',
      },
      fields: {
        text: { type: 'textarea', label: 'Text' },
        fontSize: { type: 'number', label: 'Font Size', min: 12, max: 96 },
        color: color_field('Color'),
        textAlign: {
          type: 'select',
          label: 'Alignment',
          options: [...TEXT_ALIGN_OPTIONS],
        },
      },
      render: ({ text, fontSize, color, textAlign }): ReactElement => (
        <h2
          style={{
            fontSize: `${fontSize}px`,
            color,
            textAlign,
            fontWeight: 700,
            margin: 0,
            lineHeight: 1.2,
          }}
        >
          {text || 'Heading'}
        </h2>
      ),
    },
    text: {
      label: 'Text',
      defaultProps: {
        text: 'Text content',
        fontSize: 16,
        color: '#475569',
        textAlign: 'left',
      },
      fields: {
        text: { type: 'textarea', label: 'Text' },
        fontSize: { type: 'number', label: 'Font Size', min: 12, max: 72 },
        color: color_field('Color'),
        textAlign: {
          type: 'select',
          label: 'Alignment',
          options: [...TEXT_ALIGN_OPTIONS],
        },
      },
      render: ({ text, fontSize, color, textAlign }): ReactElement => (
        <p
          style={{
            fontSize: `${fontSize}px`,
            color,
            textAlign,
            margin: 0,
            lineHeight: 1.6,
          }}
        >
          {text || 'Text'}
        </p>
      ),
    },
    image: {
      label: 'Image',
      defaultProps: {
        src: '',
        alt: 'Image',
        width: '100%',
      },
      fields: {
        src: { type: 'text', label: 'Image URL' },
        alt: { type: 'text', label: 'Alt Text' },
        width: { type: 'text', label: 'Width' },
      },
      render: ({ src, alt, width }): ReactElement =>
        src ? (
          <img
            src={src}
            alt={alt || ''}
            style={{ width: width || '100%', maxWidth: '100%', height: 'auto', borderRadius: 6, display: 'block' }}
          />
        ) : (
          <div
            style={{
              border: '2px dashed var(--puck-color-grey-04)',
              borderRadius: 6,
              padding: '48px 16px',
              textAlign: 'center',
              color: 'var(--puck-color-grey-05)',
              fontSize: 14,
              background: 'var(--puck-color-grey-10)',
            }}
          >
            Add an image URL in the settings panel
          </div>
        ),
    },
    button: {
      label: 'Button',
      defaultProps: {
        text: 'Button',
        color: '#2563eb',
        borderRadius: 6,
        link: '',
      },
      fields: {
        text: { type: 'text', label: 'Text' },
        color: color_field('Color'),
        borderRadius: { type: 'number', label: 'Border Radius', min: 0, max: 50 },
        link: { type: 'text', label: 'Link URL' },
      },
      render: ({ text, color, borderRadius, link }): ReactElement => {
        const style: React.CSSProperties = {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '10px 24px',
          fontWeight: 500,
          color: '#ffffff',
          backgroundColor: color || '#2563eb',
          borderRadius: `${borderRadius}px`,
          textDecoration: 'none',
          fontSize: 14,
          lineHeight: 1.2,
        };
        return link ? (
          <a href={link} style={style} onClick={(event) => event.preventDefault()}>
            {text || 'Button'}
          </a>
        ) : (
          <span style={style}>{text || 'Button'}</span>
        );
      },
    },
    divider: {
      label: 'Divider',
      defaultProps: {
        style: 'solid',
        color: '#e2e8f0',
        thickness: 1,
        margin: 16,
      },
      fields: {
        style: {
          type: 'select',
          label: 'Style',
          options: [...DIVIDER_STYLE_OPTIONS],
        },
        color: color_field('Color'),
        thickness: { type: 'number', label: 'Thickness', min: 1, max: 10 },
        margin: { type: 'number', label: 'Margin', min: 0, max: 50 },
      },
      render: ({ style, color, thickness, margin }): ReactElement => (
        <hr
          style={{
            border: 'none',
            borderTop: `${thickness}px ${style} ${color}`,
            margin: `${margin}px 0`,
          }}
        />
      ),
    },
    container: {
      label: 'Container',
      defaultProps: {
        background: '#f8fafc',
        padding: 16,
      },
      fields: {
        background: color_field('Background'),
        padding: { type: 'number', label: 'Padding', min: 0, max: 100 },
      },
      render: ({ background, padding }): ReactElement => (
        <div
          style={{
            background,
            padding: `${padding}px`,
            minHeight: 60,
            borderRadius: 6,
            border: '1px dashed var(--puck-color-grey-04)',
          }}
        >
          <p style={{ margin: 0, textAlign: 'center', color: 'var(--puck-color-grey-05)', fontSize: 13 }}>
            Container — nesting not yet supported in this editor version
          </p>
        </div>
      ),
    },
  },
};
