-- Create storage buckets
insert into storage.buckets (id, name, public)
values
  ('media-public', 'media-public', true),
  ('media-private', 'media-private', false)
on conflict (id) do nothing;

-- Create media_files table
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

-- Enable RLS
alter table public.media_files enable row level security;

-- RLS policies (drop first to allow re-runs)
drop policy if exists "Users can select their own media files" on public.media_files;
drop policy if exists "Users can insert their own media files" on public.media_files;
drop policy if exists "Users can delete their own media files" on public.media_files;

create policy "Users can select their own media files"
  on public.media_files for select
  using (auth.uid() = user_id);

create policy "Users can insert their own media files"
  on public.media_files for insert
  with check (auth.uid() = user_id);

create policy "Users can delete their own media files"
  on public.media_files for delete
  using (auth.uid() = user_id);

-- Storage policies for media-public bucket
drop policy if exists "Anyone can read media-public" on storage.objects;
drop policy if exists "Authenticated users can upload to media-public" on storage.objects;
drop policy if exists "Users can update their own objects in media-public" on storage.objects;
drop policy if exists "Users can delete their own objects in media-public" on storage.objects;

create policy "Anyone can read media-public"
  on storage.objects for select
  using (bucket_id = 'media-public');

create policy "Authenticated users can upload to media-public"
  on storage.objects for insert
  with check (
    bucket_id = 'media-public'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users can update their own objects in media-public"
  on storage.objects for update
  using (
    bucket_id = 'media-public'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users can delete their own objects in media-public"
  on storage.objects for delete
  using (
    bucket_id = 'media-public'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- Storage policies for media-private bucket
drop policy if exists "Users can read their own objects in media-private" on storage.objects;
drop policy if exists "Authenticated users can upload to media-private" on storage.objects;
drop policy if exists "Users can update their own objects in media-private" on storage.objects;
drop policy if exists "Users can delete their own objects in media-private" on storage.objects;

create policy "Users can read their own objects in media-private"
  on storage.objects for select
  using (
    bucket_id = 'media-private'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Authenticated users can upload to media-private"
  on storage.objects for insert
  with check (
    bucket_id = 'media-private'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users can update their own objects in media-private"
  on storage.objects for update
  using (
    bucket_id = 'media-private'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users can delete their own objects in media-private"
  on storage.objects for delete
  using (
    bucket_id = 'media-private'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
