/**
 * Media Service — Business logic for media upload, listing, and deletion.
 *
 * Upload pipeline:
 *   1. Validate file size/type, sniff magic bytes, and enforce image dimension limits.
 *   2. For images, normalize via Sharp (auto-orient, constrain max dimensions).
 *   3. Store file through the configured StorageAdapter (local or S3/MinIO).
 *   4. Persist media metadata in the database.
 *   5. On DB failure, best-effort cleanup of stored object.
 *
 * Security notes:
 * - Client MIME type is never trusted alone; content signatures/sanity checks are enforced.
 * - Storage keys are normalized and constrained to the media/ prefix.
 * - No remote URL fetching exists in this upload pipeline (SSRF not applicable here).
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { db, media } from '@typepress/db';
import { count, desc, eq } from 'drizzle-orm';
import type { ApiResponse, MediaVariant, PaginatedResponse } from '@typepress/shared-types';
import { get_storage_adapter, type StorageAdapter } from '../../infrastructure/storage';
import {
  image_service,
  IMAGE_VARIANT_SPECS,
  type GeneratedImageVariant,
  type ImageService,
} from '../../infrastructure/image_service';
import type { ListMediaQuery } from './media.validators';

export interface MediaRecord {
  id: string;
  filename: string;
  mimetype: string;
  size: number;
  url: string;
  storage_key: string | null;
  width: number | null;
  height: number | null;
  variants: MediaVariant[];
  uploader_id: string;
  created_at: Date;
}

export interface UploadMediaFile {
  filename: string;
  mimetype: string;
  buffer: Buffer;
}

export interface MediaServiceDependencies {
  storage: StorageAdapter;
  images: ImageService;
}

/** Maximum upload size (10 MB). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Maximum allowed image dimension (width or height) to reduce decompression-bomb risk. */
export const MAX_IMAGE_DIMENSION = 12_000;

/** Maximum allowed image pixel count (width * height). */
export const MAX_IMAGE_PIXELS = 80_000_000;

/** Storage key prefix enforced for media objects. */
const MEDIA_STORAGE_KEY_PREFIX = 'media/';

