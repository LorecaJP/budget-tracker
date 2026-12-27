import { describe, expect, it } from 'vitest'
import { csvRows, decodeCsv, parseCardCsv } from './cardcsv'
import { parseRakuten } from './rakuten/parse'

const R = (m: number, rows: string[]) => '\uFEFF' + [`"利用日","利用店名・商品名","利用者","支払方法","利用金額","手数料/利息","支払総額","${m}月支払金額","当月請求額","${m % 12 + 1}月繰越残高","新規サイン"`, ...rows].join('\n')
const J = `"","","今回のお支払日","2026/01/13"\r\n"","","今回のお支払金額合計(￥)","13,277"\r\n"【ご利用明細】"\r\n"ご利用者","カテゴリ","ご利用日","ご利用先など","ご利用金額(￥)","支払区分","今回回数","訂正サイン","お支払い金額(￥)","国内／海外","摘要","備考"\r\n"****","≪国内≫"," 2025/09/13","テスト電器","90,000","１０","3","","10,000","国内","内手数料",""\r\n"****","≪国内≫"," 2025/11/14","テスト商店","3,000","Ｓ１","1","","3,277","国内","",""\r\n`
describe('カードのCSV', () => {
  it('楽天：高速代も読み、日付の無い行は飛ばす。請求月は見出しから', () => {
    const c = parseCardCsv(R(12, ['"2026/11/30","ローソン","家族","1回払い","350","0","350","350","350","0","*"', '"2026/10/19","ＥＴＣカード売上","ETC","1回払い","250","0","250","250","250","0","*"', '"","ﾃﾝﾘ","","","","","","","","",""', '"2026/11/02","テレビ","本人","分割10回払い","50000","0","50000","5000","5000","45000","*"']))!
    expect(c).toMatchObject({ card: 'rakuten', statement_month: '2026-12', total: 5600 })
    expect(c.items.map(i => [i.person, i.category])).toEqual([['家族', '食・カフェ'], ['ETC', '交通'], ['本人', '分割・リボ']])
  })
  it('楽天：1月の請求は次の年', () => { expect(parseCardCsv(R(1, ['"2026/12/30","A","本人","1回払い","10","0","10","10","10","0","*"']))!.statement_month).toBe('2027-01') })
  it('JCB：分割は今回の分。合計が請求額と合う', () => {
    const c = parseCardCsv(J)!
    expect(c).toMatchObject({ card: 'jcb', statement_month: '2026-01', total: 13277, stated: 13277 })
    expect(c.items.map(i => [i.use_date, i.amount, i.category])).toEqual([['2025-09-13', 10000, '分割・リボ'], ['2025-11-14', 3277, 'その他']])
  })
  it('Shift_JIS も読む。ほかのCSVは読まない', () => {
    expect(decodeCsv(new Uint8Array([0x83, 0x4a, 0x81, 0x5b, 0x83, 0x68]).buffer)).toBe('カード'); expect(parseCardCsv('a,b\n1,2')).toBeNull(); expect(csvRows('"a,""b",c')).toEqual([['a,"b', 'c']])
  })
  it('楽天のPDFでも、高速代（利用者がETC）を読み飛ばさない', () => {
    const p = parseRakuten(['2026/10/19 ＥＴＣカード売上 ETC 1回払い 250 0 250', '2026/11/30 ローソン 家族 1回払い 350 0 350'], '2026年12月ご請求金額')
    expect(p.total).toBe(600)
  })
})
