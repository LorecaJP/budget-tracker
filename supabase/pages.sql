-- ============================================================
-- 新しい画面の入れ物（特別費・カード・扶養・税金・設定）。home.sql の後に実行する。何度実行しても同じ結果になる。
-- 列と表を足すだけで、既存のデータは変えない。未適用でも画面は動く（保存だけできない）。
-- ============================================================

-- 1) 設定：扶養の時給・1年の上限・1か月の上限（空＝既定値）
alter table settings add column if not exists emi_hourly_wage integer;
alter table settings add column if not exists emi_year_cap    integer;
alter table settings add column if not exists emi_month_hours integer;

-- 2) 特別費：税金のページから出る項目の印（'furusato-2027' / 'nenmatsu-2027'）。budget_amount が 0 の間は計算した額を使う
alter table special_expenses add column if not exists tax_key text;

-- 3) 毎月の項目のカードの印に JCB を足す
alter table scheduled_payments drop constraint if exists scheduled_payments_card_source_check;
alter table scheduled_payments add  constraint scheduled_payments_card_source_check check (card_source in ('rakuten','jcb'));

-- 4) カードの月ごとの手入力。month＝引き落とされる月 'YYYY-MM'
create table if not exists card_months (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card       text not null check (card in ('rakuten','jcb')),
  month      text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  used       integer check (used >= 0),      -- 今日までに使った額
  used_date  date,                           -- その額を入れた日
  billed     integer check (billed >= 0),    -- 請求額（明細を読み込めないカード）
  created_at timestamptz not null default now(),
  unique (user_id, card, month)
);

-- 5) 分割・リボ。first_month＝最初に引き落とされる月
create table if not exists card_installments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card        text not null check (card in ('rakuten','jcb')),
  name        text not null,
  total       integer not null check (total > 0),
  monthly     integer not null check (monthly > 0),
  fee         integer not null default 0 check (fee >= 0),
  first_month text not null check (first_month ~ '^[0-9]{4}-[0-9]{2}$'),
  created_at  timestamptz not null default now()
);

-- 6) 税金の計算に使う収入の見込み。kind：base＝毎月の給料 / jan・jul＝歩合 / mar・sep＝ボーナス / total＝年収 / insurance＝生命保険料控除
create table if not exists tax_inputs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  year       integer not null,
  kind       text not null check (kind in ('base','jan','mar','jul','sep','total','insurance')),
  low        integer check (low >= 0),
  normal     integer check (normal >= 0),
  high       integer check (high >= 0),
  actual     integer check (actual >= 0),    -- 実際の額（年収・控除もここ）
  none       boolean not null default false, -- 歩合「なし」
  created_at timestamptz not null default now(),
  unique (user_id, year, kind)
);

-- RLS（世帯共有。household_share.sql が未適用なら本人だけ）
do $$
declare t text;
begin
  foreach t in array array['card_months','card_installments','tax_inputs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "household rw" on %I', t);
    execute format('drop policy if exists "own rows" on %I', t);
    if to_regprocedure('in_my_household(uuid)') is not null then
      execute format('create policy "household rw" on %I for all using ( user_id = auth.uid() or in_my_household(user_id) ) with check ( user_id = auth.uid() or in_my_household(user_id) )', t);
    else
      execute format('create policy "own rows" on %I for all using ( user_id = auth.uid() ) with check ( user_id = auth.uid() )', t);
    end if;
  end loop;
end $$;

-- 9) ロールバック（使うときだけ、コメントを外して実行。入れた内容は消える）
-- drop table if exists card_months; drop table if exists card_installments; drop table if exists tax_inputs;
-- alter table special_expenses drop column if exists tax_key;
-- alter table settings drop column if exists emi_hourly_wage; alter table settings drop column if exists emi_year_cap; alter table settings drop column if exists emi_month_hours;
