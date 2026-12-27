import { supabase } from './supabase'
import type { Account, Category, Transaction, Division, TxType, ScheduledPayment, ScheduledStatus, RakutenTx } from './types'
import type { Repeat, AccountRole } from './types'
import {
  netIncomes, type PlanInput, type PlanLine, type FundUse, type PlanRule, type BigPayment, type TxLite,
} from './plan/allocation'
import type { HomeInput, PotAmount } from './plan/home'

// ---------- 取得 ----------
export async function listAccounts(includeArchived = false): Promise<Account[]> {
  let q = supabase.from('accounts').select('*').order('sort_order')
  if (!includeArchived) q = q.eq('archived', false)
  const { data } = await q
  return (data ?? []) as Account[]
}

export async function listCategories(includeArchived = false): Promise<Category[]> {
  let q = supabase.from('categories').select('*').order('sort_order')
  if (!includeArchived) q = q.eq('archived', false)
  const { data } = await q
  return (data ?? []) as Category[]
}

export interface TxFilter {
  type?: TxType | ''
  categoryId?: string
  accountId?: string
  person?: string
}

export async function listTransactions(startISO: string, endISO: string, f: TxFilter = {}): Promise<Transaction[]> {
  let q = supabase.from('transactions').select('*')
    .gte('date', startISO).lt('date', endISO)
    .order('date', { ascending: false }).order('created_at', { ascending: false })
  if (f.type) q = q.eq('type', f.type)
  if (f.categoryId) q = q.eq('category_id', f.categoryId)
  if (f.accountId) q = q.eq('account_id', f.accountId)
  if (f.person) q = q.eq('person', f.person)
  const { data } = await q
  return (data ?? []) as Transaction[]
}

// ---------- 取引 CRUD ----------
export interface TxInput {
  date: string; amount: number; type: TxType
  category_id: string | null; account_id: string | null; to_account_id?: string | null
  person: string | null; memo: string; source?: string
}
export async function insertTransaction(t: TxInput) {
  return supabase.from('transactions').insert({ source: 'manual', ...t })
}
export async function updateTransaction(id: string, t: Partial<TxInput>) {
  return supabase.from('transactions').update(t).eq('id', id)
}
export async function deleteTransaction(id: string) {
  return supabase.from('transactions').delete().eq('id', id)
}

// ---------- 口座 CRUD ----------
export async function upsertAccount(a: Partial<Account> & { id?: string; user_id?: string }) {
  if (a.id) return supabase.from('accounts').update(a).eq('id', a.id)
  return supabase.from('accounts').insert(a)
}
export async function archiveAccount(id: string, archived: boolean) {
  return supabase.from('accounts').update({ archived }).eq('id', id)
}
// 毎月この口座へ振り分ける計画額を設定（accounts.monthly_alloc。列未追加だとエラーを返す）
export async function setAccountAlloc(id: string, amount: number | null) {
  return supabase.from('accounts').update({ monthly_alloc: amount }).eq('id', id)
}

// ---------- カテゴリ CRUD ----------
export async function upsertCategory(c: Partial<Category> & { id?: string; user_id?: string }) {
  if (c.id) return supabase.from('categories').update(c).eq('id', c.id)
  return supabase.from('categories').insert(c)
}
export async function archiveCategory(id: string, archived: boolean) {
  return supabase.from('categories').update({ archived }).eq('id', id)
}
// 名前が一致するカテゴリを返す。無ければ指定区分で新規作成して返す。
// 給与取込で控除（例: 子育支援金）に対応する税カテゴリが未作成のとき自動で用意するのに使う。
export async function ensureCategory(name: string, division: Division, userId: string): Promise<Category | null> {
  const existing = await listCategories()
  const hit = existing.find(c => c.name === name)
  if (hit) return hit
  const { data, error } = await supabase.from('categories').insert({ name, division, user_id: userId }).select().single()
  if (error) return null
  return data as Category
}
// 貯金の目標額を設定（categories.goal_amount。列未追加だとエラーを返す）
export async function setCategoryGoal(id: string, goal: number | null) {
  return supabase.from('categories').update({ goal_amount: goal }).eq('id', id)
}
// 指定カテゴリ群への支出（＝貯蓄の積立）の累計を category_id ごとに合計（全期間）
export async function sumSavingByCategory(categoryIds: string[]): Promise<Record<string, number>> {
  if (categoryIds.length === 0) return {}
  const { data } = await supabase.from('transactions').select('category_id, amount')
    .eq('type', 'expense').in('category_id', categoryIds)
  const m: Record<string, number> = {}
  for (const t of (data ?? []) as { category_id: string | null; amount: number }[]) {
    if (t.category_id) m[t.category_id] = (m[t.category_id] ?? 0) + t.amount
  }
  return m
}

