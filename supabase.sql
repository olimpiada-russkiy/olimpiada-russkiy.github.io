-- База для сайта «Ученик → эксперт → наставник».
-- Supabase → SQL Editor → вставить весь текст → Run. Можно запускать повторно: данные не удаляются.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('student', 'teacher')),
  full_name text not null,
  cls text,
  teacher_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.progress (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.progress enable row level security;

drop policy if exists "profiles_select" on public.profiles;
drop policy if exists "profiles_insert" on public.profiles;
drop policy if exists "profiles_update" on public.profiles;
drop policy if exists "progress_select" on public.progress;
drop policy if exists "progress_insert" on public.progress;
drop policy if exists "progress_update" on public.progress;

-- Профили: свой профиль видит каждый; список учителей видят все вошедшие (чтобы выбрать своего);
-- учитель видит только тех учеников, которые выбрали его.
create policy "profiles_select" on public.profiles for select to authenticated
  using (id = auth.uid() or role = 'teacher' or teacher_id = auth.uid());
create policy "profiles_insert" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "profiles_update" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Прогресс: ученик читает и пишет только свой; учитель читает прогресс своих учеников.
create policy "progress_select" on public.progress for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = progress.user_id and p.teacher_id = auth.uid())
  );
create policy "progress_insert" on public.progress for insert to authenticated
  with check (user_id = auth.uid());
create policy "progress_update" on public.progress for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Права роли вошедших пользователей на таблицы (в новых проектах Supabase не выдаются сами).
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.progress to authenticated;
revoke truncate, references, trigger on public.profiles, public.progress from anon, authenticated;

-- Проверка: в результате должно быть 6 строк.
select tablename, policyname from pg_policies where schemaname = 'public' order by tablename, policyname;
