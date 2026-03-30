# Supabase Storage App

A media upload and management demo built with Next.js, Supabase Storage, Supabase Auth, and shadcn/ui.

![App Screenshot](./public/Screenshot%202026-03-30%20at%2015.59.27.png)

## What it does

- Sign up / login with Supabase Auth
- Upload images and videos to any Supabase Storage bucket
- Upload progress bar tracked via XHR (not the Supabase JS SDK) for real-time percentage
- Automatic image optimisation via a Supabase Edge Function (Sharp: resize to 1920 px wide, convert to WebP, generate 400×300 thumbnail)
- Gallery table showing all your uploaded files with Copy link and Delete actions
- Public files served via public URL; private files served via signed URL (1 h expiry)
- Storage usage bar (sum of all file sizes vs. 100 MB cap)
- First-visit intro modal with the SQL needed to set up the database
- Help icon with ready-to-paste bucket policy SQL for any bucket created in the dashboard

## Quick start

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and fill in:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_anon_key
SUPABASE_SECRET_KEY=your_service_role_key
```

## One-time database setup

Run the following SQL once in **Supabase Dashboard → SQL Editor**:

```sql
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

create policy "select own" on public.media_files
  for select using (auth.uid() = user_id);
create policy "insert own" on public.media_files
  for insert with check (auth.uid() = user_id);
create policy "delete own" on public.media_files
  for delete using (auth.uid() = user_id);
```

## Bucket setup

Create buckets in the Supabase dashboard (Storage → New bucket). After creating a bucket, you **must** add upload policies or every upload will return a 403 error — even for public buckets. Public only controls anonymous reads; writes always require an explicit policy.

Run this SQL for each bucket (replace `your-bucket-name`):

```sql
create policy "Allow public read on your-bucket-name"
  on storage.objects for select
  using (bucket_id = 'your-bucket-name');

create policy "Allow authenticated upload to your-bucket-name"
  on storage.objects for insert
  with check (
    bucket_id = 'your-bucket-name'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Allow owner update on your-bucket-name"
  on storage.objects for update
  using (
    bucket_id = 'your-bucket-name'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Allow owner delete on your-bucket-name"
  on storage.objects for delete
  using (
    bucket_id = 'your-bucket-name'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
```

The **Policy help** button (ⓘ) next to "Your Media" shows this SQL pre-filled with the currently selected bucket name.

## Edge Function (optional)

The `process-upload` Edge Function handles image optimisation. Deploy it with the Supabase CLI:

```bash
supabase functions deploy process-upload
```

If the function is not deployed, uploads still work — images just won't be resized or thumbnailed.

## Folder structure

```text
app/
  (main)/
    actions.ts         # server actions: listBuckets, createBucket, applyBucketPolicies, runSetup
    layout.tsx         # app layout with header
    page.tsx           # main page: upload + media table
  auth/
    login/page.tsx     # login page
    sign-up/page.tsx   # sign-up page
    confirm/route.ts   # email confirm callback
    error/page.tsx     # auth error page
  layout.tsx           # root layout (theme provider)
  globals.css

components/
  app-header.tsx       # top navigation bar
  login-form.tsx
  sign-up-form.tsx
  logout-button.tsx
  media/
    upload-zone.tsx    # drag-and-drop file picker with preview
    media-card.tsx     # single file card (used in earlier iterations)
  ui/                  # shadcn/ui primitives

lib/
  supabase/
    client.ts          # browser Supabase client
    server.ts          # server Supabase client
    proxy.ts           # middleware session refresh
  utils.ts

supabase/
  functions/
    process-upload/
      index.ts         # Deno edge function: Sharp image optimisation + thumbnail
  migrations/
    20260330_media_setup.sql   # table + RLS + default bucket policies

types/
  media.ts             # MediaFile type matching media_files table
```

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router) |
| Auth & Storage | Supabase |
| UI components | shadcn/ui (New York style) |
| Styling | Tailwind CSS |
| Image processing | Sharp (Deno Edge Function) |
| Icons | Lucide React |