// ---------- 予算 ----------
export interface Budget { id: string; category_id: string; period_month: string; amount: number }
export async function listBudgets(periodMonth: string): Promise<Budget[]> {
  const { data } = await supabase.from('budgets').select('*').eq('period_month', periodMonth)
  return (data ?? []) as Budget[]
}
export async function setBudget(categoryId: string, periodMonth: string, amount: number, userId: string) {
  // 既存があれば更新、なければ作成
  const { data } = await supabase.from('budgets').select('id')
    .eq('category_id', categoryId).eq('period_month', periodMonth).maybeSingle()
  if (data?.id) return supabase.from('budgets').update({ amount }).eq('id', data.id)
  return supabase.from('budgets').insert({ category_id: categoryId, period_month: periodMonth, amount, user_id: userId })
}
// 指定した年の12予算月（'Y-01'〜'Y-12'）の予算をまとめて取得（年間・月次ビューの「予定額」用）
export async function listBudgetsForYear(year: number): Promise<Budget[]> {
  const { data } = await supabase.from('budgets').select('*')
    .gte('period_month', `${year}-01`).lte('period_month', `${year}-12`)
  return (data ?? []) as Budget[]
}
// あるカテゴリの予算を、その年の12予算月すべてに同額で設定（固定費の一括入力用）。
// amount<=0 のときはその年の該当カテゴリの予算行を削除（＝未設定に戻す）。
export async function setBudgetAllMonths(categoryId: string, year: number, amount: number, userId: string) {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  if (amount <= 0) {
    return supabase.from('budgets').delete().eq('category_id', categoryId)
      .gte('period_month', `${year}-01`).lte('period_month', `${year}-12`)
  }
  const { data } = await supabase.from('budgets').select('period_month')
    .eq('category_id', categoryId).gte('period_month', `${year}-01`).lte('period_month', `${year}-12`)
  const have = new Set((data ?? []).map(b => (b as { period_month: string }).period_month))
  const toInsert = months.filter(m => !have.has(m))
  const toUpdate = months.filter(m => have.has(m))
  if (toUpdate.length) {
    await supabase.from('budgets').update({ amount }).eq('category_id', categoryId).in('period_month', toUpdate)
  }
  if (toInsert.length) {
    await supabase.from('budgets').insert(
      toInsert.map(m => ({ category_id: categoryId, period_month: m, amount, user_id: userId }))
    )
  }
}

// ---------- 定期 ----------
export interface Recurring {
  id: string; name: string; amount: number; type: TxType
  category_id: string | null; account_id: string | null
  cycle: string; day_of_month: number | null; active: boolean; memo: string
}
export async function listRecurring(): Promise<Recurring[]> {
  const { data } = await supabase.from('recurring_rules').select('*').order('day_of_month')
  return (data ?? []) as Recurring[]
}
export async function upsertRecurring(r: Partial<Recurring> & { id?: string; user_id?: string }) {
  if (r.id) return supabase.from('recurring_rules').update(r).eq('id', r.id)
  return supabase.from('recurring_rules').insert(r)
}
export async function deleteRecurring(id: string) {
  return supabase.from('recurring_rules').delete().eq('id', id)
}

