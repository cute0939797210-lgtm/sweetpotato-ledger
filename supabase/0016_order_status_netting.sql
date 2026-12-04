-- 0016：每張進貨單的結清狀態改成「互相抵帳」
--   指定給某張單的付款／收款先算給那張；其餘付款跟所有單據互抵，剩下的差額只算在最近的單上，舊單都算結清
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
  select o.*, o.total - o.linked as remaining from o
), s as (
  select c.supplier_id, sum(c.remaining) - coalesce(max(p.amt), 0) as r
    from c left join pool p on p.supplier_id = c.supplier_id group by c.supplier_id
), d as (
  select c.*, s.r,
         sum(case when sign(c.remaining) = sign(s.r) then abs(c.remaining) else 0 end)
           over (partition by c.supplier_id order by c.order_date desc, c.created_at desc, c.id desc rows unbounded preceding) as acc
    from c join s on s.supplier_id = c.supplier_id
), e as (
  select d.*,
         case when s_ok then sign(d.r) * greatest(0, least(abs(d.remaining), abs(d.r) - (d.acc - abs(d.remaining)))) else 0 end as outstanding
    from (select d.*, (abs(d.r) >= 0.5 and sign(d.remaining) = sign(d.r)) as s_ok from d) d
)
select e.id as purchase_order_id, e.order_date, e.supplier_id, e.total, e.linked, e.outstanding as remaining,
       e.total - e.outstanding as paid,
       case when abs(e.outstanding) < 0.5 then 'paid'
            when e.outstanding < 0 then 'receivable'
            when e.outstanding >= e.remaining - 0.5 and e.linked = 0 then 'unpaid'
            else 'partial' end as status
  from e;
grant select on public.v_purchase_order_status to authenticated;