const ALLOWED_MIME_TYPES = new Set<string>([
  // Images
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  // Documents
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  // Audio/Video (common CMS uploads)
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

/** Magic-byte signatures for file types with stable binary headers. */
const MAGIC_SIGNATURES: Array<{ mimetype: string; bytes: number[]; offset?: number }> = [
  { mimetype: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { mimetype: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { mimetype: 'image/gif', bytes: [0x47, 0x49, 0x46, 0x38] },
  { mimetype: 'image/webp', bytes: [0x57, 0x45, 0x42, 0x50], offset: 8 }, // "WEBP" in RIFF container
  { mimetype: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  { mimetype: 'audio/wav', bytes: [0x57, 0x41, 0x56, 0x45], offset: 8 }, // "WAVE" in RIFF container
  { mimetype: 'audio/ogg', bytes: [0x4f, 0x67, 0x67, 0x53] }, // "OggS"
  { mimetype: 'video/webm', bytes: [0x1a, 0x45, 0xdf, 0xa3] }, // EBML header
];

export class MediaService {
  private readonly storage: StorageAdapter;
  private readonly images: ImageService;

  constructor(dependencies?: Partial<MediaServiceDependencies>) {
    this.storage = dependencies?.storage ?? get_storage_adapter();
    this.images = dependencies?.images ?? image_service;
  }

  /** List media with pagination, ordered by newest first. */
  async list(query: ListMediaQuery): Promise<PaginatedResponse<MediaRecord>> {
    const { page, limit } = query;
    const skip = (page - 1) * limit;

    const [items, count_rows] = await Promise.all([
      db
        .select()
        .from(media)
        .orderBy(desc(media.created_at))
        .limit(limit)
        .offset(skip),
      db.select({ total: count() }).from(media),
    ]);

    const total = Number(count_rows[0]?.total ?? 0);

    return {
      success: true,
      data: items.map(to_media_record),
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    };
  }

  /** Upload a file, store it, generate image variants, and persist media metadata. */
  async upload_file(file: UploadMediaFile, uploader_id: string): Promise<ApiResponse<MediaRecord>> {
    const validation_error = validate_upload_file(file);
    if (validation_error) {
      return { success: false, error: validation_error };
    }

    const safe_filename = sanitize_filename(file.filename);
    const normalized_mimetype = normalize_mimetype(file.mimetype, safe_filename);

    const mimetype_error = validate_mimetype(normalized_mimetype);
    if (mimetype_error) {
      return { success: false, error: mimetype_error };
    }

    const sniff_error = validate_magic_bytes(file.buffer, normalized_mimetype);
    if (sniff_error) {
      return { success: false, error: sniff_error };
    }

    const content_error = validate_file_content(file.buffer, normalized_mimetype);
    if (content_error) {
      return { success: false, error: content_error };
    }

    let processed_buffer = file.buffer;
    let processed_mimetype = normalized_mimetype;
    let width: number | null = null;
    let height: number | null = null;

    const should_process_image =
      is_image_mimetype(processed_mimetype) && processed_mimetype !== 'image/svg+xml';
    if (should_process_image) {
      try {
        const metadata = await this.images.get_metadata(file.buffer);
        const dimension_error = validate_image_dimensions(metadata.width, metadata.height);
        if (dimension_error) {
          return { success: false, error: dimension_error };
        }

        const processed = await this.images.process_upload_image(file.buffer);
        const processed_dimension_error = validate_image_dimensions(processed.width, processed.height);
        if (processed_dimension_error) {
          return { success: false, error: processed_dimension_error };
        }

        processed_buffer = processed.buffer;
        width = processed.width ?? null;
        height = processed.height ?? null;
        // Keep original mimetype; Sharp preserves format unless explicitly changed.
        if (processed.format) {
          const mapped = map_sharp_format_to_mimetype(processed.format);
          if (mapped) processed_mimetype = mapped;
        }
      } catch {
        return {
          success: false,
          error: { code: 'INVALID_IMAGE', message: 'Uploaded image could not be processed' },
        };
      }
    }

    const storage_key = create_storage_key(safe_filename);
    const storage_key_error = assert_media_storage_key(storage_key);
    if (storage_key_error) {
      return { success: false, error: storage_key_error };
    }

    let stored: { key: string; url: string };
    try {
      stored = await this.storage.upload({
        key: storage_key,
        buffer: processed_buffer,
        mimetype: processed_mimetype,
      });
    } catch {
      return {
        success: false,
        error: {
          code: 'STORAGE_ERROR',
          message: 'Failed to store uploaded file',
        },
      };
    }

    let variants: MediaVariant[] = [];
    if (should_process_image) {
      const variants_result = await this.generate_and_store_variants(processed_buffer, storage_key);
      if (!variants_result.success) {
        // Cleanup original when variant generation/storage fails to avoid partial uploads.
        await this.storage.delete(stored.key).catch(() => undefined);
        await this.delete_stored_keys(variants_result.uploaded_keys);
        return { success: false, error: variants_result.error };
      }
      variants = variants_result.variants;
    }

    try {
      const [created_media] = await db
        .insert(media)
        .values({
          id: randomUUID(),
          filename: safe_filename,
          mimetype: processed_mimetype,
          size: processed_buffer.length,
          url: stored.url,
          storage_key: stored.key,
          width,
          height,
          // Media variants are persisted as JSONB; MediaVariant[] is a typed subset.
          variants: variants as unknown[],
          uploader_id,
        })
        .returning();

      if (!created_media) {
        throw new Error('Insert returned no media row');
      }

      return { success: true, data: to_media_record(created_media) };
    } catch {
      // Best-effort cleanup so storage does not accumulate orphaned objects.
      await this.storage.delete(stored.key).catch(() => undefined);
      await this.delete_stored_keys(variants.map((variant) => variant.key));
      return {
        success: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to persist media record',
        },
      };
    }
  }

  /** Generate image variants, upload them, and return variant metadata. */
  private async generate_and_store_variants(
    source_buffer: Buffer,
    original_storage_key: string,
  ): Promise<
    | { success: true; variants: MediaVariant[] }
    | { success: false; error: NonNullable<ApiResponse['error']>; uploaded_keys: string[] }
  > {
    let generated: GeneratedImageVariant[];
    try {
      generated = await this.images.generate_variants(source_buffer, IMAGE_VARIANT_SPECS);
    } catch {
      return {
        success: false,
        error: {
          code: 'INVALID_IMAGE',
          message: 'Failed to generate image variants',
        },
        uploaded_keys: [],
      };
    }

    const uploaded_keys: string[] = [];
    const variants: MediaVariant[] = [];

    for (const variant of generated) {
      const variant_key = create_variant_storage_key(original_storage_key, variant.name, variant.format);
      const key_error = assert_media_storage_key(variant_key);
      if (key_error) {
        return {
          success: false,
          error: key_error,
          uploaded_keys,
        };
      }

      try {
        const stored = await this.storage.upload({
          key: variant_key,
          buffer: variant.buffer,
          mimetype: variant.mimetype,
        });
        uploaded_keys.push(stored.key);
        variants.push({
          name: variant.name,
          key: stored.key,
          url: stored.url,
          width: variant.width,
          height: variant.height,
          size: variant.size,
          mimetype: variant.mimetype,
        });
      } catch {
        return {
          success: false,
          error: {
            code: 'STORAGE_ERROR',
            message: 'Failed to store image variant',
          },
          uploaded_keys,
        };
      }
    }

    return { success: true, variants };
  }

  /** Best-effort deletion for a list of storage keys (used for rollback/cleanup). */
  private async delete_stored_keys(keys: string[]): Promise<void> {
    await Promise.all(keys.map(async (key) => {
      await this.storage.delete(key).catch(() => undefined);
    }));
  }

  /** Delete a media record and all stored objects (original + variants). */
  async delete(id: string): Promise<ApiResponse<{ message: string }>> {
    const [existing] = await db.select().from(media).where(eq(media.id, id)).limit(1);
    if (!existing) {
      return {
        success: false,
        error: { code: 'NOT_FOUND', message: 'Media not found' },
      };
    }

    const variant_records = normalize_media_variants(existing.variants);
    const storage_keys = collect_media_storage_keys(existing.storage_key, existing.url, variant_records);
    const storage_error = await this.delete_storage_keys_strict(storage_keys);
    if (storage_error) {
      return { success: false, error: storage_error };
    }

    await db.delete(media).where(eq(media.id, id));
    return { success: true, data: { message: 'Media deleted' } };
  }

  /**
   * Delete storage keys and return an error if any deletion fails.
   * Used by media deletion where DB record should remain when storage cleanup fails.
   */
  private async delete_storage_keys_strict(keys: string[]): Promise<ApiResponse['error'] | null> {
    let has_failures = false;

    for (const key of keys) {
      const key_error = assert_media_storage_key(key);
      if (key_error) {
        has_failures = true;
        continue;
      }

      try {
        await this.storage.delete(key);
      } catch {
        has_failures = true;
      }
    }

    if (has_failures) {
      return {
        code: 'STORAGE_ERROR',
        message: 'Failed to delete one or more stored files',
      };
    }

    return null;
  }
}

/** Raw media row shape selected by Drizzle that we normalize into API records. */
interface MediaDatabaseRow {
  id: string;
  filename: string;
  mimetype: string;
  size: number;
  url: string;
  storage_key: string | null;
  width: number | null;
  height: number | null;
  variants: unknown;
  uploader_id: string;
  created_at: Date;
}

/** Convert a Drizzle media row into a typed API media record. */
function to_media_record(row: MediaDatabaseRow): MediaRecord {
  return {
    id: row.id,
    filename: row.filename,
    mimetype: row.mimetype,
    size: row.size,
    url: row.url,
    storage_key: row.storage_key,
    width: row.width,
    height: row.height,
    variants: normalize_media_variants(row.variants),
    uploader_id: row.uploader_id,
    created_at: row.created_at,
  };
}

/** Normalize untyped JSONB variants from DB into a safe, typed variant array. */
function normalize_media_variants(value: unknown): MediaVariant[] {
  if (!Array.isArray(value)) return [];

  const variants: MediaVariant[] = [];
  for (const entry of value) {
    const variant = normalize_media_variant(entry);
    if (variant) variants.push(variant);
  }
  return variants;
}

/** Validate and normalize a single variant object from JSON storage. */
function normalize_media_variant(value: unknown): MediaVariant | null {
  if (!is_json_record(value)) return null;

  const name = typeof value.name === 'string' ? value.name : null;
  const key = typeof value.key === 'string' ? value.key : null;
  const url = typeof value.url === 'string' ? value.url : null;
  const width = typeof value.width === 'number' && Number.isFinite(value.width) ? value.width : null;
  const height = typeof value.height === 'number' && Number.isFinite(value.height) ? value.height : null;
  const size = typeof value.size === 'number' && Number.isFinite(value.size) ? value.size : null;
  const mimetype = typeof value.mimetype === 'string' ? value.mimetype : null;

  if (!name || !key || !url || width === null || height === null || size === null || !mimetype) {
    return null;
  }

  return { name, key, url, width, height, size, mimetype };
}

function is_json_record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validate_upload_file(file: UploadMediaFile): ApiResponse['error'] | null {
  if (!file.filename || file.filename.trim().length === 0) {
    return { code: 'INVALID_FILE', message: 'Filename is required' };
  }
  if (!file.mimetype || file.mimetype.trim().length === 0) {
    return { code: 'INVALID_FILE', message: 'MIME type is required' };
  }
  if (!Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    return { code: 'INVALID_FILE', message: 'File content is empty' };
  }
  if (file.buffer.length > MAX_UPLOAD_BYTES) {
    return {
      code: 'FILE_TOO_LARGE',
      message: `File exceeds maximum size of ${MAX_UPLOAD_BYTES} bytes`,
    };
  }
  return null;
}

function validate_mimetype(mimetype: string): ApiResponse['error'] | null {
  if (!ALLOWED_MIME_TYPES.has(mimetype)) {
    return {
      code: 'UNSUPPORTED_FILE_TYPE',
      message: `File type "${mimetype}" is not allowed`,
    };
  }
  return null;
}

/** Validate file content signatures/sanity. Never trust client MIME type alone. */
function validate_magic_bytes(buffer: Buffer, mimetype: string): ApiResponse['error'] | null {
  if (mimetype === 'image/webp') {
    return is_riff_type(buffer, 'WEBP')
      ? null
      : invalid_file_type_error();
  }

  if (mimetype === 'audio/wav') {
    return is_riff_type(buffer, 'WAVE')
      ? null
      : invalid_file_type_error();
  }

  if (mimetype === 'image/avif') {
    return is_avif_buffer(buffer) ? null : invalid_file_type_error();
  }

  if (mimetype === 'video/mp4' || mimetype === 'video/quicktime') {
    return is_iso_media_type(buffer, mimetype) ? null : invalid_file_type_error();
  }

  if (mimetype === 'audio/mpeg') {
    return is_mp3_buffer(buffer) ? null : invalid_file_type_error();
  }

  if (mimetype === 'image/svg+xml') {
    return is_probable_svg(buffer) ? null : invalid_file_type_error();
  }

  if (is_text_like_mimetype(mimetype)) {
    return is_probable_text(buffer) ? null : invalid_file_type_error();
  }

  const signature = MAGIC_SIGNATURES.find((entry) => entry.mimetype === mimetype);
  if (!signature) {
    // Unknown signature for an allowlisted type; reject to avoid trusting MIME alone.
    return invalid_file_type_error();
  }

  const offset = signature.offset ?? 0;
  if (buffer.length < offset + signature.bytes.length) {
    return { code: 'INVALID_FILE', message: 'File content is too small for declared type' };
  }

  const matches = signature.bytes.every((byte, index) => buffer[offset + index] === byte);
  return matches ? null : invalid_file_type_error();
}

/** Additional content checks for formats that need structural/safety validation. */
function validate_file_content(buffer: Buffer, mimetype: string): ApiResponse['error'] | null {
  if (mimetype === 'image/svg+xml') {
    if (!is_safe_svg(buffer)) {
      return {
        code: 'INVALID_FILE_TYPE',
        message: 'SVG content contains disallowed active markup',
      };
    }
  }

  if (mimetype === 'application/json') {
    const text = buffer.toString('utf8');
    try {
      JSON.parse(text);
    } catch {
      return { code: 'INVALID_FILE_TYPE', message: 'JSON file content is invalid' };
    }
  }

  return null;
}

/** Enforce maximum image dimensions and pixel count to reduce decompression-bomb risk. */
function validate_image_dimensions(
  width: number | undefined,
  height: number | undefined,
): ApiResponse['error'] | null {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) {
    return { code: 'INVALID_IMAGE', message: 'Image dimensions could not be determined' };
  }

  if (width <= 0 || height <= 0) {
    return { code: 'INVALID_IMAGE', message: 'Image dimensions are invalid' };
  }

  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    return {
      code: 'INVALID_IMAGE',
      message: `Image dimensions exceed maximum allowed size of ${MAX_IMAGE_DIMENSION}px`,
    };
  }

  if (width * height > MAX_IMAGE_PIXELS) {
    return {
      code: 'INVALID_IMAGE',
      message: 'Image pixel count exceeds maximum allowed limit',
    };
  }

  return null;
}

/** Ensure storage keys stay within the media scope and are path-safe. */
function assert_media_storage_key(key: string): ApiResponse['error'] | null {
  const normalized = normalize_media_storage_key(key);
  if (!normalized) {
    return { code: 'INVALID_FILE', message: 'Invalid storage key' };
  }
  return null;
}

function normalize_media_storage_key(key: string): string | null {
  const trimmed = key.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return null;
  if (trimmed.includes('\0') || trimmed.includes('\\')) return null;
  if (trimmed.startsWith('/') || trimmed.startsWith('../') || trimmed.includes('/../')) return null;

  const segments = trimmed.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    return null;
  }
  if (segments[0] !== MEDIA_STORAGE_KEY_PREFIX.slice(0, -1)) return null;
  if (!/^[a-zA-Z0-9._/-]+$/.test(trimmed)) return null;

  return trimmed;
}

function invalid_file_type_error(): ApiResponse['error'] {
  return {
    code: 'INVALID_FILE_TYPE',
    message: 'File content does not match declared MIME type',
  };
}

function is_riff_type(buffer: Buffer, expected_form: 'WEBP' | 'WAVE'): boolean {
  if (buffer.length < 12) return false;
  const riff = buffer.toString('ascii', 0, 4) === 'RIFF';
  const form = buffer.toString('ascii', 8, 12) === expected_form;
  return riff && form;
}

function is_iso_media_type(buffer: Buffer, mimetype: 'video/mp4' | 'video/quicktime'): boolean {
  if (buffer.length < 12) return false;
  const box_type = buffer.toString('ascii', 4, 8);
  if (box_type !== 'ftyp') return false;
  const brand = buffer.toString('ascii', 8, 12).toLowerCase();

  if (mimetype === 'video/quicktime') {
    return brand === 'qt  ' || brand.startsWith('qt');
  }

  // Common MP4/ISOBMFF brands. Keep permissive enough for valid mp4 variants.
  const mp4_brands = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'mmp4', 'msnv', 'avc1', 'dash']);
  return mp4_brands.has(brand) || brand.startsWith('mp4');
}