// 指定した予算月に、未計上の定期を取引として投入（重複防止つき）
export async function postRecurringForMonth(year: number, month: number, startDay: number, existing: Transaction[]) {
  const rules = (await listRecurring()).filter(r => r.active && r.cycle === 'monthly')
  let posted = 0
  for (const r of rules) {
    const day = Math.min(r.day_of_month ?? startDay, 28)
    // 予算月の境界に合わせて暦日を決める（開始日以上ならその月、未満なら翌月扱い）
    const cal = day >= startDay ? new Date(year, month - 1, day) : new Date(year, month, day)
    const iso = `${cal.getFullYear()}-${String(cal.getMonth() + 1).padStart(2, '0')}-${String(cal.getDate()).padStart(2, '0')}`
    const dup = existing.some(t => t.source === 'recurring' && t.category_id === r.category_id && t.amount === r.amount && t.date === iso)
    if (dup) continue
    const { error } = await supabase.from('transactions').insert({
      date: iso, amount: r.amount, type: r.type, category_id: r.category_id,
      account_id: r.account_id, person: null, memo: r.memo || r.name, source: 'recurring',
    })
    if (!error) posted++
  }
  return posted
}

// ---------- 特別費 ----------
export interface SpecialExpense {
  id: string; name: string; year: number; planned_month: number
  budget_amount: number; actual_amount: number | null; is_reserved: boolean
  // 作り替え§12（plan.sql で追加。未適用なら undefined）
  due_day?: number | null; repeat?: Repeat; monthly_amount?: number | null
  saved_opening?: number; account_id?: string | null; created_at?: string
  icon?: string | null; icon_color?: number | null; pay_method?: string | null   // home.sql
}
export async function listSpecialExpenses(year: number): Promise<SpecialExpense[]> {
  const { data } = await supabase.from('special_expenses').select('*')
    .eq('year', year).order('planned_month')
  return (data ?? []) as SpecialExpense[]
}
export async function upsertSpecialExpense(s: Partial<SpecialExpense> & { id?: string; user_id?: string }) {
  if (s.id) return supabase.from('special_expenses').update(s).eq('id', s.id)
  return supabase.from('special_expenses').insert(s)
}
export async function deleteSpecialExpense(id: string) {
  return supabase.from('special_expenses').delete().eq('id', id)
}

// ---------- 世帯（共有・えみ専用ログイン用） ----------
// household_members: 同じ世帯のメンバー（誰がどの世帯か＋person='ゆうき'/'えみ'）。
// RLS で同世帯のデータを共有する（schema_supabase.sql 末尾「世帯共有」/ supabase/household_share.sql）。
// テーブル未作成（移行前）でも null フォールバックで従来どおり動く（＝単一ユーザー・全画面表示）。
export interface Membership { user_id: string; household_id: string; person: string | null; role: 'owner' | 'member' }
export async function getMyMembership(userId: string): Promise<Membership | null> {
  const { data, error } = await supabase.from('household_members')
    .select('user_id, household_id, person, role').eq('user_id', userId).maybeSingle()
  if (error || !data) return null
  return data as Membership
}

// ---------- 設定（世帯で1行＝owner の行を共有） ----------
export interface AppSettings { month_start_day: number; currency: string }
export async function getSettings(): Promise<AppSettings | null> {
  const { data } = await supabase.from('settings').select('month_start_day, currency').limit(1).maybeSingle()
  return (data as AppSettings) ?? null
}
export async function saveSettings(s: Partial<AppSettings>, userId: string) {
  // 設定は世帯で1行。既存があればその行（owner）を更新、なければ作成。
  const { data } = await supabase.from('settings').select('user_id').limit(1).maybeSingle()
  if (data) return supabase.from('settings').update(s).eq('user_id', (data as { user_id: string }).user_id)
  return supabase.from('settings').insert({ ...s, user_id: userId })
}

// ---------- 扶養トラッカー（えみ）----------
// 設定は settings テーブルに相乗り（emi_hourly_wage / emi_year_cap）。
// 列が未追加でも動くよう、取得はエラー時に既定値へフォールバックする。
export interface FuyouConfig { hourly_wage: number; year_cap: number }
const FUYOU_DEFAULT: FuyouConfig = { hourly_wage: 1180, year_cap: 1030000 }   // 時給1,180円 / 103万円（夫の会社の扶養手当の条件）

