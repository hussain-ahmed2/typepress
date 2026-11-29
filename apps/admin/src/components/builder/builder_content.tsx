/**
 * Builder Content — Clean page builder workspace.
 *
 * Owns builder block state and persists it to the content API.
 * Keeps UI minimal: one top bar + editor canvas.
 */
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Save } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api_client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BlockEditor, type Block } from './block_editor';

/** Builder workspace with save action. */
export default function BuilderContent() {
  const router = useRouter();
  const [blocks, set_blocks] = useState<Block[]>([]);
  const [title, set_title] = useState('');
  const [saving, set_saving] = useState(false);

  /** Persists current builder state as a draft page. */
  async function handle_save(): Promise<void> {
    const page_title = title.trim() || 'Untitled page';
    set_saving(true);

    try {
      const result = await api.post('/api/content', {
        type: 'page',
        slug: `page-${Date.now()}`,
        title: page_title,
        status: 'DRAFT',
        meta: { builder_data: blocks },
      });

      if (result.success) {
        toast.success('Draft saved');
        router.push('/content');
        return;
      }

      toast.error(result.error?.message || 'Failed to save page');
    } catch {
      toast.error('Failed to save page');
    } finally {
      set_saving(false);
    }
  }

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[640px] flex-col overflow-hidden rounded-md border border-border bg-background">
      {/* Top bar - Gutenberg-like minimal chrome */}
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card px-3 sm:px-4">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => router.push('/content')}
          aria-label="Back to content"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </Button>

        <div className="h-5 w-px bg-border" aria-hidden="true" />

        <Input
          value={title}
          onChange={(event) => set_title(event.target.value)}
          placeholder="Page title"
          aria-label="Page title"
          className="h-8 max-w-xs border-transparent bg-transparent px-2 text-sm font-medium shadow-none focus-visible:border-input focus-visible:bg-background"
        />

        <div className="ml-auto flex items-center gap-2">
          <Button type="button" size="sm" onClick={() => void handle_save()} disabled={saving}>
            <Save className="size-4" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save draft'}
          </Button>
        </div>
      </div>

      {/* Editor */}
      <div className="min-h-0 flex-1">
        <BlockEditor initial_blocks={blocks} onChange={set_blocks} />
      </div>
    </div>
  );
}
