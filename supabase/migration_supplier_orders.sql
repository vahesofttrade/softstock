-- =====================================================================
--  Заказы поставщикам (раздел Orders → «Заказ поставщику»).
--  Заказ сканируется (фото / PDF / Excel), строки сопоставляются с товарами.
--  «Осталось по заказу» = заказано − поставки этого поставщика по товару
--  с даты заказа; на эту величину уменьшается «Suggested» в Orders.
--  Выполнить один раз в Supabase → SQL Editor. Повторный запуск безопасен.
-- =====================================================================

create table if not exists supplier_orders (
  id          bigint generated always as identity primary key,
  supplier_id bigint references suppliers(id) on delete set null,
  order_date  date not null default current_date,
  doc_no      text,
  note        text,
  status      text not null default 'open' check (status in ('open','closed')),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);

create table if not exists supplier_order_lines (
  id          bigint generated always as identity primary key,
  order_id    bigint not null references supplier_orders(id) on delete cascade,
  product_id  bigint references products(id) on delete set null,
  raw_name    text,                 -- как написано в заказе
  width_cm    numeric,
  ply         integer,
  gsm         numeric,
  qty_kg      numeric not null check (qty_kg > 0),
  created_at  timestamptz not null default now()
);

create index if not exists supplier_order_lines_order_idx on supplier_order_lines(order_id);
create index if not exists supplier_orders_open_idx on supplier_orders(supplier_id) where status = 'open';

alter table supplier_orders      enable row level security;
alter table supplier_order_lines enable row level security;

drop policy if exists supplier_orders_select on supplier_orders;
drop policy if exists supplier_orders_write  on supplier_orders;
create policy supplier_orders_select on supplier_orders for select using (auth.uid() is not null);
create policy supplier_orders_write  on supplier_orders for all using (is_editor()) with check (is_editor());

drop policy if exists supplier_order_lines_select on supplier_order_lines;
drop policy if exists supplier_order_lines_write  on supplier_order_lines;
create policy supplier_order_lines_select on supplier_order_lines for select using (auth.uid() is not null);
create policy supplier_order_lines_write  on supplier_order_lines for all using (is_editor()) with check (is_editor());