export async function getFuyouConfig(): Promise<FuyouConfig> {
  const { data, error } = await supabase.from('settings').select('emi_hourly_wage, emi_year_cap').limit(1).maybeSingle()
  if (error || !data) return { ...FUYOU_DEFAULT }
  const d = data as { emi_hourly_wage: number | null; emi_year_cap: number | null }
  return {
    hourly_wage: d.emi_hourly_wage ?? FUYOU_DEFAULT.hourly_wage,
    year_cap: d.emi_year_cap ?? FUYOU_DEFAULT.year_cap,
  }
}
export async function saveFuyouConfig(c: FuyouConfig, userId: string) {
  const payload = { emi_hourly_wage: Math.round(c.hourly_wage), emi_year_cap: Math.round(c.year_cap) }
  const { data } = await supabase.from('settings').select('user_id').limit(1).maybeSingle()
  if (data) return supabase.from('settings').update(payload).eq('user_id', (data as { user_id: string }).user_id)
  return supabase.from('settings').insert({ ...payload, user_id: userId })
}
// 指定した暦年(1/1〜12/31)の「えみ給料」収入を取得（支給日ベース）
export async function listEmiSalaryYear(year: number): Promise<Transaction[]> {
  const cats = await listCategories(true)
  const emi = cats.find(c => c.name === 'えみ給料')
  if (!emi) return []
  return listTransactions(`${year}-01-01`, `${year + 1}-01-01`, { type: 'income', categoryId: emi.id })
}

// 給与明細の追加項目（課税支給額・通勤手当・総労働時間）。扶養トラッカーの蓄積表示に使う。
// テーブル payslip_details が未作成でも、取得は空配列にフォールバックして既存どおり動く。
export interface PayslipDetail {
  person: string; pay_date: string
  gross: number | null; taxable: number | null; commute: number | null; work_minutes: number | null
  transaction_id?: string | null
}
export async function upsertPayslipDetail(d: PayslipDetail) {
  // person + pay_date で一意。user_id は列の default auth.uid() に任せる（transactions と同様）。
  const { data } = await supabase.from('payslip_details').select('id')
    .eq('person', d.person).eq('pay_date', d.pay_date).maybeSingle()
  if (data?.id) return supabase.from('payslip_details').update(d).eq('id', data.id)
  return supabase.from('payslip_details').insert(d)
}
export async function listPayslipDetails(year: number, person = 'えみ'): Promise<PayslipDetail[]> {
  const { data, error } = await supabase.from('payslip_details').select('*')
    .eq('person', person).gte('pay_date', `${year}-01-01`).lt('pay_date', `${year + 1}-01-01`)
  if (error || !data) return []   // テーブル未作成なら空
  return data as PayslipDetail[]
}

// ---------- シフト＆見込み（えみの扶養計画用・後から追加した表） ----------
// shifts: えみの予定シフト（就労日＋時間）。見込み課税収入＝Σ時間×時給 を出す元。
//         将来の Google カレンダー連携（方式2）でもこの shifts を使う。
// fuyou_overrides: 見込み額の手動上書き（就労月 'YYYY-MM' 単位。残業・早上がりのズレを手で直す用）。
// どちらも未作成（移行前）でもアプリは動く（取得は空配列／no-op フォールバック）。
export interface Shift {
  id?: string; person?: string; work_date: string
  start_min: number; end_min: number; break_min?: number; memo?: string
}
export interface FuyouOverride { person?: string; work_month: string; amount: number }

