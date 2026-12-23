-- Норма запаса товара (в его единице: кг, л, шт). Пусто — считается как 60 дней расхода.
-- По ней заполняются рисунки на Stock Levels → «Картинки». Выполнить один раз в Supabase → SQL Editor.
alter table products add column if not exists stock_norm numeric;
