-- ============================================================
-- 新しいホーム（CLAUDE.md §12「画面の設計の決定版」）の入れ物
-- ------------------------------------------------------------
-- 適用: plan.sql の後に、SQL Editor で丸ごと実行。何度実行しても安全。
--       既存の行・データは変えない（空の列と、空の表を足すだけ）。
-- 未適用でもアプリは動く（新しいホームで、何で払うか・アイコンなどが保存できないだけ）。
-- 元に戻す: 末尾「9) ロールバック」。
-- ============================================================

-- ---------- 1) 毎月の項目 ----------
-- item_group : fixed=固定費 / variable=変動費（空＝カテゴリの区分から）
-- icon / icon_color : アイコンの名前と色の番号（空＝名前から自動）
-- pay_method : 払い方（口座振替・カード払い・現金）
-- start_month / end_month : 'YYYY-MM'。この月から出す／この月から先は出さない（空＝ずっと）
alter table scheduled_payments add column if not exists item_group  text;
alter table scheduled_payments add column if not exists icon        text;
alter table scheduled_payments add column if not exists icon_color  integer;
alter table scheduled_payments add column if not exists pay_method  text;
alter table scheduled_payments add column if not exists start_month text;
alter table scheduled_payments add column if not exists end_month   text;
alter table scheduled_payments drop constraint if exists scheduled_payments_item_group_check;
alter table scheduled_payments add  constraint scheduled_payments_item_group_check check (item_group in ('fixed','variable'));
alter table scheduled_payments drop constraint if exists scheduled_payments_months_check;
alter table scheduled_payments add  constraint scheduled_payments_months_check
  check (start_month ~ '^[0-9]{4}-[0-9]{2}$' and end_month ~ '^[0-9]{4}-[0-9]{2}$');

-- ---------- 2) 特別費 ----------
alter table special_expenses add column if not exists icon       text;
alter table special_expenses add column if not exists icon_color integer;
alter table special_expenses add column if not exists pay_method text;

-- ---------- 3) 月×項目：何で払うか ----------
-- source : salary=給料 / savings=貯金 / bonus=賞与 / extra=臨時収入 / none=未定
--          （空なら、毎月の項目は給料・特別費は未定とみなす）
-- 特別費は、払う月の行（kind='big'）に入れる。
alter table plan_lines add column if not exists source text;
alter table plan_lines drop constraint if exists plan_lines_source_check;
alter table plan_lines add  constraint plan_lines_source_check check (source in ('salary','savings','bonus','extra','none'));

-- ---------- 4) 枠に入る額の手入力（新） ----------
-- 給料・賞与は明細があれば手取りを使うので、明細が無い時や直したい時だけ入る。貯金は accounts.balance。
-- period_month : 給料・臨時収入はその月、賞与は支給月（3月か9月）
create table if not exists plan_pots (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  period_month text not null check (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
  source       text not null check (source in ('salary','bonus','extra')),
  amount       integer not null check (amount >= 0),
  created_at   timestamptz not null default now(),
  unique (user_id, period_month, source)
);
alter table plan_pots enable row level security;
drop policy if exists "household rw" on plan_pots;
drop policy if exists "own rows"     on plan_pots;
do $$
begin
  if to_regprocedure('in_my_household(uuid)') is not null then
    create policy "household rw" on plan_pots for all
      using ( user_id = auth.uid() or in_my_household(user_id) )
      with check ( user_id = auth.uid() or in_my_household(user_id) );
  else
    create policy "own rows" on plan_pots for all using ( user_id = auth.uid() ) with check ( user_id = auth.uid() );
  end if;
end $$;

-- ============================================================
-- 9) ロールバック
-- ============================================================
-- drop table if exists plan_pots;
-- alter table plan_lines drop column if exists source;
-- alter table special_expenses drop column if exists icon, drop column if exists icon_color, drop column if exists pay_method;
-- alter table scheduled_payments drop column if exists item_group, drop column if exists icon, drop column if exists icon_color,
--   drop column if exists pay_method, drop column if exists start_month, drop column if exists end_month;
