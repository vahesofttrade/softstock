-- Значки типов сырья; «Планки» → «Плёнка».
-- Выполнить один раз в Supabase → SQL Editor (после migration_workshops.sql). Повторный запуск безопасен.
alter table material_types add column if not exists icon text;

update material_types m set icon = v.icon
from (values
  ('Napkins','🍽️'), ('Facial Tissue','🤧'), ('Toilet Paper','🧻'), ('Towels','🧼'), ('Dispenser','🔄'), ('Other','📎'),
  ('Spunlace','🧵'), ('Lotion','🧴'), ('Cap','🔘'), ('Valve','🔓'), ('Clear Valve','🫧'),
  ('Label','🏷️'), ('Plank','🎞️'), ('Carton','📦'), ('Fragrance','🌸')
) as v(type, icon)
where m.type = v.type and m.icon is null;

update material_types set label = 'Плёнка' where type = 'Plank';
update products set name = 'Плёнка' where type = 'Plank' and name = 'Планка';
