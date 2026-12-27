// 新しい画面が読むもの（覚えておく名前をここでそろえる）
import { cached, load } from '../cache'
import { getFuyouConfig, listAccounts, listPayslipDates, listRakutenTx, loadFuyou, loadHomeInput, loadTaxData, type FuyouConfig } from '../db'
import { getMonthStartDay } from '../month'
import type { Account, RakutenTx } from '../types'
import type { TaxData } from './tax'
import { todayIso } from './ui'

type Got<T extends (...a: never[]) => Promise<unknown>> = Awaited<ReturnType<T>>
export const seen = {
  home: () => cached<Got<typeof loadHomeInput>>('home'),
  rakuten: () => cached<RakutenTx[]>('rakuten'),
  fuyou: () => cached<Got<typeof loadFuyou>>('fuyou'),
  tax: () => cached<TaxData>('tax'),
  payslips: () => cached<Got<typeof listPayslipDates>>('payslips'),
  accounts: () => cached<Account[]>('accounts'),
  config: () => cached<FuyouConfig>('config'),
}
export const read = {
  home: () => load('home', () => loadHomeInput(getMonthStartDay(), todayIso())),
  rakuten: () => load('rakuten', async () => {
    const t = await listRakutenTx()
    if (!t.length && seen.rakuten()?.length) throw new Error('カードの明細を読めません')   // 失敗すると空が返るため
    return t
  }),
  fuyou: () => load('fuyou', loadFuyou),
  tax: () => load('tax', loadTaxData),
  payslips: () => load('payslips', listPayslipDates),
  accounts: () => load('accounts', () => listAccounts()),
  config: () => load('config', getFuyouConfig),
}
// 起動した後に、ほかのタブの分も先に読んでおく（えみは扶養だけ）
export async function prefetch(emi: boolean) {
  const keys: (keyof typeof read)[] = emi ? ['config'] : ['rakuten', 'fuyou', 'tax', 'payslips', 'accounts', 'config']
  await Promise.allSettled(keys.filter(k => !seen[k]()).map(k => read[k]()))
}