// 就労日が [startISO, endISO) のシフトを取得（昇順）
export async function listShifts(startISO: string, endISO: string, person = 'えみ'): Promise<Shift[]> {
  const { data, error } = await supabase.from('shifts').select('*')
    .eq('person', person).gte('work_date', startISO).lt('work_date', endISO)
    .order('work_date')
  if (error || !data) return []   // 表未作成なら空
  return data as Shift[]
}
export async function upsertShift(s: Shift) {
  if (s.id) return supabase.from('shifts').update(s).eq('id', s.id)
  return supabase.from('shifts').insert({ person: 'えみ', ...s })
}
export async function deleteShift(id: string) {
  return supabase.from('shifts').delete().eq('id', id)
}
export async function listFuyouOverrides(person = 'えみ'): Promise<FuyouOverride[]> {
  const { data, error } = await supabase.from('fuyou_overrides')
    .select('person, work_month, amount').eq('person', person)
  if (error || !data) return []
  return data as FuyouOverride[]
}
// 就労月(YYYY-MM)の見込み額を上書き。null/0 以下なら削除（＝自動計算に戻す）。世帯内の既存行を更新。
export async function setFuyouOverride(workMonth: string, amount: number | null, person = 'えみ') {
  const { data } = await supabase.from('fuyou_overrides').select('id')
    .eq('person', person).eq('work_month', workMonth).maybeSingle()
  const id = (data as { id: string } | null)?.id
  if (amount == null || amount <= 0) {
    return id ? supabase.from('fuyou_overrides').delete().eq('id', id) : { error: null }
  }
  if (id) return supabase.from('fuyou_overrides').update({ amount }).eq('id', id)
  return supabase.from('fuyou_overrides').insert({ person, work_month: workMonth, amount })
}

// ---------- 支払い予定（引落の事前把握・キャッシュ準備用） ----------
// テーブル scheduled_payments が未作成でも、取得は空配列にフォールバックして既存どおり動く。
export interface ScheduledInput {
  name: string; amount: number; due_date: string
  account_id: string | null; category_id: string | null
  status?: ScheduledStatus; memo?: string
}
export async function listScheduledPayments(includePaid = false): Promise<ScheduledPayment[]> {
  let q = supabase.from('scheduled_payments').select('*').order('due_date')
  if (!includePaid) q = q.neq('status', 'paid')
  const { data, error } = await q
  if (error || !data) return []   // 未作成でも動く
  return data as ScheduledPayment[]
}
export async function upsertScheduledPayment(p: Partial<ScheduledPayment> & { id?: string; user_id?: string }) {
  if (p.id) return supabase.from('scheduled_payments').update(p).eq('id', p.id)
  return supabase.from('scheduled_payments').insert(p)
}
export async function deleteScheduledPayment(id: string) {
  return supabase.from('scheduled_payments').delete().eq('id', id)
}
export async function setScheduledStatus(id: string, status: ScheduledStatus) {
  return supabase.from('scheduled_payments').update({ status }).eq('id', id)
}

// ---------- 楽天カード明細（別管理の分析用） ----------
// テーブル未作成でも取得は空配列にフォールバック。
export interface RakutenItemInput {
  use_date: string; merchant: string; amount: number; person: string; category: string
}
export async function listRakutenTx(): Promise<RakutenTx[]> {
  const { data, error } = await supabase.from('rakuten_transactions').select('*')
    .order('use_date', { ascending: false })
  if (error || !data) return []
  return data as RakutenTx[]
}
// 請求月(statement_month)単位で置き換え（再取込で重複しない）。
// 既定では手直し済みの店カテゴリを引き継ぐ。recategorize=true なら引き継がず、
// 取込時の自動分類（parse.ts の最新ルール）で全件を上書きする（ルール更新の反映用）。
export async function replaceRakutenStatement(statementMonth: string, items: RakutenItemInput[], recategorize = false) {
  const map = new Map<string, string>()
  if (!recategorize) {
    const { data: ex } = await supabase.from('rakuten_transactions').select('merchant, category')
    for (const r of (ex ?? []) as { merchant: string; category: string }[]) map.set(r.merchant, r.category)
  }
  await supabase.from('rakuten_transactions').delete().eq('statement_month', statementMonth)
  const rows = items.map(it => ({
    use_date: it.use_date, merchant: it.merchant, amount: it.amount, person: it.person,
    category: map.get(it.merchant) ?? it.category, statement_month: statementMonth,
  }))
  return supabase.from('rakuten_transactions').insert(rows)
}
// 店名でカテゴリを一括変更（手直し）。
export async function updateRakutenCategoryByMerchant(merchant: string, category: string) {
  return supabase.from('rakuten_transactions').update({ category }).eq('merchant', merchant)
}