function is_avif_buffer(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  const box_type = buffer.toString('ascii', 4, 8);
  if (box_type !== 'ftyp') return false;
  const brand = buffer.toString('ascii', 8, 12).toLowerCase();
  const allowed_brands = new Set(['avif', 'avis', 'mif1', 'msf1']);
  if (allowed_brands.has(brand)) return true;

  // Some AVIF files include compatible brands later in ftyp box.
  const ftyp_size = buffer.readUInt32BE(0);
  const scan_end = Math.min(buffer.length, ftyp_size > 16 ? ftyp_size : 64);
  const header = buffer.toString('latin1', 0, scan_end).toLowerCase();
  return header.includes('avif') || header.includes('avis');
}

function is_mp3_buffer(buffer: Buffer): boolean {
  if (buffer.length < 3) return false;
  // ID3v2 tag header
  if (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) return true;
  // MPEG audio frame sync: 11 bits set + MPEG audio layer/version bits.
  if (buffer.length < 2) return false;
  const first = buffer[0];
  const second = buffer[1];
  if (first === undefined || second === undefined) return false;
  return first === 0xff && (second & 0xe0) === 0xe0 && (second & 0x18) !== 0x08;
}

function is_text_like_mimetype(mimetype: string): boolean {
  return (
    mimetype === 'text/plain' ||
    mimetype === 'text/csv' ||
    mimetype === 'text/markdown' ||
    mimetype === 'application/json'
  );
}

