-- 0015：進貨每包另付費用（運費）算進庫存成本；停用的非庫存品項可以不設分類（只影響供應商帳款）
alter table public.items drop constraint if exists items_check;
alter table public.items add constraint items_check check (track_inventory or expense_category_id is not null or not is_active);
alter table public.purchase_lines add column if not exists extra_cost numeric(12,2);
-- v_inventory_flows：unit_cost = unit_price + coalesce(extra_cost, 0)
-- save_purchase：insert 多存 extra_cost（ln->>'extra_cost'）
-- 資料：12/1 三峽 小 50 包 extra_cost = 60；阿基代墊運費那行改用「運費（已算進每包成本）」品項（不算損益）
