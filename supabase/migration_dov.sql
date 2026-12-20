-- =====================================================================
--  SoftStock: модуль «Доверенности водителям».
--  Выполнить один раз в Supabase → SQL Editor. Повторный запуск безопасен.
-- =====================================================================

-- Поставщики, от которых водители получают груз по доверенности
create table if not exists poa_suppliers (
  id            bigint generated always as identity primary key,
  name          text not null unique,          -- как в тексте: ООО “Архбум Тиссью Групп”
  contract_no   text,                          -- ДП/20
  contract_date date,                          -- 2020-02-07
  goods         text default 'Бумажная основа',
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- Водители и их машины: распознаются один раз, потом выбираются из списка
create table if not exists poa_drivers (
  id            bigint generated always as identity primary key,
  full_name     text not null,                 -- DEMURADZE MERAB (как в паспорте)
  passport_no   text not null,                 -- 25AA17444
  passport_until date,
  vehicle_make  text,                          -- MERCEDES
  vehicle_plate text,                          -- UU114SU
  trailer_plate text,                          -- BB773U
  carrier       text,                          -- текст о перевозчике
  updated_at    timestamptz not null default now(),
  unique (passport_no)
);

-- Журнал выданных доверенностей (номер, кому, от какого поставщика)
create table if not exists poa_log (
  id            bigint generated always as identity primary key,
  doc_no        text,                          -- 13K
  doc_date      date not null default current_date,
  valid_until   date,
  driver_id     bigint references poa_drivers(id) on delete set null,
  supplier_id   bigint references poa_suppliers(id) on delete set null,
  full_name     text,
  passport_no   text,
  vehicle_make  text,
  vehicle_plate text,
  trailer_plate text,
  supplier_name text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);

-- Картинки для доверенности (печать с подписью). Закрыта: видна только вошедшим.
-- Сама печать загружается отдельным файлом dov_stamp.sql (его нет в GitHub).
create table if not exists poa_assets (
  name text primary key,
  data text not null              -- JPEG в base64
);

alter table poa_suppliers enable row level security;
alter table poa_assets    enable row level security;
alter table poa_drivers   enable row level security;
alter table poa_log       enable row level security;

-- Доступ: все вошедшие пользователи SoftStock
do $$
declare t text;
begin
  foreach t in array array['poa_suppliers','poa_drivers','poa_log','poa_assets'] loop
    execute format('drop policy if exists %I on %I', t || '_auth_all', t);
    execute format('create policy %I on %I for all to authenticated using (true) with check (true)', t || '_auth_all', t);
  end loop;
end $$;

-- Первый поставщик из образца
insert into poa_suppliers (name, contract_no, contract_date, goods)
values ('ООО “Архбум Тиссью Групп”', 'ДП/20', '2020-02-07', 'Бумажная основа')
on conflict (name) do nothing;
