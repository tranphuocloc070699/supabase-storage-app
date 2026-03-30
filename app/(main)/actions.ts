"use server";

import { createClient } from "@supabase/supabase-js";

export type SetupResult =
  | { success: true; message: string }
  | { success: false; error: string };

export type BucketInfo = { id: string; name: string; public: boolean };

export type ListBucketsResult =
  | { success: true; buckets: BucketInfo[] }
  | { success: false; error: string };

export type CreateBucketResult =
  | { success: true; bucketId: string }
  | { success: false; error: string };

export type ApplyPoliciesResult =
  | { success: true }
  | { success: false; error: string };

function getAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!supabaseUrl || !secretKey) return null;
  return createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false },
  });
}

/**
 * Runs each DDL statement via the Supabase SQL HTTP API.
 * Supabase exposes: POST /rest/v1/  with Content-Type: application/sql
 * and Prefer: params=single-object using the service role key.
 *
 * For DDL that PostgREST can't run directly, we use the pg SQL endpoint
 * available at /pg/query (Supabase platform only).
 */
async function execSQL(sql: string): Promise<{ error: string | null }> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const secretKey = process.env.SUPABASE_SECRET_KEY!;

  const res = await fetch(`${supabaseUrl}/rest/v1/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/sql",
      Accept: "application/json",
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
    },
    body: sql,
  });

  if (res.ok) return { error: null };

  // PostgREST doesn't support raw DDL — fall back to pg/query endpoint
  const res2 = await fetch(`${supabaseUrl}/pg/query`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
    },
    body: JSON.stringify({ query: sql }),
  });

  if (res2.ok) return { error: null };

  const text = await res2.text().catch(() => "unknown error");
  return { error: text };
}

export async function runSetup(): Promise<SetupResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!supabaseUrl || !secretKey) {
    return {
      success: false,
      error: "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY in environment.",
    };
  }

  const adminClient = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false },
  });

  const steps: string[] = [];

  // 1. Create media_files table
  const createTable = await execSQL(`
    create table if not exists public.media_files (
      id             uuid primary key default gen_random_uuid(),
      user_id        uuid references auth.users not null,
      file_name      text not null,
      file_type      text not null,
      mime_type      text not null,
      size_bytes     bigint not null,
      bucket_name    text not null,
      bucket_path    text not null,
      thumbnail_path text,
      is_public      boolean not null default false,
      created_at     timestamptz default now()
    );
    alter table public.media_files enable row level security;
    drop policy if exists "Users can select their own media files" on public.media_files;
    drop policy if exists "Users can insert their own media files" on public.media_files;
    drop policy if exists "Users can delete their own media files" on public.media_files;
    create policy "Users can select their own media files"
      on public.media_files for select using (auth.uid() = user_id);
    create policy "Users can insert their own media files"
      on public.media_files for insert with check (auth.uid() = user_id);
    create policy "Users can delete their own media files"
      on public.media_files for delete using (auth.uid() = user_id);
  `);

  if (createTable.error) {
    return {
      success: false,
      error: `Failed to create media_files table: ${createTable.error}`,
    };
  }
  steps.push("media_files table + RLS");

  // 2. Create storage buckets via SDK (this always works with service role)
  const bucketsToCreate = [
    { id: "media-public", name: "media-public", isPublic: true },
    { id: "media-private", name: "media-private", isPublic: false },
  ];

  for (const b of bucketsToCreate) {
    const { error } = await adminClient.storage.createBucket(b.name, {
      public: b.isPublic,
    });
    if (error && !error.message.toLowerCase().includes("already exists")) {
      return { success: false, error: `Failed to create bucket "${b.name}": ${error.message}` };
    }
    steps.push(`bucket: ${b.name}`);
  }

  // 3. Storage RLS policies
  const storageRLS = await execSQL(`
    drop policy if exists "Anyone can read media-public" on storage.objects;
    drop policy if exists "Authenticated users can upload to media-public" on storage.objects;
    drop policy if exists "Users can update their own objects in media-public" on storage.objects;
    drop policy if exists "Users can delete their own objects in media-public" on storage.objects;
    drop policy if exists "Users can read their own objects in media-private" on storage.objects;
    drop policy if exists "Authenticated users can upload to media-private" on storage.objects;
    drop policy if exists "Users can update their own objects in media-private" on storage.objects;
    drop policy if exists "Users can delete their own objects in media-private" on storage.objects;

    create policy "Anyone can read media-public"
      on storage.objects for select using (bucket_id = 'media-public');
    create policy "Authenticated users can upload to media-public"
      on storage.objects for insert with check (
        bucket_id = 'media-public'
        and auth.uid()::text = (storage.foldername(name))[1]
      );
    create policy "Users can update their own objects in media-public"
      on storage.objects for update using (
        bucket_id = 'media-public'
        and auth.uid()::text = (storage.foldername(name))[1]
      );
    create policy "Users can delete their own objects in media-public"
      on storage.objects for delete using (
        bucket_id = 'media-public'
        and auth.uid()::text = (storage.foldername(name))[1]
      );

    create policy "Users can read their own objects in media-private"
      on storage.objects for select using (
        bucket_id = 'media-private'
        and auth.uid()::text = (storage.foldername(name))[1]
      );
    create policy "Authenticated users can upload to media-private"
      on storage.objects for insert with check (
        bucket_id = 'media-private'
        and auth.uid()::text = (storage.foldername(name))[1]
      );
    create policy "Users can update their own objects in media-private"
      on storage.objects for update using (
        bucket_id = 'media-private'
        and auth.uid()::text = (storage.foldername(name))[1]
      );
    create policy "Users can delete their own objects in media-private"
      on storage.objects for delete using (
        bucket_id = 'media-private'
        and auth.uid()::text = (storage.foldername(name))[1]
      );
  `);

  if (storageRLS.error) {
    // Storage policies failing is non-fatal — buckets may still work
    steps.push(`storage RLS (warning: ${storageRLS.error.slice(0, 80)})`);
  } else {
    steps.push("storage RLS policies");
  }

  return {
    success: true,
    message: `Setup complete: ${steps.join(", ")}`,
  };
}

export async function listBuckets(): Promise<ListBucketsResult> {
  const adminClient = getAdminClient();
  if (!adminClient) {
    return { success: false, error: "Server misconfiguration: missing env vars." };
  }

  const { data, error } = await adminClient.storage.listBuckets();
  if (error) return { success: false, error: error.message };

  return {
    success: true,
    buckets: (data ?? []).map((b) => ({ id: b.id, name: b.name, public: b.public })),
  };
}

/**
 * Applies the standard RLS policy set to any existing bucket that has none.
 * Useful for buckets created via the Supabase dashboard UI (which adds 0 policies).
 */
export async function applyBucketPolicies(
  bucketId: string,
  isPublic: boolean
): Promise<ApplyPoliciesResult> {
  const selectPolicy = isPublic
    ? `create policy "Allow public read on ${bucketId}"
         on storage.objects for select
         using (bucket_id = '${bucketId}');`
    : `create policy "Allow owner read on ${bucketId}"
         on storage.objects for select
         using (bucket_id = '${bucketId}' and auth.uid()::text = (storage.foldername(name))[1]);`;

  const sql = `
    drop policy if exists "Allow public read on ${bucketId}" on storage.objects;
    drop policy if exists "Allow owner read on ${bucketId}" on storage.objects;
    drop policy if exists "Allow authenticated upload to ${bucketId}" on storage.objects;
    drop policy if exists "Allow owner update on ${bucketId}" on storage.objects;
    drop policy if exists "Allow owner delete on ${bucketId}" on storage.objects;

    ${selectPolicy}

    create policy "Allow authenticated upload to ${bucketId}"
      on storage.objects for insert
      with check (
        bucket_id = '${bucketId}'
        and auth.uid()::text = (storage.foldername(name))[1]
      );

    create policy "Allow owner update on ${bucketId}"
      on storage.objects for update
      using (
        bucket_id = '${bucketId}'
        and auth.uid()::text = (storage.foldername(name))[1]
      );

    create policy "Allow owner delete on ${bucketId}"
      on storage.objects for delete
      using (
        bucket_id = '${bucketId}'
        and auth.uid()::text = (storage.foldername(name))[1]
      );
  `;

  const { error } = await execSQL(sql);
  if (error) return { success: false, error };
  return { success: true };
}

/**
 * Creates a bucket and immediately provisions RLS policies on storage.objects.
 *
 * Why policies are always needed:
 * - "Public" bucket only means unauthenticated users can READ (GET) objects.
 * - RLS on storage.objects still governs INSERT/UPDATE/DELETE for all users.
 * - A bucket with 0 policies blocks all uploads with 403, even from authenticated users.
 *
 * Best-practice policy set applied here:
 * - SELECT: public buckets → anyone; private buckets → owner only
 * - INSERT: authenticated users uploading into their own user-id folder
 * - UPDATE/DELETE: owner of the object only
 */
export async function createBucket(
  name: string,
  isPublic: boolean
): Promise<CreateBucketResult> {
  const trimmed = name.trim();
  if (!trimmed) return { success: false, error: "Bucket name is required." };

  const adminClient = getAdminClient();
  if (!adminClient) {
    return { success: false, error: "Server misconfiguration: missing env vars." };
  }

  const { data, error } = await adminClient.storage.createBucket(trimmed, {
    public: isPublic,
  });

  if (error) return { success: false, error: error.message };

  // Provision RLS policies for the new bucket
  const selectPolicy = isPublic
    ? `create policy "Allow public read on ${trimmed}"
         on storage.objects for select
         using (bucket_id = '${trimmed}');`
    : `create policy "Allow owner read on ${trimmed}"
         on storage.objects for select
         using (bucket_id = '${trimmed}' and auth.uid()::text = (storage.foldername(name))[1]);`;

  const policiesSQL = `
    ${selectPolicy}

    create policy "Allow authenticated upload to ${trimmed}"
      on storage.objects for insert
      with check (
        bucket_id = '${trimmed}'
        and auth.uid()::text = (storage.foldername(name))[1]
      );

    create policy "Allow owner update on ${trimmed}"
      on storage.objects for update
      using (
        bucket_id = '${trimmed}'
        and auth.uid()::text = (storage.foldername(name))[1]
      );

    create policy "Allow owner delete on ${trimmed}"
      on storage.objects for delete
      using (
        bucket_id = '${trimmed}'
        and auth.uid()::text = (storage.foldername(name))[1]
      );
  `;

  const { error: policyError } = await execSQL(policiesSQL);
  if (policyError) {
    // Bucket was created — surface the policy warning but don't fail entirely
    return {
      success: false,
      error: `Bucket "${trimmed}" created but policies could not be applied: ${policyError}. Run the SQL setup manually.`,
    };
  }

  return { success: true, bucketId: data.name };
}
