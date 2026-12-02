-- 0013：供應商單筆結清
--   1. 新的付款種類 supplier_refund ＝ 供應商把錢還給我們（例如阿基付轉出的地瓜錢）：錢進帳戶
--   2. 付款可以指定是哪一張進貨單（purchase_order_id）→ 那一張就算結清
--   3. 每張單的狀態：先算指定給它的付款／收款，沒指定的付款照舊從最早的單開始抵
-- 帳戶餘額、供應商帳款的總數，跟以前算法一致（只多了 supplier_refund 這一種）

alter table public.transactions drop constraint if exists transactions_payment_kind_check;
alter table public.transactions add constraint transactions_payment_kind_check
  check (payment_kind = any (array['supplier','supplier_refund','rent_prepay','advance_repay','settlement']));
alter table public.transactions drop constraint if exists chk_pay_supplier;
alter table public.transactions add constraint chk_pay_supplier
  check (payment_kind is distinct from 'supplier' and payment_kind is distinct from 'supplier_refund' or supplier_id is not null);

-- 帳戶明細：supplier_refund 是錢進來（+）
create or replace view public.v_account_ledger with (security_invoker = true) as
with rows as (
  select t.account_id, t.txn_date, t.id as txn_id, t.type, t.created_at,
         case when t.type = 'income' then t.amount
              when t.type = 'payment' and t.payment_kind = 'supplier_refund' then t.amount
              else - t.amount end as delta,
         coalesce(t.description, c.name,
           case when t.type = 'transfer' then '轉出'
                when t.payment_kind = 'supplier' then '付款：' || s.name
                when t.payment_kind = 'supplier_refund' then '收款：' || s.name
                when t.payment_kind = 'rent_prepay' then '預付租金：' || m.name
                when t.payment_kind = 'advance_repay' then '還代墊：' || p.name
                else '付款／結清' end) as label,
         t.note
    from public.transactions t
    left join public.categories c on c.id = t.category_id
    left join public.suppliers s on s.id = t.supplier_id
    left join public.markets m on m.id = t.market_id
    left join public.payers p on p.id = t.payer_id
   where t.deleted_at is null and t.account_id is not null
  union all
  select t.to_account_id, t.txn_date, t.id, 'transfer_in', t.created_at, t.amount,
         coalesce(t.description, '轉入'), t.note
    from public.transactions t
   where t.deleted_at is null and t.type = 'transfer'
)
select r.account_id, r.txn_date, r.txn_id, r.type, r.created_at, r.delta, r.label, r.note,
       a.name as account_name,
       a.opening_balance + sum(r.delta) over (partition by r.account_id order by r.txn_date, r.created_at, r.txn_id rows unbounded preceding) as balance
  from rows r join public.accounts a on a.id = r.account_id
 where a.deleted_at is null;

-- 供應商帳款：已付 ＝ 付款 − 收回
create or replace view public.v_supplier_balances with (security_invoker = true) as
select s.id as supplier_id, s.name,
       coalesce((select sum(pl.amount) from public.purchase_lines pl
                  join public.purchase_orders po on po.id = pl.purchase_order_id
                 where po.supplier_id = s.id and pl.deleted_at is null and po.deleted_at is null), 0) as purchased,
       coalesce((select sum(case when t.payment_kind = 'supplier_refund' then - t.amount else t.amount end)
                   from public.transactions t
                  where t.supplier_id = s.id and t.type = 'payment' and t.payment_kind in ('supplier', 'supplier_refund')
                    and t.deleted_at is null), 0) as paid
  from public.suppliers s where s.deleted_at is null;

-- 每張進貨單的狀態
--   linked    指定給這張單的付款（收款算負）
--   remaining 還沒結的（正 = 我們還欠、負 = 對方還欠我們）
--   status    paid 已結清／partial 部分／unpaid 未付／receivable 對方還沒付
drop view if exists public.v_purchase_order_status;
create view public.v_purchase_order_status with (security_invoker = true) as
with o as (
  select po.id, po.order_date, po.supplier_id, po.created_at,
         coalesce((select sum(pl.amount) from public.purchase_lines pl where pl.purchase_order_id = po.id and pl.deleted_at is null), 0) as total,
         coalesce((select sum(case when t.payment_kind = 'supplier_refund' then - t.amount else t.amount end)
                     from public.transactions t
                    where t.purchase_order_id = po.id and t.type = 'payment' and t.payment_kind in ('supplier', 'supplier_refund')
                      and t.deleted_at is null), 0) as linked
    from public.purchase_orders po
   where po.deleted_at is null
), pool as (
  -- 沒有指定單子的付款（舊的付款、一般付款），照舊從最早的單開始抵
  select t.supplier_id,
         sum(case when t.payment_kind = 'supplier_refund' then - t.amount else t.amount end) as amt
    from public.transactions t
   where t.type = 'payment' and t.payment_kind in ('supplier', 'supplier_refund') and t.deleted_at is null
     and (t.purchase_order_id is null or not exists (select 1 from public.purchase_orders po where po.id = t.purchase_order_id and po.deleted_at is null))
   group by t.supplier_id
), c as (
  select o.*, o.total - o.linked as remaining,
         sum(greatest(o.total - o.linked, 0)) over (partition by o.supplier_id order by o.order_date, o.created_at, o.id) as cum
    from o
)
select c.id as purchase_order_id, c.order_date, c.supplier_id, c.total, c.linked, c.remaining,
       case when c.remaining <= 0 then c.linked
            else c.linked + greatest(0, least(c.remaining, coalesce(p.amt, 0) - (c.cum - c.remaining))) end as paid,
       case when abs(c.remaining) < 0.5 then 'paid'
            when c.remaining < 0 then 'receivable'
            when coalesce(p.amt, 0) >= c.cum then 'paid'
            when coalesce(p.amt, 0) > c.cum - c.remaining or c.linked > 0 then 'partial'
            else 'unpaid' end as status
  from c left join pool p on p.supplier_id = c.supplier_id;

grant select on public.v_purchase_order_status to authenticated;


-- 12/1 兩張給阿基的單，從「大小調換」改標成「轉出」
update public.purchase_orders po set note = replace(note, '大小調換：小 25 包 → 中 0 包', '轉出：給阿基 小 25 包')
 where order_date = '2026-12-01' and deleted_at is null and note like '大小調換：小 25 包 → 中 0 包%'
   and supplier_id = (select id from public.suppliers where name = '阿基');
update public.purchase_orders po set note = replace(note, '大小調換：中 5 包 → 中 0 包', '轉出：給阿基 中 5 包')
 where order_date = '2026-12-01' and deleted_at is null and note like '大小調換：中 5 包 → 中 0 包%'
   and supplier_id = (select id from public.suppliers where name = '阿基');
select order_date, note from public.purchase_orders where order_date = '2026-12-01' and deleted_at is null;
