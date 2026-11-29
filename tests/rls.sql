-- Run after the migration on a disposable Supabase environment as postgres.
-- The entire fixture is rolled back. The synthetic accounts receive no emails.
begin;

insert into auth.users (id, email, aud, role) values
  ('a0000000-0000-4000-8000-000000000001','owner@example.invalid','authenticated','authenticated'),
  ('a0000000-0000-4000-8000-000000000002','cpa@example.invalid','authenticated','authenticated'),
  ('a0000000-0000-4000-8000-000000000003','other@example.invalid','authenticated','authenticated');

set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);

insert into public.categories (id, name, kind) values
  ('b0000000-0000-4000-8000-000000000001', 'Comida ficticia', 'expense');
insert into public.debts (id, name, principal) values
  ('c0000000-0000-4000-8000-000000000001', 'Préstamo ficticio', 500);
insert into public.transactions (id, occurred_on, description, kind, amount, interest, category_id, debt_id) values
  ('d0000000-0000-4000-8000-000000000001', '2026-11-01', 'Ingreso de prueba', 'income', 700, 0, null, null),
  ('d0000000-0000-4000-8000-000000000002', '2026-11-02', 'Gasto de prueba', 'expense', 100, 0, 'b0000000-0000-4000-8000-000000000001', null),
  ('d0000000-0000-4000-8000-000000000003', '2026-11-03', 'Abono de prueba', 'debt_payment', 120, 20, null, 'c0000000-0000-4000-8000-000000000001');
insert into public.budgets (month, category_id, amount) values ('2026-11-01', 'b0000000-0000-4000-8000-000000000001', 200);
insert into public.goals (name, target) values ('Objetivo ficticio', 500);
insert into public.reflections (reflected_on, entry) values ('2026-11-03', 'Nota ficticia');
insert into storage.objects (bucket_id, name) values ('receipts',
  'a0000000-0000-4000-8000-000000000001/d0000000-0000-4000-8000-000000000002/receipt');

do $$
begin
  if not exists (select 1 from public.monthly_summary where income = 700 and expenses = 120
    and debt_principal = 100 and cash_balance = 480) then raise exception 'Doble conteo o saldo de caja incorrecto'; end if;
  if not exists (select 1 from public.debt_balances where paid_principal = 100 and balance = 400)
    then raise exception 'Saldo de deuda incorrecto'; end if;
  if not exists (select 1 from public.budget_usage where used = 100 and amount = 200)
    then raise exception 'Presupuesto incorrecto'; end if;
  if (select count(*) from storage.objects where bucket_id = 'receipts') <> 1
    then raise exception 'Falla de lectura del recibo'; end if;
  begin
    insert into public.goals (name, target) values ('Inválido', 'NaN');
    raise exception 'Se aceptó un importe NaN';
  exception when check_violation then null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values
      ('receipts','a0000000-0000-4000-8000-000000000001/sin-movimiento/receipt');
    raise exception 'Recibo sin movimiento';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);

do $$
begin
  if exists (select 1 from public.monthly_summary where user_id = 'a0000000-0000-4000-8000-000000000001') then
    raise exception 'Vista con acceso previo a autorización';
  end if;
end $$;

select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
insert into public.cpa_access (id,cpa_id,label) values
  ('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','CPA ficticio')
  on conflict (id) do nothing;

select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
do $$
declare affected integer;
begin
  if (select count(*) from public.transactions where user_id = 'a0000000-0000-4000-8000-000000000001') <> 3
    or not exists (select 1 from public.monthly_summary where cash_balance = 480)
    or not exists (select 1 from public.debt_balances where balance = 400)
    or not exists (select 1 from public.budget_usage where used = 100)
    or not exists (select 1 from public.goals where name = 'Objetivo ficticio')
    or not exists (select 1 from public.categories where name = 'Comida ficticia')
    then raise exception 'El CPA autorizado no puede leer los datos previstos'; end if;
  if exists (select 1 from public.reflections where user_id = 'a0000000-0000-4000-8000-000000000001') or
     exists (select 1 from storage.objects where bucket_id = 'receipts' and name like 'a0000000-0000-4000-8000-000000000001/%') then
    raise exception 'El CPA accedió a contenido privado';
  end if;
  update public.transactions set amount = 1 where id = 'd0000000-0000-4000-8000-000000000001';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'El CPA pudo editar'; end if;
  delete from public.cpa_access where id = 'e0000000-0000-4000-8000-000000000001';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'El CPA pudo alterar la autorización'; end if;
  begin
    insert into public.transactions (occurred_on, description, kind, amount, category_id)
      values ('2026-11-03', 'Prueba', 'expense', 1, 'b0000000-0000-4000-8000-000000000001');
    raise exception 'Categoría ajena aceptada';
  exception when foreign_key_violation then null;
  end;
end $$;

select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
do $$
begin
  if exists (select 1 from public.cpa_access where id = 'e0000000-0000-4000-8000-000000000001') or
     exists (select 1 from public.monthly_summary where user_id = 'a0000000-0000-4000-8000-000000000001') then
    raise exception 'Un tercero pudo leer datos';
  end if;
end $$;

select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
delete from public.cpa_access where id = 'e0000000-0000-4000-8000-000000000001';

select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
do $$
begin
  if exists (select 1 from public.monthly_summary where user_id = 'a0000000-0000-4000-8000-000000000001') or
     exists (select 1 from public.debt_balances where user_id = 'a0000000-0000-4000-8000-000000000001') or
     exists (select 1 from public.budget_usage where user_id = 'a0000000-0000-4000-8000-000000000001') or
     exists (select 1 from public.transactions where user_id = 'a0000000-0000-4000-8000-000000000001') then
    raise exception 'El CPA conservó acceso luego de la revocación';
  end if;
end $$;

reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$
begin
  begin
    perform 1 from public.monthly_summary;
    raise exception 'La vista pública permite consultas anónimas';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.transactions;
    raise exception 'La tabla permite consultas anónimas';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from storage.objects where bucket_id = 'receipts' and name like 'a0000000-0000-4000-8000-000000000001/%')
    then raise exception 'Acceso anónimo a recibos'; end if;
end $$;

rollback;
select 'Pruebas SQL completadas con datos ficticios' as resultado;
