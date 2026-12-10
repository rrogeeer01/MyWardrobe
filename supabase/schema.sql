-- MyWardrobe · Esquema SQL per a Supabase (idempotent)
-- Executa aquest fitxer al SQL Editor del teu projecte a supabase.com

-- 1. Taula principal de l'armari per usuari
create table if not exists public.user_wardrobes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  items jsonb not null default '[]'::jsonb,
  outfits jsonb not null default '[]'::jsonb,
  mannequin jsonb not null default '{"imageUrl":"","fits":{}}'::jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.user_wardrobes enable row level security;

grant select, insert, update, delete on public.user_wardrobes to authenticated;

drop policy if exists "user_wardrobes_select_own" on public.user_wardrobes;
create policy "user_wardrobes_select_own"
  on public.user_wardrobes
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_wardrobes_insert_own" on public.user_wardrobes;
create policy "user_wardrobes_insert_own"
  on public.user_wardrobes
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_wardrobes_update_own" on public.user_wardrobes;
create policy "user_wardrobes_update_own"
  on public.user_wardrobes
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_wardrobes_delete_own" on public.user_wardrobes;
create policy "user_wardrobes_delete_own"
  on public.user_wardrobes
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Taula lleugera de salut per al keep-alive automàtic (evita la pausa als 7 dies)
create table if not exists public.app_health (
  id integer primary key default 1,
  status text not null default 'ok',
  updated_at timestamptz not null default now()
);

insert into public.app_health (id, status)
values (1, 'ok')
on conflict (id) do nothing;

alter table public.app_health enable row level security;

grant select on public.app_health to anon, authenticated;

drop policy if exists "app_health_read_all" on public.app_health;
create policy "app_health_read_all"
  on public.app_health
  for select
  to anon, authenticated
  using (true);

-- 3. Bucket privat d'emmagatzematge per a les fotos de roba, outfits i maniquí
insert into storage.buckets (id, name, public)
values ('wardrobe-images', 'wardrobe-images', false)
on conflict (id) do update set public = false;

drop policy if exists "wardrobe_images_select_own" on storage.objects;
create policy "wardrobe_images_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'wardrobe-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "wardrobe_images_insert_own" on storage.objects;
create policy "wardrobe_images_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'wardrobe-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "wardrobe_images_update_own" on storage.objects;
create policy "wardrobe_images_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'wardrobe-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'wardrobe-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "wardrobe_images_delete_own" on storage.objects;
create policy "wardrobe_images_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'wardrobe-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