// 給与明細の再取込時、同じ明細で前回登録した取引（収入＋控除）を置き換えるために削除する。
// memo の識別マーカー(#ps:...)が一致するもの、または旧データ（マーカー無し）の同一人・同日のOCR取引を消す。
export async function deleteOcrPayslipTx(date: string, person: string | null, marker: string): Promise<number> {
  let q = supabase.from('transactions').select('id, memo').eq('date', date).eq('source', 'ocr')
  if (person) q = q.eq('person', person)   // 別人の明細は消さない
  const { data } = await q
  const ids = (data ?? [])
    .filter(t => { const m = (t as { memo?: string }).memo ?? ''; return m.includes(marker) || !m.includes('#ps:') })
    .map(t => (t as { id: string }).id)
  if (ids.length) await supabase.from('transactions').delete().in('id', ids)
  return ids.length
}

// ---------- 全データ書き出し（バックアップ／分析用） ----------
// 全テーブルを本人ぶんだけ取得して1つのJSONにまとめる（RLSで本人=世帯のデータのみ）。
// 未作成の表はエラーになるが握りつぶして空配列にし、_errors に記録する。
export async function exportAllData(): Promise<Record<string, unknown>> {
  const tables = [
    'settings', 'accounts', 'categories', 'budgets', 'recurring_rules',
    'transactions', 'special_expenses', 'scheduled_payments', 'payslip_details',
    'rakuten_transactions', 'shifts', 'fuyou_overrides', 'plan_lines', 'fund_uses', 'plan_pots',
  ]
  const out: Record<string, unknown> = { app: 'yutori', schema: 1, exported_at: new Date().toISOString() }
  const errors: Record<string, string> = {}
  for (const t of tables) {
    const { data, error } = await supabase.from(t).select('*')
    out[t] = data ?? []
    if (error) errors[t] = error.message
  }
  if (Object.keys(errors).length) out._errors = errors
  return out
}

// ---------- 作り替え§12：割り当て（plan.sql） ----------
// 表・列が未適用でも動く：取得は空配列／既定値にフォールバック（新しい画面が空になるだけ）。

// 毎月の項目の決まり（scheduled_payments を広げて使う）。新しい列が無ければ既定値で埋める
export async function listPlanRules(): Promise<PlanRule[]> {
  const { data, error } = await supabase.from('scheduled_payments').select('*')
  if (error || !data) return []
  return (data as ScheduledPayment[]).map(r => ({
    id: r.id, name: r.name, direction: r.direction ?? 'out', amount: r.amount,
    due_day: r.due_day, due_date: r.due_date, account_id: r.account_id, category_id: r.category_id,
    active: r.active ?? true, sort_order: r.sort_order ?? 0, card_source: r.card_source ?? null,
    item_group: r.item_group, icon: r.icon, icon_color: r.icon_color, pay_method: r.pay_method, start_month: r.start_month, end_month: r.end_month,
  }))
}

// 大きな支払い（special_expenses を広げて使う。全部の年）
export async function listBigPayments(): Promise<BigPayment[]> {
  const { data, error } = await supabase.from('special_expenses').select('*')
  if (error || !data) return []
  return (data as SpecialExpense[]).map(b => ({
    id: b.id, name: b.name, year: b.year, planned_month: b.planned_month, due_day: b.due_day ?? null,
    budget_amount: b.budget_amount, actual_amount: b.actual_amount, is_reserved: b.is_reserved,
    monthly_amount: b.monthly_amount ?? null, saved_opening: b.saved_opening ?? 0,
    account_id: b.account_id ?? null, repeat: b.repeat ?? 'once', created_at: b.created_at,
    icon: b.icon, icon_color: b.icon_color, pay_method: b.pay_method,
  }))
}

