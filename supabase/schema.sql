-- Moj Rečnik 0.2
-- Выполните весь файл в Supabase → SQL Editor → New query.
-- Все таблицы защищены RLS: пользователь работает только со своими данными.

create extension if not exists pgcrypto;

create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null default 'word'
    check (entry_type in ('word', 'expression', 'note')),
  title text not null default '',
  serbian text not null default '',
  translation text not null default '',
  part_of_speech text not null default '',
  notes text not null default '',
examples text not null default '',
is_favorite boolean not null default false,
created_at timestamptz not null default now(),
updated_at timestamptz not null default now()
);

create index if not exists entries_user_updated_idx
  on public.entries(user_id, updated_at desc);
create index if not exists entries_search_idx
  on public.entries using gin (
    to_tsvector('simple',
      coalesce(title,'') || ' ' || coalesce(serbian,'') || ' ' ||
      coalesce(translation,'') || ' ' || coalesce(part_of_speech,'') || ' ' ||
      coalesce(notes,'') || ' ' || coalesce(examples,'')
    )
  );

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique(user_id, name)
);

create table if not exists public.entry_categories (
  entry_id uuid not null references public.entries(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (entry_id, category_id)
);

create index if not exists entry_categories_user_idx on public.entry_categories(user_id);

alter table public.entries enable row level security;
alter table public.categories enable row level security;
alter table public.entry_categories enable row level security;

drop policy if exists "Users manage own entries" on public.entries;
create policy "Users manage own entries" on public.entries
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own categories" on public.categories;
create policy "Users manage own categories" on public.categories
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own entry categories" on public.entry_categories;
create policy "Users manage own entry categories" on public.entry_categories
  for all to authenticated
  using (
    auth.uid() = user_id
    and exists (select 1 from public.entries e where e.id = entry_id and e.user_id = auth.uid())
    and exists (select 1 from public.categories c where c.id = category_id and c.user_id = auth.uid())
  )
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.entries e where e.id = entry_id and e.user_id = auth.uid())
    and exists (select 1 from public.categories c where c.id = category_id and c.user_id = auth.uid())
  );

-- При обновлении записи автоматически обновляем updated_at.
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists entries_set_updated_at on public.entries;
create trigger entries_set_updated_at
before update on public.entries
for each row execute function public.set_updated_at();
