-- Outlays & ROI: strictly isolated side ledger for operational and
-- experimental expenses (AI subscriptions, airdrop farming accounts, KYC docs,
-- proxies, tools, side bets) and their ROI returns.
--
-- Completely separate from entries, goals, loans, and notification_digest.

-- ----------------------------------------------------------------- outlays --
create table if not exists public.outlays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  category text not null default 'Side Experiments',
  vendor text,
  vendor_url text,
  currency text not null default 'USD'
    check (currency in ('USD', 'NPR', 'INR', 'EUR', 'GBP', 'AED')),
  initial_cost numeric(18,2) not null check (initial_cost >= 0),
  quantity numeric(18,4) check (quantity is null or quantity > 0),
  unit_cost numeric(18,4) check (unit_cost is null or unit_cost >= 0),
  unit_label text,
  billing_cycle text not null default 'one-time'
    check (billing_cycle in ('one-time', 'monthly', 'yearly', 'custom')),
  purchased_at date not null,
  next_renewal_date date,
  status text not null default 'active'
    check (status in ('active', 'paid_off', 'completed', 'written_off')),
  tags text[] not null default '{}',
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists outlays_user_purchased_idx
  on public.outlays (user_id, purchased_at desc);
create index if not exists outlays_user_status_idx
  on public.outlays (user_id, status);
create index if not exists outlays_user_category_idx
  on public.outlays (user_id, category);

-- ----------------------------------------------------------- outlay events --
create table if not exists public.outlay_events (
  id uuid primary key default gen_random_uuid(),
  outlay_id uuid not null references public.outlays (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('cost', 'return')),
  occurred_at timestamp not null,
  amount numeric(18,2) not null check (amount > 0),
  label text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists outlay_events_outlay_id_idx
  on public.outlay_events (outlay_id);
create index if not exists outlay_events_user_id_idx
  on public.outlay_events (user_id);

-- ------------------------------------------------------ outlay attachments --
create table if not exists public.outlay_attachments (
  id uuid primary key default gen_random_uuid(),
  outlay_id uuid not null references public.outlays (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz not null default now()
);

create index if not exists outlay_attachments_outlay_id_idx
  on public.outlay_attachments (outlay_id);
create index if not exists outlay_attachments_user_id_idx
  on public.outlay_attachments (user_id);

-- --------------------------------------------------------------------- RLS --
alter table public.outlays            enable row level security;
alter table public.outlay_events      enable row level security;
alter table public.outlay_attachments enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'outlays'
      and policyname = 'outlays are self-service'
  ) then
    create policy "outlays are self-service" on public.outlays
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'outlay_events'
      and policyname = 'outlay events are self-service'
  ) then
    create policy "outlay events are self-service" on public.outlay_events
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check (
        (select auth.uid()) = user_id
        and exists (
          select 1 from public.outlays o
          where o.id = outlay_id and o.user_id = (select auth.uid())
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'outlay_attachments'
      and policyname = 'outlay attachments are self-service'
  ) then
    create policy "outlay attachments are self-service" on public.outlay_attachments
      for all to authenticated
      using ((select auth.uid()) = user_id)
      with check (
        (select auth.uid()) = user_id
        and exists (
          select 1 from public.outlays o
          where o.id = outlay_id and o.user_id = (select auth.uid())
        )
      );
  end if;
end $$;

-- ---------------------------------------------------------------- triggers --
do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'outlays_touch_updated_at'
      and tgrelid = 'public.outlays'::regclass
  ) then
    create trigger outlays_touch_updated_at
      before update on public.outlays
      for each row execute function public.touch_updated_at();
  end if;
end $$;

-- ----------------------------------------------------------------- storage --
insert into storage.buckets (id, name, public, file_size_limit)
values ('outlay-attachments', 'outlay-attachments', false, 10485760)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'own folder in outlay-attachments'
  ) then
    create policy "own folder in outlay-attachments" on storage.objects
      for all to authenticated
      using (
        bucket_id = 'outlay-attachments'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
      with check (
        bucket_id = 'outlay-attachments'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      );
  end if;
end $$;
