-- Debtbook database schema. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.debt_parties (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text,
  direction text not null check (direction in ('owed_to_me','i_owe')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.debt_transactions (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.debt_parties(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('debt','payment')),
  amount numeric(14,2) not null check (amount > 0),
  description text not null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- A viewer must have a Supabase Auth account. The owner grants read-only access.
create table if not exists public.debt_viewers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(owner_id, viewer_id),
  check(owner_id <> viewer_id)
);

alter table public.debt_parties enable row level security;
alter table public.debt_transactions enable row level security;
alter table public.debt_viewers enable row level security;

-- Owners can fully manage their own records. Approved viewers can only SELECT.
create policy "owner or viewer can read parties" on public.debt_parties
for select to authenticated using (
  owner_id = auth.uid() or exists (
    select 1 from public.debt_viewers v
    where v.owner_id = debt_parties.owner_id and v.viewer_id = auth.uid()
  )
);
create policy "owner manages parties" on public.debt_parties
for all to authenticated using (owner_id = auth.uid())
with check (owner_id = auth.uid());

create policy "owner or viewer can read transactions" on public.debt_transactions
for select to authenticated using (
  owner_id = auth.uid() or exists (
    select 1 from public.debt_viewers v
    where v.owner_id = debt_transactions.owner_id and v.viewer_id = auth.uid()
  )
);
create policy "owner manages transactions" on public.debt_transactions
for all to authenticated using (owner_id = auth.uid())
with check (owner_id = auth.uid());

create policy "owner sees viewer grants" on public.debt_viewers
for select to authenticated using (owner_id = auth.uid());
create policy "owner adds viewer grants" on public.debt_viewers
for insert to authenticated with check (owner_id = auth.uid());
create policy "owner removes viewer grants" on public.debt_viewers
for delete to authenticated using (owner_id = auth.uid());

create index if not exists debt_parties_owner_idx on public.debt_parties(owner_id);
create index if not exists debt_transactions_party_idx on public.debt_transactions(party_id);
create index if not exists debt_transactions_owner_idx on public.debt_transactions(owner_id);
