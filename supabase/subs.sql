-- サブスクの周期（CLAUDE.md §12「サブスク」）。home.sql の後に実行。列を足すだけで、既存の行は変えない。
-- every_months : 何か月ごとか（空＝毎月）
-- every_days   : 何日ごとか（空＝使わない）
-- どちらかを使う時は、due_date に「払う日のうちの1回」を入れる（そこから先の日を計算で出す）
alter table scheduled_payments add column if not exists every_months integer;
alter table scheduled_payments add column if not exists every_days   integer;
alter table scheduled_payments drop constraint if exists scheduled_payments_every_check;
alter table scheduled_payments add  constraint scheduled_payments_every_check
  check ((every_months is null or every_months between 2 and 24) and (every_days is null or every_days between 2 and 730) and (every_months is null or every_days is null));

-- 元に戻す
-- alter table scheduled_payments drop constraint if exists scheduled_payments_every_check;
-- alter table scheduled_payments drop column if exists every_months, drop column if exists every_days;
