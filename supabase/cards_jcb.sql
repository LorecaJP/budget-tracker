-- カードの明細（rakuten_transactions）に、どのカードかの印を足す。今ある行は全部 'rakuten' になる。何度実行してもよい
alter table rakuten_transactions add column if not exists card text not null default 'rakuten' check (card in ('rakuten','jcb'));
-- ロールバック：delete from rakuten_transactions where card='jcb'; alter table rakuten_transactions drop column card;
