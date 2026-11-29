begin;

-- This baseline is for a clean project. An existing table or view aborts the transaction.
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  kind text not null check (kind in ('income', 'expense')),
  unique (user_id, id, kind), unique (user_id, name, kind)
);

create table public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  principal numeric(12,2) not null check (principal <> 'NaN'::numeric and principal > 0),
  unique (user_id, id)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  occurred_on date not null,
  description text not null check (char_length(btrim(description)) between 1 and 160),
  kind text not null check (kind in ('income', 'expense', 'debt_payment')),
  amount numeric(12,2) not null check (amount <> 'NaN'::numeric and amount > 0),
  interest numeric(12,2) not null default 0 check (interest <> 'NaN'::numeric and interest >= 0 and interest <= amount),
  category_id uuid,
  debt_id uuid,
  foreign key (user_id, category_id, kind) references public.categories (user_id, id, kind),
  foreign key (user_id, debt_id) references public.debts (user_id, id),
  check ((kind = 'debt_payment' and debt_id is not null and category_id is null)
    or (kind in ('income', 'expense') and debt_id is null and interest = 0))
);
create index transactions_owner_date on public.transactions (user_id, occurred_on desc, id);
create index transactions_owner_debt on public.transactions (user_id, debt_id) where debt_id is not null;

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  month date not null check (extract(day from month) = 1),
  category_id uuid not null,
  category_kind text generated always as ('expense'::text) stored,
  amount numeric(12,2) not null check (amount <> 'NaN'::numeric and amount > 0),
  foreign key (user_id, category_id, category_kind) references public.categories (user_id, id, kind),
  unique (user_id, month, category_id)
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  target numeric(12,2) not null check (target <> 'NaN'::numeric and target > 0),
  saved numeric(12,2) not null default 0 check (saved <> 'NaN'::numeric and saved >= 0),
  due_on date
);

create table public.reflections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  reflected_on date not null,
  entry text not null check (char_length(btrim(entry)) between 1 and 3000)
);

create table public.cpa_access (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  cpa_id uuid not null references auth.users on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (user_id, cpa_id),
  check (user_id <> cpa_id)
);
create index cpa_access_recipient on public.cpa_access (cpa_id);

revoke all on public.cpa_access from public, anon, authenticated;
grant select, delete on public.cpa_access to authenticated;
grant insert (id, cpa_id, label) on public.cpa_access to authenticated;
alter table public.cpa_access enable row level security;
create policy cpa_participants_read on public.cpa_access for select to authenticated
  using ((select auth.uid()) in (user_id, cpa_id));
create policy cpa_owner_authorizes on public.cpa_access for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy cpa_owner_revokes on public.cpa_access for delete to authenticated
  using (user_id = (select auth.uid()));

do $$
declare relation text;
begin
  foreach relation in array array['categories','transactions','budgets','goals','debts','reflections']
  loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select, insert, update, delete on public.%I to authenticated', relation);
    execute format('create policy owner_read on public.%I for select to authenticated using (user_id = (select auth.uid()))', relation);
    execute format('create policy owner_create on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', relation);
    execute format('create policy owner_edit on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', relation);
    execute format('create policy owner_delete on public.%I for delete to authenticated using (user_id = (select auth.uid()))', relation);
    if relation <> 'reflections' then
      execute format('create policy cpa_read on public.%1$I for select to authenticated using
        (user_id in (select a.user_id from public.cpa_access a where a.cpa_id = (select auth.uid())))', relation);
    end if;
  end loop;
end $$;

create view public.monthly_summary with (security_invoker = true) as
select user_id, date_trunc('month', occurred_on::timestamp)::date as month,
  sum(case when kind = 'income' then amount else 0 end) as income,
  sum(case when kind = 'expense' then amount when kind = 'debt_payment' then interest else 0 end) as expenses,
  sum(case when kind = 'debt_payment' then amount - interest else 0 end) as debt_principal,
  sum(case when kind = 'income' then amount else -amount end) as cash_balance
from public.transactions
group by user_id, date_trunc('month', occurred_on::timestamp)::date;

create view public.debt_balances with (security_invoker = true) as
select d.user_id, d.id, d.name, d.principal,
  coalesce(sum(t.amount - t.interest), 0) as paid_principal,
  d.principal - coalesce(sum(t.amount - t.interest), 0) as balance
from public.debts d left join public.transactions t
  on t.user_id = d.user_id and t.debt_id = d.id and t.kind = 'debt_payment'
group by d.user_id, d.id, d.name, d.principal;

create view public.budget_usage with (security_invoker = true) as
select b.user_id, b.id, b.month, b.category_id, c.name, b.amount,
  coalesce(sum(t.amount), 0) as used
from public.budgets b
join public.categories c on c.id = b.category_id and c.user_id = b.user_id
left join public.transactions t on t.user_id = b.user_id and t.category_id = b.category_id
  and t.kind = 'expense' and t.occurred_on >= b.month
  and t.occurred_on < (b.month + interval '1 month')::date
group by b.user_id, b.id, b.month, b.category_id, c.name, b.amount;

revoke all on public.monthly_summary, public.debt_balances, public.budget_usage from public, anon, authenticated;
grant select on public.monthly_summary, public.debt_balances, public.budget_usage to authenticated;

-- A receipt is one private object per movement. No receipt path lives in public data.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

-- A permissive policy for another bucket cannot widen access to receipts.
create policy md365_receipt_boundary on storage.objects as restrictive
  for all to public
  using (bucket_id <> 'receipts' or (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id <> 'receipts' or exists (
    select 1 from public.transactions t where t.user_id = (select auth.uid())
      and name = t.user_id::text || '/' || t.id::text || '/receipt'
  ));

create policy md365_receipt_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy md365_receipt_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and exists (
    select 1 from public.transactions t where t.user_id = (select auth.uid())
      and name = t.user_id::text || '/' || t.id::text || '/receipt'
  ));
create policy md365_receipt_update on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'receipts' and exists (
    select 1 from public.transactions t where t.user_id = (select auth.uid())
      and name = t.user_id::text || '/' || t.id::text || '/receipt'
  ));
create policy md365_receipt_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