function is_probable_text(buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  // Reject NUL bytes and excessive control chars in text formats.
  let control_count = 0;
  for (let index = 0; index < buffer.length; index += 1) {
    const byte = buffer[index];
    if (byte === undefined) continue;
    if (byte === 0) return false;
    const is_allowed_control = byte === 9 || byte === 10 || byte === 13;
    const is_control = byte < 32 && !is_allowed_control;
    if (is_control) control_count += 1;
  }
  return control_count / buffer.length < 0.02;
}

function is_probable_svg(buffer: Buffer): boolean {
  if (!is_probable_text(buffer)) return false;
  const head = buffer.subarray(0, 1024).toString('utf8').trim().toLowerCase();
  return head.includes('<svg') || (head.startsWith('<?xml') && head.includes('<svg'));
}

function is_safe_svg(buffer: Buffer): boolean {
  if (!is_probable_svg(buffer)) return false;
  const content = buffer.toString('utf8').toLowerCase();

  // Disallow active/dangerous SVG constructs.
  const disallowed_patterns: RegExp[] = [
    /<script[\s>]/i,
    /<foreignobject[\s>]/i,
    /\son[a-z]+\s*=/i, // event handlers
    /javascript:/i,
    /data:text\/html/i,
    /<iframe[\s>]/i,
    /<object[\s>]/i,
    /<embed[\s>]/i,
    /<link[\s>]/i,
  ];

  return !disallowed_patterns.some((pattern) => pattern.test(content));
}

