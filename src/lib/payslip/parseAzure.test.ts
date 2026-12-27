import { describe, expect, it } from 'vitest'
import { parseAzureLayout } from './parseAzure'

// 数字は作り物
const table = (rows: string[][]) => ({ rowCount: rows.length, columnCount: rows[0].length, cells: rows.flatMap((r, rowIndex) => r.map((content, columnIndex) => ({ rowIndex, columnIndex, content }))) })
const doc = (extra: string[][]) => ({
  content: '給与 令和 8 年 11 月度\n支給日 令和 8 年 12 月 25 日\n総支給額\n330,000\n差引支給額\n350,000',
  tables: [table([['基本給', '役職手当', '税法上支給額'], ['250.000', '50,000', '300,000'], ['(非)通勤費', '営業交通費', ''], ['20,000', '10,000', '']]),
    table([['健康保険', '厚生年金', '課税対象額'], ['15,000', '30,000', '255,000'], ['算出所得税', '住民税', extra[0][0]], ['5,000', '10,000', extra[1][0]]])],
})
describe('ゆうきの給与明細（OCR）', () => {
  it('税金のかからない分は、通勤費と営業交通費の両方。年末調整で戻る額はマイナスの控除', () => {
    const p = parseAzureLayout(doc([['年調還付額'], ['80,000']]))
    expect(p).toMatchObject({ kind: 'salary', payDate: '2026-12-25', gross: 330000, net: 350000, commute: 30000, taxable: 300000, periodLabel: '令和8年11月度' })
    expect(p.deductions).toContainEqual({ label: '年末調整還付', amount: -80000 })
    expect(p.gross! - p.deductions.reduce((s, d) => s + d.amount, 0)).toBe(p.net)
  })
  it('足りない時は、ふつうの控除', () => { expect(parseAzureLayout(doc([['年調不足額'], ['8,000']])).deductions.filter(d => d.label === '所得税').map(d => d.amount)).toEqual([5000, 8000]) })
})
