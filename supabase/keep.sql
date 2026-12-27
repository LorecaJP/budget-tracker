-- 口座の使い方に 'keep'（本来の貯金。使わない・残高を見るだけ）を足す。今ある行は変えない。何度実行してもよい
alter table accounts drop constraint if exists accounts_role_check;
alter table accounts add  constraint accounts_role_check check (role in ('normal','salary','savings','keep'));
-- ロールバック：update accounts set role='normal' where role='keep'; のあと、上の2行を 'keep' 無しで実行