function sanitize_filename(filename: string): string {
  const base = path.basename(filename).replace(/[\0\r\n]/g, '');
  const cleaned = base
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');

  const fallback = 'upload';
  const safe = cleaned.length > 0 ? cleaned : fallback;
  // Keep filenames reasonably short for filesystems/object keys.
  return safe.slice(0, 120);
}

function normalize_mimetype(mimetype: string, filename: string): string {
  const normalized = mimetype.split(';')[0]?.trim().toLowerCase() ?? '';
  if (normalized.length > 0) return normalized;

  const ext = path.extname(filename).toLowerCase();
  return extension_to_mimetype(ext) ?? 'application/octet-stream';
}

function extension_to_mimetype(extension: string): string | undefined {
  const map: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.csv': 'text/csv',
    '.md': 'text/markdown',
    '.json': 'application/json',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
  };
  return map[extension];
}

function is_image_mimetype(mimetype: string): boolean {
  return mimetype.startsWith('image/');
}

function map_sharp_format_to_mimetype(format: string): string | undefined {
  const map: Record<string, string> = {
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    svg: 'image/svg+xml',
  };
  return map[format];
}

function create_storage_key(filename: string): string {
  const now = new Date();
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `media/${year}/${month}/${randomUUID()}-${filename}`;
}

