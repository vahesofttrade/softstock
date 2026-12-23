-- =====================================================================
--  Цех ватных палочек: полипропилен, краситель, фитиль, этикетка, тара, картон.
--  Выполнить один раз в Supabase → SQL Editor (после migration_workshops.sql
--  и migration_workshops_icons.sql). Повторный запуск безопасен.
-- =====================================================================

insert into workshops (code, name, icon, sort)
values ('cottonswabs', 'Цех ватных палочек', '☁️', 3)
on conflict (code) do nothing;

-- коды типов уникальны во всей программе, поэтому этикетка и картон этого цеха — свои типы
insert into material_types (type, workshop, label, unit, color, sort, icon) values
  ('Polypropylene', 'cottonswabs', 'Полипропилен', 'кг', '#64748b', 1, '⚪'),
  ('Colorant',      'cottonswabs', 'Краситель',    'кг', '#ef4444', 2, '🎨'),
  ('Wick',          'cottonswabs', 'Фитиль',       'кг', '#94a3b8', 3, '🧶'),
  ('CS Label',      'cottonswabs', 'Этикетка',     'шт', '#a855f7', 4, '🏷️'),
  ('CS Container',  'cottonswabs', 'Тара',         'шт', '#0ea5e9', 5, '🫙'),
  ('CS Carton',     'cottonswabs', 'Картон',       'шт', '#b45309', 6, '📦')
on conflict (type) do nothing;

-- стартовые позиции (остаток 0; названия можно менять в Products)
insert into products (name, type, ply, balance)
select v.name, v.type, null, 0
from (values
  ('Полипропилен', 'Polypropylene'),
  ('Краситель',    'Colorant'),
  ('Фитиль',       'Wick'),
  ('Этикетка',     'CS Label'),
  ('Тара',         'CS Container'),
  ('Картон',       'CS Carton')
) as v(name, type)
where not exists (select 1 from products p where p.type = v.type);