export async function listPlanLines(): Promise<PlanLine[]> {
  const { data, error } = await supabase.from('plan_lines').select('*').order('period_month')
  if (error || !data) return []
  return data as PlanLine[]
}

// 月×項目の行を保存する。同じ月・同じ項目の行が世帯内にあれば更新（2行にしない）。
// planned/actual/allocated に null を渡すと「決まりの額」「まだ」「未割り当て」に戻る。
export async function savePlanLine(line: Omit<PlanLine, 'id'>) {
  let q = supabase.from('plan_lines').select('id').eq('period_month', line.period_month).eq('kind', line.kind)
  q = line.kind === 'payment' ? q.eq('payment_id', line.payment_id!) : q.eq('special_id', line.special_id!)
  const { data: found, error } = await q.limit(1)
  if (error) return { error }
  const row = { ...line, updated_at: new Date().toISOString() }
  if (found && found.length) return supabase.from('plan_lines').update(row).eq('id', found[0].id)
  return supabase.from('plan_lines').insert(row)
}

export async function listFundUses(): Promise<FundUse[]> {
  const { data, error } = await supabase.from('fund_uses').select('*').order('period_month')
  if (error || !data) return []
  return data as FundUse[]
}
export async function saveFundUse(f: FundUse) {
  if (f.id) return supabase.from('fund_uses').update(f).eq('id', f.id)
  return supabase.from('fund_uses').insert(f)
}
export async function deleteFundUse(id: string) {
  return supabase.from('fund_uses').delete().eq('id', id)
}

// 口座の役割と残高
export async function setAccountRole(id: string, role: AccountRole) {
  return supabase.from('accounts').update({ role }).eq('id', id)
}
export async function setAccountBalance(id: string, balance: number | null, date: string | null) {
  return supabase.from('accounts').update({ balance, balance_date: date }).eq('id', id)
}

// 計算に要るものをまとめて読む（収入の実際は給与明細の取引から手取りを出す）
export async function loadPlanInput(startDay: number, today: string): Promise<PlanInput> {
  const [rules, bigs, lines, funds, accountsRes, catsRes, txRes, cardRes] = await Promise.all([
    listPlanRules(), listBigPayments(), listPlanLines(), listFundUses(),
    supabase.from('accounts').select('*'),
    supabase.from('categories').select('id,name'),
    supabase.from('transactions').select('date,type,amount,category_id,person,source').eq('source', 'ocr'),
    supabase.from('rakuten_transactions').select('statement_month,amount'),
  ])
  const names = new Map(((catsRes.data ?? []) as { id: string; name: string }[]).map(c => [c.id, c.name]))
  const incomeActuals = netIncomes((txRes.data ?? []) as TxLite[], startDay, c => (c && names.get(c)) || 'その他の収入')
  const accounts = ((accountsRes.data ?? []) as Account[]).map(a => ({ id: a.id, name: a.name, role: a.role ?? 'normal' }))
  // 楽天カードの請求月ごとの合計（表が無くても空）
  const cardMap = new Map<string, number>()
  for (const r of (cardRes.data ?? []) as { statement_month: string; amount: number }[]) cardMap.set(r.statement_month, (cardMap.get(r.statement_month) ?? 0) + r.amount)
  const cardTotals = [...cardMap.entries()].map(([month, amount]) => ({ month, amount }))
  return { startDay, today, rules, bigs, lines, funds, incomeActuals, accounts, cardTotals }
}

