-- =====================================================================
--  Доверенности ↔ Deliveries.
--  1) Поставщик доверенности связывается с поставщиком SoftStock.
--  2) У доверенности есть статус: open (фура едет) / arrived (приехала) / closed (убрана вручную).
--  3) Когда поставка с этим госномером отмечена «получено», доверенность сама
--     переходит в arrived и пропадает из списка фур в Deliveries.
--  Выполнить один раз после migration_dov.sql. Повторный запуск безопасен.
-- =====================================================================

alter table poa_suppliers add column if not exists softstock_supplier_id bigint references suppliers(id) on delete set null;

alter table poa_log add column if not exists status    text not null default 'open';
alter table poa_log add column if not exists closed_at timestamptz;
do $$ begin
  alter table poa_log add constraint poa_log_status_chk check (status in ('open','arrived','closed'));
exception when duplicate_object then null; end $$;

-- Попробуем сами связать Архбум с поставщиком в SoftStock (если найдётся по названию)
update poa_suppliers p set softstock_supplier_id = s.id
from suppliers s
where p.softstock_supplier_id is null
  and p.name ilike '%архбум%'
  and (s.name ilike '%архбум%' or s.name ilike '%arxbum%' or s.name ilike '%arkhbum%' or s.name ilike '%archbum%');

-- госномер без пробелов, дефисов и в верхнем регистре
create or replace function poa_norm_plate(p text) returns text
language sql immutable as $$ select upper(regexp_replace(coalesce(p,''), '[^0-9A-Za-zА-Яа-я]', '', 'g')) $$;

-- поставка получена → закрываем доверенность этой фуры
create or replace function poa_close_on_arrival() returns trigger
language plpgsql security definer set search_path = public as $$
declare plate text := poa_norm_plate(new.plate_no);
begin
  if new.status = 'arrived' and (tg_op = 'INSERT' or old.status is distinct from 'arrived') and plate <> '' then
    update poa_log l set status = 'arrived', closed_at = now()
    where l.status = 'open'
      and (
        (length(poa_norm_plate(l.vehicle_plate)) > 0 and position(poa_norm_plate(l.vehicle_plate) in plate) > 0)
        or (length(poa_norm_plate(l.trailer_plate)) > 0 and position(poa_norm_plate(l.trailer_plate) in plate) > 0)
      )
      and (
        new.supplier_id is null
        or l.supplier_id is null
        or exists (select 1 from poa_suppliers ps
                   where ps.id = l.supplier_id
                     and (ps.softstock_supplier_id is null or ps.softstock_supplier_id = new.supplier_id))
      );
  end if;
  return new;
end $$;

drop trigger if exists trg_poa_close_on_arrival on deliveries;
create trigger trg_poa_close_on_arrival
after insert or update of status on deliveries
for each row execute function poa_close_on_arrival();

create index if not exists poa_log_open_idx on poa_log (status) where status = 'open';
