-- 0014：轉出／調貨／大小調換「出去」的包數，從當天或之前最近一批進貨扣（不再從最早那批扣）
create or replace view public.v_fifo_flows with (security_invoker = true) as
with f as (select * from public.v_inventory_flows),
r as (
  select f.ref_id, f.item_id, f.flow_date, f.qty, f.created_at,
         (select p.ref_id from f p where p.kind = 'purchase' and p.item_id = f.item_id and p.flow_date <= f.flow_date
           order by p.flow_date desc, p.created_at desc, p.ref_id desc limit 1) as lot
    from f where f.kind = 'return'
),
r2 as (
  select r.*, sum(r.qty) over (partition by r.lot order by r.flow_date, r.created_at, r.ref_id) as cum
    from r where r.lot is not null
),
a as (
  select r2.ref_id, r2.lot, greatest(0, least(r2.qty, l.qty - (r2.cum - r2.qty))) as alloc
    from r2 join f l on l.ref_id = r2.lot and l.kind = 'purchase'
)
select f.item_id, f.flow_date, f.dir,
       case when f.kind = 'purchase' then f.qty - coalesce((select sum(a.alloc) from a where a.lot = f.ref_id), 0)
            when f.kind = 'return' then f.qty - coalesce((select sum(a.alloc) from a where a.ref_id = f.ref_id), 0)
            else f.qty end as qty,
       f.unit_cost, f.kind, f.ref_id, f.created_at, f.business_day_id
  from f;
grant select on public.v_fifo_flows to authenticated;
do $$ begin
  execute 'create or replace view public.v_fifo_costs with (security_invoker = true) as ' || replace(pg_get_viewdef('public.v_fifo_costs'::regclass), 'v_inventory_flows', 'v_fifo_flows');
  execute replace(pg_get_functiondef('public.day_unit_prices'::regproc), 'public.v_inventory_flows', 'public.v_fifo_flows');
end $$;
