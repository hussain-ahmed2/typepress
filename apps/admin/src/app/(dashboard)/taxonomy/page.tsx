/**
 * Taxonomy Page — Manage categories and tags with create/delete workflows.
 *
 * Uses shadcn primitives and semantic tokens for consistent admin styling.
 * Preserves existing taxonomy API flows while improving feedback states.
 */
'use client';

import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Plus, Tags, Trash2 } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { use_create_taxonomy, use_delete_taxonomy, use_taxonomies, type TaxonomyItem } from '@/hooks/use_taxonomy';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** Validation schema for taxonomy creation. Slug is optional (auto-derived from name). */
const create_taxonomy_schema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  slug: z.string().trim(),
  type: z.enum(['category', 'tag']),
});

type CreateTaxonomyFormValues = z.infer<typeof create_taxonomy_schema>;

/** Renders taxonomy management UI with React Query server state. */
export default function TaxonomyPage() {
  const [delete_target, set_delete_target] = useState<TaxonomyItem | null>(null);

  // Server state via React Query; mutations invalidate the list cache.
  const taxonomies_query = use_taxonomies();
  const create_taxonomy = use_create_taxonomy();
  const delete_taxonomy = use_delete_taxonomy();

  const taxonomies = taxonomies_query.data ?? [];
  const loading = taxonomies_query.isLoading;
  const load_error = taxonomies_query.error?.message ?? null;

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateTaxonomyFormValues>({
    resolver: zodResolver(create_taxonomy_schema),
    defaultValues: { name: '', slug: '', type: 'category' },
    mode: 'onSubmit',
  });

  /** Creates a taxonomy using validated form values. */
  async function on_submit_create(values: CreateTaxonomyFormValues): Promise<void> {
    const trimmed_name = values.name.trim();
    const slug_source = values.slug.trim() || trimmed_name;
    const slug = slug_source.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

    try {
      await create_taxonomy.mutateAsync({
        name: trimmed_name,
        slug,
        type: values.type,
      });
      reset({ name: '', slug: '', type: values.type });
      toast.success('Taxonomy created');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create taxonomy';
      toast.error(message);
    }
  }

  /** Deletes the currently selected taxonomy after confirmation. */
  async function handle_delete_confirmed(): Promise<void> {
    if (!delete_target) return;
    const target = delete_target;

    try {
      await delete_taxonomy.mutateAsync(target.id);
      set_delete_target(null);
      toast.success(`Deleted "${target.name}"`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete taxonomy';
      toast.error(message);
    }
  }

  return (
    <div className="px-4 sm:px-6 lg:px-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-foreground">Taxonomy</h1>
        <p className="text-sm text-muted-foreground">Organize content with categories and tags.</p>
      </div>

      <Card className="mb-6 rounded-md drop-shadow">
        <CardHeader>
          <CardTitle className="text-lg">Add Taxonomy</CardTitle>
          <CardDescription>Create a category or tag for content organization.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(on_submit_create)} className="grid gap-4 md:grid-cols-[1fr_1fr_180px_auto] md:items-end" noValidate>
            <Field data-invalid={errors.name ? true : undefined}>
              <FieldLabel htmlFor="taxonomy-name">Name</FieldLabel>
              <Input
                id="taxonomy-name"
                type="text"
                placeholder="Category name"
                aria-invalid={errors.name ? true : undefined}
                {...register('name')}
              />
              <FieldError errors={[errors.name]} />
            </Field>

            <Field data-invalid={errors.slug ? true : undefined}>
              <FieldLabel htmlFor="taxonomy-slug">Slug</FieldLabel>
              <Input
                id="taxonomy-slug"
                type="text"
                placeholder="auto-generated"
                aria-invalid={errors.slug ? true : undefined}
                {...register('slug')}
              />
              <FieldError errors={[errors.slug]} />
            </Field>

            <Field data-invalid={errors.type ? true : undefined}>
              <FieldLabel htmlFor="taxonomy-type">Type</FieldLabel>
              <Controller
                name="type"
                control={control}
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(value) => {
                      if (value === 'category' || value === 'tag') field.onChange(value);
                    }}
                  >
                    <SelectTrigger id="taxonomy-type" className="w-full" aria-invalid={errors.type ? true : undefined}>
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="category">Category</SelectItem>
                      <SelectItem value="tag">Tag</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError errors={[errors.type]} />
            </Field>

            <Button type="submit" disabled={create_taxonomy.isPending} className="rounded-md drop-shadow-sm">
              {create_taxonomy.isPending ? <Spinner className="size-4" /> : <Plus className="size-4" aria-hidden="true" />}
              {create_taxonomy.isPending ? 'Adding...' : 'Add'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {load_error ? (
        <Alert variant="destructive" className="mb-6 border-destructive/20 bg-destructive/10">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{load_error}</AlertDescription>
        </Alert>
      ) : null}

      {loading ? (
        <Card className="rounded-md drop-shadow">
          <CardContent className="space-y-3 p-6" aria-label="Loading taxonomies" role="status">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </CardContent>
        </Card>
      ) : taxonomies.length === 0 && !load_error ? (
        <Card className="rounded-md drop-shadow">
          <CardContent className="p-0">
            <Empty className="py-12">
              <EmptyHeader>
                <EmptyMedia className="text-muted-foreground [&_svg]:size-10">
                  <Tags aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle className="text-foreground">No taxonomies yet</EmptyTitle>
                <EmptyDescription>Create your first category or tag to organize content.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden rounded-md drop-shadow">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="px-6 py-3 text-xs uppercase text-muted-foreground">Name</TableHead>
                <TableHead className="px-6 py-3 text-xs uppercase text-muted-foreground">Slug</TableHead>
                <TableHead className="px-6 py-3 text-xs uppercase text-muted-foreground">Type</TableHead>
                <TableHead className="px-6 py-3 text-right text-xs uppercase text-muted-foreground">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {taxonomies.map((item) => {
                const is_deleting = delete_taxonomy.isPending && delete_target?.id === item.id;
                return (
                  <TableRow key={item.id} className="hover:bg-muted/50">
                    <TableCell className="px-6 py-4 font-medium text-foreground">{item.name}</TableCell>
                    <TableCell className="px-6 py-4 text-sm text-muted-foreground">{item.slug}</TableCell>
                    <TableCell className="px-6 py-4">
                      <Badge variant="secondary" className="rounded-md capitalize">
                        {item.type}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-6 py-4 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="rounded-md text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => set_delete_target(item)}
                        disabled={is_deleting}
                        aria-label={`Delete ${item.name}`}
                      >
                        {is_deleting ? <Spinner className="size-4" /> : <Trash2 className="size-4" aria-hidden="true" />}
                        Delete
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      <AlertDialog open={delete_target !== null} onOpenChange={(open) => { if (!open && !delete_taxonomy.isPending) set_delete_target(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete taxonomy?</AlertDialogTitle>
            <AlertDialogDescription>
              {delete_target ? `This will permanently delete "${delete_target.name}". This action cannot be undone.` : 'This action cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={delete_taxonomy.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(event) => {
                event.preventDefault();
                void handle_delete_confirmed();
              }}
              disabled={delete_taxonomy.isPending}
            >
              {delete_taxonomy.isPending ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
