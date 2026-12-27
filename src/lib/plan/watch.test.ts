import { describe, expect, it } from 'vitest'
import { hits, readWatch, WATCH_DEFAULT, watchMonths } from './watch'

const [dmm, sta] = WATCH_DEFAULT
describe('減らしたい店', () => {
  it('明細の書き方が違っても、同じ店とみなす', () => {
    expect(['DMM.COM', 'ＤＭＭ．ＣＯＭ', 'ﾃﾞｲ-ｴﾑｴﾑﾄﾞﾂﾄｺﾑ'].map(m => hits(dmm, m))).toEqual([true, true, true])
    expect(['ｽﾀ-ﾊﾞﾂｸｽｺ-ﾋ-ｼﾞﾔﾊﾟ', 'スターバックス　コーヒー　ジャパン', 'スターバツクス', 'ファミリーマート'].map(m => hits(sta, m))).toEqual([true, true, true, false])
    expect(hits({ name: 'x', keys: ['', ' '], limit: 0 }, 'なんでも')).toBe(false)
  })
  it('買った月ごとに、明細がある一番新しい月まで数える。使っていない月は0', () => {
    const t = (use_date: string, merchant: string, amount: number) => ({ use_date, merchant, amount })
    const txs = [t('2026-10-03', 'DMM.COM', 1000), t('2026-10-31', 'DMM.COM', 2000), t('2026-12-01', 'DMM.COM', 500), t('2026-12-20', 'ほか', 9)]
    expect(watchMonths(dmm, txs)).toEqual([{ month: '2026-12', count: 1, amount: 500 }, { month: '2026-11', count: 0, amount: 0 }, { month: '2026-10', count: 2, amount: 3000 }])
    expect(watchMonths(dmm, txs, 2).length).toBe(2); expect(watchMonths(dmm, [])).toEqual([])
  })
  it('覚えた内容が壊れていたら、初めの形に戻す', () => {
    expect(readWatch(null)).toBe(WATCH_DEFAULT); expect(readWatch('{')).toBe(WATCH_DEFAULT); expect(readWatch('[]')).toEqual([])
    expect(readWatch('[{"name":"a","keys":["b"],"limit":"-5"},{"x":1}]')).toEqual([{ name: 'a', keys: ['b'], limit: 0 }])
  })
})
