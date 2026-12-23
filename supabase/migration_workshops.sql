-- =====================================================================
--  SoftStock: цеха.
--  Бумажный цех — всё сырьё, как сейчас, кроме Spunlace.
--  Цех влажных салфеток — Spunlace + лосьон, крышки, клапаны, этикетки,
--  планки, картон, отдушка. У каждого типа сырья своя единица (кг, л, шт).
--  Новые цеха потом добавляются строками в workshops и material_types.
--  Выполнить один раз в Supabase → SQL Editor. Повторный запуск безопасен.
-- =====================================================================

create table if not exists workshops (
  code  text primary key,          -- paper, wetwipes, ...
  name  text not null,             -- как показывать в программе
  icon  text,
  sort  integer not null default 0
);

create table if not exists material_types (
  type      text primary key,      -- значение products.type
  workshop  text not null references workshops(code) on update cascade,
  label     text,                  -- название по-русски (если отличается от type)
  unit      text not null default 'кг',
  color     text,
  sort      integer not null default 0
);

insert into workshops (code, name, icon, sort) values
  ('paper',    'Бумажный цех',            '📄', 1),
  ('wetwipes', 'Цех влажных салфеток',    '💧', 2)
on conflict (code) do nothing;

insert into material_types (type, workshop, label, unit, color, sort) values
  ('Napkins',       'paper',    null,                'кг', '#3b82f6', 1),
  ('Facial Tissue', 'paper',    null,                'кг', '#8b5cf6', 2),
  ('Toilet Paper',  'paper',    null,                'кг', '#f59e0b', 3),
  ('Towels',        'paper',    null,                'кг', '#0F6E56', 4),
  ('Dispenser',     'paper',    null,                'кг', '#f97316', 5),
  ('Other',         'paper',    null,                'кг', '#6b7280', 9),
  ('Spunlace',      'wetwipes', null,                'кг', '#06b6d4', 1),
  ('Lotion',        'wetwipes', 'Лосьон',            'л',  '#0ea5e9', 2),
  ('Cap',           'wetwipes', 'Крышки',            'шт', '#14b8a6', 3),
  ('Valve',         'wetwipes', 'Клапаны Open',      'шт', '#22c55e', 4),
  ('Clear Valve',   'wetwipes', 'Прозрачный клапан', 'шт', '#84cc16', 5),
  ('Label',         'wetwipes', 'Этикетки',          'шт', '#a855f7', 6),
  ('Plank',         'wetwipes', 'Плёнка',            'шт', '#eab308', 7),
  ('Carton',        'wetwipes', 'Картон',            'шт', '#b45309', 8),
  ('Fragrance',     'wetwipes', 'Отдушка',           'кг', '#ec4899', 9)
on conflict (type) do nothing;

-- старое ограничение «тип только из 7 значений» заменяем ссылкой на material_types
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'products'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table products drop constraint %I', c.conname);
  end loop;
end $$;

-- на случай товаров с типом, которого нет в списке, — относим их в бумажный цех
insert into material_types (type, workshop, unit, sort)
select distinct p.type, 'paper', 'кг', 50 from products p
where not exists (select 1 from material_types m where m.type = p.type)
on conflict (type) do nothing;

do $$ begin
  alter table products add constraint products_type_fk foreign key (type) references material_types(type) on update cascade;
exception when duplicate_object then null; end $$;

-- для сырья без ширины и слоёв (крышки, лосьон...) слои не обязательны
alter table products alter column ply drop not null;

-- стартовые позиции цеха влажных салфеток (остаток 0; названия можно менять в Products)
insert into products (name, type, ply, balance)
select v.name, v.type, null, 0
from (values
  ('Лосьон PREMIX',      'Lotion'),
  ('Крышка — вид 1',     'Cap'),
  ('Крышка — вид 2',     'Cap'),
  ('Клапан Open',        'Valve'),
  ('Прозрачный клапан',  'Clear Valve'),
  ('Этикетка',           'Label'),
  ('Плёнка',             'Plank'),
  ('Картон',             'Carton'),
  ('Отдушка',            'Fragrance')
) as v(name, type)
where not exists (select 1 from products p where p.type = v.type);

-- справочники читают все вошедшие, меняет администратор
alter table workshops      enable row level security;
alter table material_types enable row level security;
drop policy if exists workshops_read on workshops;
create policy workshops_read on workshops for select using (auth.uid() is not null);
drop policy if exists material_types_read on material_types;
create policy material_types_read on material_types for select using (auth.uid() is not null);
