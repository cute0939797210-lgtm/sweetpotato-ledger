-- 0017：每張進貨單的結清狀態（取代 0016）
--   指定給某張單的付款／收款先算給那張；
--   沒指定的付款，從最早的單開始「互抵」結清（例如 10/26、10/31 結清 10 月以前全部），
--   之後的單各算各的：我們欠的照順序用剩下的付款抵，對方欠的整筆列為「對方未付」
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
  select t.supplier_id,
         sum(case when t.payment_kind = 'supplier_refund' then - t.amount else t.amount end) as amt
    from public.transactions t
   where t.type = 'payment' and t.payment_kind in ('supplier', 'supplier_refund') and t.deleted_at is null
     and (t.purchase_order_id is null or not exists (select 1 from public.purchase_orders po where po.id = t.purchase_order_id and po.deleted_at is null))
   group by t.supplier_id
), c as (
  select o.*, o.total - o.linked as remaining,
         sum(o.total - o.linked) over (partition by o.supplier_id order by o.order_date, o.created_at, o.id) as cum
    from o
), m as (
  select c.*, coalesce(p.amt, 0) as pool,
         max(c.cum) over (partition by c.supplier_id order by c.order_date, c.created_at, c.id rows unbounded preceding) as maxcum
    from c left join pool p on p.supplier_id = c.supplier_id
), f as (
  select m.*, (m.maxcum <= m.pool + 0.5) as settled from m
), g as (
  select f.*,
         f.pool - coalesce(sum(case when f.settled then f.remaining end) over (partition by f.supplier_id), 0) as leftover,
         sum(case when not f.settled then greatest(f.remaining, 0) else 0 end)
           over (partition by f.supplier_id order by f.order_date, f.created_at, f.id rows unbounded preceding) as poscum
    from f
), e as (
  select g.*,
         case when g.settled then 0
              when g.remaining > 0 then g.remaining - greatest(0, least(g.remaining, g.leftover - (g.poscum - g.remaining)))
              else g.remaining end as outstanding
    from g
)
select e.id as purchase_order_id, e.order_date, e.supplier_id, e.total, e.linked, e.outstanding as remaining,
       e.total - e.outstanding as paid,
       case when abs(e.outstanding) < 0.5 then 'paid'
            when e.outstanding < 0 then 'receivable'
            when e.outstanding >= e.remaining - 0.5 and e.linked = 0 then 'unpaid'
            else 'partial' end as status
  from e;
grant select on public.v_purchase_order_status to authenticated;
