-- 0018：對帳結清
--   1. 供應商可以連到同一個人的「付款人」（例如阿基同時是供應商、也會幫忙代墊）
--   2. 還代墊可以不動帳戶（跟貨款互抵）
--   3. settle_supplier(p)：一次結清多張單＋代墊，先改單價，再互抵，只有差額進出帳戶
alter table public.suppliers add column if not exists payer_id uuid references public.payers(id);
comment on column public.suppliers.payer_id is '同一個人的付款人（代墊會一起對帳）';

alter table public.transactions drop constraint if exists chk_pay_advance;
alter table public.transactions add constraint chk_pay_advance
  check (payment_kind is distinct from 'advance_repay' or payer_id is not null);

create or replace function public.settle_supplier(p jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_sup   uuid := (p->>'supplier_id')::uuid;
  v_date  date := coalesce(nullif(p->>'date', '')::date, (now() at time zone 'Asia/Taipei')::date);
  v_acct  uuid := nullif(p->>'account_id', '')::uuid;
  v_name  text;
  v_payer uuid;
  v_adv   numeric := 0;
  v_owe   numeric;  -- 我們欠對方（進貨單＋代墊）
  v_due   numeric;  -- 對方欠我們（轉出／調貨單）
  v_net   numeric;
  v_left  numeric;
  v_off   numeric;
  v_cash  numeric;
  v_n     int;
  r       record;
  v_tag   text := '（' || to_char(coalesce(nullif(p->>'date', '')::date, (now() at time zone 'Asia/Taipei')::date), 'FMMM/FMDD') || ' 對帳互抵）';
begin
  select name, payer_id into v_name, v_payer from public.suppliers where id = v_sup and deleted_at is null;
  if v_name is null then raise exception '找不到供應商'; end if;

  -- 1. 先改單價（只限這個供應商的單）
  update public.purchase_lines pl set unit_price = (x->>'unit_price')::numeric
    from jsonb_array_elements(coalesce(p->'prices', '[]'::jsonb)) x, public.purchase_orders po
   where pl.id = (x->>'line_id')::uuid and po.id = pl.purchase_order_id and po.supplier_id = v_sup
     and pl.deleted_at is null and po.deleted_at is null
     and (x->>'unit_price')::numeric >= 0
     and pl.unit_price is distinct from (x->>'unit_price')::numeric;

  -- 2. 要結的單（照改過的單價重算）
  drop table if exists _settle;
  create temp table _settle as
    select s.purchase_order_id as id, s.order_date, s.remaining
      from public.v_purchase_order_status s
     where s.supplier_id = v_sup
       and s.purchase_order_id in (select (x)::uuid from jsonb_array_elements_text(coalesce(p->'order_ids', '[]'::jsonb)) x)
       and abs(s.remaining) >= 0.5;

  if coalesce((p->>'include_advance')::boolean, false) and v_payer is not null then
    select greatest(0, advanced - repaid) into v_adv from public.v_advance_balances where payer_id = v_payer;
    v_adv := coalesce(v_adv, 0);
  end if;

  select count(*), coalesce(sum(greatest(remaining, 0)), 0), coalesce(sum(greatest(-remaining, 0)), 0)
    into v_n, v_owe, v_due from _settle;
  v_owe := v_owe + v_adv;
  if v_n = 0 and v_adv < 0.5 then raise exception '沒有要結清的單'; end if;
  v_net := v_owe - v_due;   -- 正：我們要付；負：對方要付
  if abs(v_net) >= 0.5 and v_acct is null then raise exception '請選錢從哪個帳戶進出'; end if;

  if v_net >= 0 then
    -- 對方欠我們的全部互抵
    for r in select * from _settle where remaining < 0 order by order_date, id loop
      insert into public.transactions(txn_date, type, amount, account_id, payment_kind, supplier_id, purchase_order_id, source, description)
      values (v_date, 'payment', -r.remaining, null, 'supplier_refund', v_sup, r.id, 'manual', '收回貨款：' || v_name || ' ' || to_char(r.order_date, 'FMMM/FMDD') || v_tag);
    end loop;
    v_left := v_due;
    -- 我們欠的：先用互抵的錢，不夠的才從帳戶付
    for r in select * from _settle where remaining > 0 order by order_date, id loop
      v_off := least(r.remaining, v_left); v_left := v_left - v_off; v_cash := r.remaining - v_off;
      if v_off >= 0.005 then
        insert into public.transactions(txn_date, type, amount, account_id, payment_kind, supplier_id, purchase_order_id, source, description)
        values (v_date, 'payment', v_off, null, 'supplier', v_sup, r.id, 'manual', '結清貨款：' || v_name || ' ' || to_char(r.order_date, 'FMMM/FMDD') || v_tag);
      end if;
      if v_cash >= 0.005 then
        insert into public.transactions(txn_date, type, amount, account_id, payment_kind, supplier_id, purchase_order_id, source, description)
        values (v_date, 'payment', v_cash, v_acct, 'supplier', v_sup, r.id, 'manual', '結清貨款：' || v_name || ' ' || to_char(r.order_date, 'FMMM/FMDD'));
      end if;
    end loop;
    if v_adv >= 0.5 then
      v_off := least(v_adv, v_left); v_left := v_left - v_off; v_cash := v_adv - v_off;
      if v_off >= 0.005 then
        insert into public.transactions(txn_date, type, amount, account_id, payment_kind, payer_id, source, description)
        values (v_date, 'payment', v_off, null, 'advance_repay', v_payer, 'manual', '還代墊：' || v_name || v_tag);
      end if;
      if v_cash >= 0.005 then
        insert into public.transactions(txn_date, type, amount, account_id, payment_kind, payer_id, source, description)
        values (v_date, 'payment', v_cash, v_acct, 'advance_repay', v_payer, 'manual', '還代墊：' || v_name);
      end if;
    end if;
  else
    -- 我們欠的全部互抵
    for r in select * from _settle where remaining > 0 order by order_date, id loop
      insert into public.transactions(txn_date, type, amount, account_id, payment_kind, supplier_id, purchase_order_id, source, description)
      values (v_date, 'payment', r.remaining, null, 'supplier', v_sup, r.id, 'manual', '結清貨款：' || v_name || ' ' || to_char(r.order_date, 'FMMM/FMDD') || v_tag);
    end loop;
    if v_adv >= 0.5 then
      insert into public.transactions(txn_date, type, amount, account_id, payment_kind, payer_id, source, description)
      values (v_date, 'payment', v_adv, null, 'advance_repay', v_payer, 'manual', '還代墊：' || v_name || v_tag);
    end if;
    v_left := v_owe;
    -- 對方欠我們的：先扣互抵，剩下的收進帳戶
    for r in select * from _settle where remaining < 0 order by order_date, id loop
      v_off := least(-r.remaining, v_left); v_left := v_left - v_off; v_cash := -r.remaining - v_off;
      if v_off >= 0.005 then
        insert into public.transactions(txn_date, type, amount, account_id, payment_kind, supplier_id, purchase_order_id, source, description)
        values (v_date, 'payment', v_off, null, 'supplier_refund', v_sup, r.id, 'manual', '收回貨款：' || v_name || ' ' || to_char(r.order_date, 'FMMM/FMDD') || v_tag);
      end if;
      if v_cash >= 0.005 then
        insert into public.transactions(txn_date, type, amount, account_id, payment_kind, supplier_id, purchase_order_id, source, description)
        values (v_date, 'payment', v_cash, v_acct, 'supplier_refund', v_sup, r.id, 'manual', '收回貨款：' || v_name || ' ' || to_char(r.order_date, 'FMMM/FMDD'));
      end if;
    end loop;
  end if;

  drop table if exists _settle;
  return jsonb_build_object('orders', v_n, 'advance', v_adv, 'we_owe', v_owe, 'they_owe', v_due, 'net', v_net);
end $$;
grant execute on function public.settle_supplier(jsonb) to authenticated;

-- 阿基：供應商連到付款人
update public.suppliers set payer_id = (select id from public.payers where name = '阿基' and deleted_at is null)
 where name = '阿基' and deleted_at is null and payer_id is null;
