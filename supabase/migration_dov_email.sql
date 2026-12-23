-- Доверенности: адреса почты у поставщиков и отметка об отправке.
-- Выполнить один раз в Supabase → SQL Editor. Повторный запуск безопасен.
alter table poa_suppliers add column if not exists emails text;      -- кому слать: адреса через запятую
alter table poa_suppliers add column if not exists emails_cc text;   -- копия (необязательно)
alter table poa_log add column if not exists emailed_at timestamptz;
alter table poa_log add column if not exists emailed_to text;