// ---------- 新しいホーム（home.sql） ----------
// 計算に要るものをまとめて読む。plan_pots や列が未適用でも動く（空になるだけ）
export async function loadHomeInput(startDay: number, today: string): Promise<{ inp: HomeInput; accounts: Account[] }> {
  const [plan, accounts, cats, pots, alive] = await Promise.all([
    loadPlanInput(startDay, today), listAccounts(), listCategories(true), supabase.from('plan_pots').select('*'),
    supabase.from('scheduled_payments').select('id').limit(1),
  ])
  if (alive.error) throw alive.error   // 通信できない時に「0円」と見せない（ほかの取得は失敗すると空になるため）
  const s = accounts.find(a => a.role === 'savings')
  return {
    accounts,
    inp: {
      ...plan,
      divisions: Object.fromEntries(cats.map(c => [c.id, c.division])),
      pots: (pots.data ?? []) as PotAmount[],
      savings: s && s.balance != null ? { accountId: s.id, balance: s.balance, date: s.balance_date ?? null } : null,
    },
  }
}
// 月×項目の行の一部だけを保存する（ほかの列は変えない）
export async function patchPlanLine(month: string, kind: 'payment' | 'big', id: string, patch: Partial<Pick<PlanLine, 'planned' | 'actual' | 'source'>>) {
  const col = kind === 'payment' ? 'payment_id' : 'special_id'
  const { data: found, error } = await supabase.from('plan_lines').select('id').eq('period_month', month).eq('kind', kind).eq(col, id).limit(1)
  if (error) return { error }
  const row = { ...patch, updated_at: new Date().toISOString() }
  if (found.length) return supabase.from('plan_lines').update(row).eq('id', found[0].id)
  return supabase.from('plan_lines').insert({ ...row, period_month: month, kind, [col]: id })
}
// 毎月の額を month から先すべてに使う。前の月の額は変わらないように、keep の月へ今までの額を書いておく
export async function changeRuleAmountFrom(ruleId: string, month: string, amount: number, oldAmount: number, keep: string[]) {
  const have = await supabase.from('plan_lines').select('id,period_month,planned').eq('kind', 'payment').eq('payment_id', ruleId).lt('period_month', month)
  if (have.error) return have
  const rows = have.data as { id: string; period_month: string; planned: number | null }[]
  const fill = rows.filter(r => r.planned == null).map(r => r.id)
  if (fill.length) { const r = await supabase.from('plan_lines').update({ planned: oldAmount }).in('id', fill); if (r.error) return r }
  const miss = keep.filter(k => k < month && !rows.some(r => r.period_month === k))
  if (miss.length) {
    const r = await supabase.from('plan_lines').insert(miss.map(k => ({ period_month: k, kind: 'payment', payment_id: ruleId, planned: oldAmount })))
    if (r.error) return r
  }
  const upd = await supabase.from('scheduled_payments').update({ amount }).eq('id', ruleId)
  if (upd.error) return upd
  return supabase.from('plan_lines').update({ planned: null }).eq('kind', 'payment').eq('payment_id', ruleId).gte('period_month', month)
}
export async function insertPlanRule(r: Partial<ScheduledPayment>) {
  return supabase.from('scheduled_payments').insert(r).select('id').single()
}
export async function patchPlanRule(id: string, patch: Partial<ScheduledPayment>) {
  return supabase.from('scheduled_payments').update(patch).eq('id', id)
}
export async function insertBig(b: Partial<SpecialExpense>) {
  return supabase.from('special_expenses').insert(b).select('id').single()
}
export async function patchBig(id: string, patch: Partial<SpecialExpense>) {
  return supabase.from('special_expenses').update(patch).eq('id', id)
}
// 枠に入る額の手入力（null で消す＝明細か見込みに戻る）
export async function savePot(month: string, source: PotAmount['source'], amount: number | null) {
  if (amount == null) return supabase.from('plan_pots').delete().eq('period_month', month).eq('source', source)
  const { data: found, error } = await supabase.from('plan_pots').select('id').eq('period_month', month).eq('source', source).limit(1)
  if (error) return { error }
  if (found.length) return supabase.from('plan_pots').update({ amount }).eq('id', found[0].id)
  return supabase.from('plan_pots').insert({ period_month: month, source, amount })
}
// 「貯金」の枠に使う口座は1つだけ
export async function setSavingsAccount(id: string) {
  const r = await supabase.from('accounts').update({ role: 'normal' }).eq('role', 'savings').neq('id', id)
  return r.error ? r : setAccountRole(id, 'savings')
}
