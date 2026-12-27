import { describe, expect, it } from 'vitest'
import { calendar, cellOf, cellsOf, payKeyOf, patterns, summarize, type FuyouData } from './fuyou'

const cfg = { wage: 1000, cap: 1230000, monthHours: 82 }, today = '2026-12-27'
const s = (work_date: string, a = 780, b = 1230) => ({ work_date, start_min: a, end_min: b, break_min: b - a > 360 ? 90 : 0 })
const d: FuyouData = {
  pays: [{ date: '2026-11-30', gross: 95000 }, { date: '2027-01-01', gross: 80000 }],
  details: [{ pay_date: '2026-11-30', commute: 3600, work_minutes: 5400 }],
  overrides: [{ work_month: '2027-02', amount: 50000 }],
  shifts: [s('2027-01-04'), s('2027-01-05'), s('2027-01-31', 570, 930)],
}
describe('扶養', () => {
  it('月初の支給は前の月として扱う', () => { expect(payKeyOf('2027-01-01')).toBe('2026-12'); expect(payKeyOf('2026-11-30')).toBe('2026-11') })
  it('明細 → 手入力 → シフトの順。交通費は除く', () => {
    expect(cellOf(d, '2026-11', cfg, today)).toMatchObject({ state: 'paid', amount: 91400, commute: 3600, hours: 90, days: 10, workKey: '2026-10' })
    expect(cellOf(d, '2027-03', cfg, today)).toMatchObject({ state: 'manual', amount: 50000, hours: 50 })
    expect(cellOf(d, '2027-02', cfg, today)).toMatchObject({ state: 'shift', amount: 18000, hours: 18, days: 3, commute: 1080, open: true })
    expect(cellOf(d, '2026-10', cfg, today)).toMatchObject({ state: 'none', amount: 0, open: false })
  })
  it('あと働ける量は、123万円と月82時間の少ない方', () => {
    const c = cellsOf({ ...d, shifts: [], overrides: [] }, 2027, cfg, today)
    // 2027年1月支給分は12月のシフト（まだ終わっていない）なので12か月
    expect(summarize(c, cfg)).toMatchObject({ total: 0, level: 0, yearYen: 984000, monthYen: 82000, monthHours: 82 })
    expect(summarize(c, { ...cfg, cap: 600000 })).toMatchObject({ yearYen: 600000, monthYen: 50000 })
  })
  it('過ぎた年は、あと0', () => {
    expect(summarize(cellsOf(d, 2025, cfg, today), cfg)).toMatchObject({ yearYen: 0, monthYen: 0 })
  })
  it('カレンダー：月曜始まり・週の合計は前後の月も入れる', () => {
    const w = calendar(d.shifts, '2027-02')
    expect(w[0].days[0]).toMatchObject({ date: '2027-02-01', inMonth: true })
    const j = calendar(d.shifts, '2027-01')
    expect(j[0].days[0]).toMatchObject({ date: '2026-12-28', inMonth: false }); expect(j[1].hours).toBe(12); expect(j.length).toBe(5)
  })
  it('使った時間帯は多い順', () => { expect(patterns(d.shifts)[0]).toEqual({ start: 780, end: 1230, hours: 6 }); expect(patterns(d.shifts)[1].hours).toBe(6) })
})