/** Build a deterministic variant key adjacent to the original object key. */
function create_variant_storage_key(original_storage_key: string, variant_name: string, format: string): string {
  const extension = `.${format}`;
  if (original_storage_key.endsWith(extension)) {
    return `${original_storage_key.slice(0, -extension.length)}-${variant_name}${extension}`;
  }

  const dot_index = original_storage_key.lastIndexOf('.');
  const slash_index = original_storage_key.lastIndexOf('/');
  const has_extension = dot_index > slash_index;
  const base = has_extension ? original_storage_key.slice(0, dot_index) : original_storage_key;
  return `${base}-${variant_name}${extension}`;
}

/** Collect unique, media-scoped storage keys for original media + variants. */
function collect_media_storage_keys(
  storage_key: string | null,
  url: string,
  variants: MediaVariant[],
): string[] {
  const keys = new Set<string>();
  const original_key = storage_key ?? extract_storage_key_from_url(url);
  const normalized_original = original_key ? normalize_media_storage_key(original_key) : null;
  if (normalized_original) keys.add(normalized_original);

  for (const variant of variants) {
    const normalized = normalize_media_storage_key(variant.key);
    if (normalized) keys.add(normalized);
  }

  return [...keys];
}

/** Best-effort extraction for legacy/local URLs where key is embedded in /uploads/<key>. */
function extract_storage_key_from_url(url: string): string | null {
  try {
    const parsed = new URL(url, 'http://localhost');
    const pathname = decodeURIComponent(parsed.pathname);
    const uploads_prefix = '/uploads/';
    const index = pathname.indexOf(uploads_prefix);
    if (index >= 0) {
      const key = pathname.slice(index + uploads_prefix.length).replace(/^\/+/, '');
      const normalized = normalize_media_storage_key(key);
      return normalized;
    }
    return null;
  } catch {
    return null;
  }
}


