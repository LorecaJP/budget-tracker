import { describe, expect, it } from 'vitest'
import { csvRows, decodeCsv, parseCardCsv, sameRows } from './cardcsv'
import { parseRakuten } from './rakuten/parse'

const R = (m: number, rows: string[]) => '\uFEFF' + [`"利用日","利用店名・商品名","利用者","支払方法","利用金額","手数料/利息","支払総額","${m}月支払金額","当月請求額","${m % 12 + 1}月繰越残高","新規サイン"`, ...rows].join('\n')
const J = `"","","今回のお支払日","2026/01/13"\r\n"","","今回のお支払金額合計(￥)","13,277"\r\n"【ご利用明細】"\r\n"ご利用者","カテゴリ","ご利用日","ご利用先など","ご利用金額(￥)","支払区分","今回回数","訂正サイン","お支払い金額(￥)","国内／海外","摘要","備考"\r\n"****","≪国内≫"," 2025/09/13","テスト電器","90,000","１０","3","","10,000","国内","内手数料",""\r\n"****","≪国内≫"," 2025/11/14","テスト商店","3,000","Ｓ１","1","","3,277","国内","",""\r\n`
describe('カードのCSV', () => {
  it('楽天：高速代も読み、日付の無い行は飛ばす。請求月は見出しから', () => {
    const c = parseCardCsv(R(12, ['"2026/11/30","ローソン","家族","1回払い","350","0","350","350","350","0","*"', '"2026/10/19","ＥＴＣカード売上","ETC","1回払い","250","0","250","250","250","0","*"', '"","ﾃﾝﾘ","","","","","","","","",""', '"2026/11/02","テレビ","本人","分割10回払い","50000","0","50000","5000","5000","45000","*"']))!
    expect(c).toMatchObject({ card: 'rakuten', statement_month: '2026-12', total: 5600, stated: 5600 })
    expect(c.items.map(i => [i.person, i.category])).toEqual([['家族', '食・カフェ'], ['ETC', '交通'], ['本人', '分割・リボ']])
  })
  it('楽天：1月の請求は次の年', () => { expect(parseCardCsv(R(1, ['"2026/12/30","A","本人","1回払い","10","0","10","10","10","0","*"']))!.statement_month).toBe('2027-01') })
  it('楽天：「当月請求額」の列が無い古い形も読む。店名の前の印は除く', () => {
    const c = parseCardCsv('"利用日","利用店名・商品名","利用者","支払方法","利用金額","手数料/利息","支払総額","5月支払金額","6月繰越残高"\n"2026/04/04","マスター国内利用　MZZ ｺｽﾄｺ","本人","1回払い","900","0","900","900","0"\n"2026/04/05","年会費","本人","1回払い","550","0","0","0","0"\n"2026/04/06","A","本人","1回","30","0","30","",""')!
    expect(c).toMatchObject({ statement_month: '2026-05', total: 930, stated: null }); expect(c.items[0]).toMatchObject({ merchant: 'ｺｽﾄｺ', category: '買い物' })
  })
  it('入れ替え：同じ行だけを選び、もう1枚のカードの行は残す', () => {
    const r = (use_date: string, amount: number, merchant: string) => ({ use_date, amount, merchant })
    const old = [r('2026-10-01', 100, '楽天ＳＰ ローソン'), r('2026-10-01', 100, '楽天ＳＰ ローソン'), r('2026-10-02', 500, 'ｺｽﾄｺ')]
    expect(sameRows(old, [r('2026-10-01', 100, '楽天SP　ローソン')])).toEqual([old[0]]); expect(sameRows(old, [r('2026-10-02', 500, 'マスター国内利用　MZZ ｺｽﾄｺ')])).toEqual([old[2]])
  })
  it('JCB：分割は今回の分。合計が請求額と合う', () => {
    const c = parseCardCsv(J)!
    expect(c).toMatchObject({ card: 'jcb', statement_month: '2026-01', total: 13277, stated: 13277 })
    expect(c.items.map(i => [i.use_date, i.amount, i.category])).toEqual([['2025-09-13', 10000, '分割・リボ'], ['2025-11-14', 3277, 'その他']])
  })
  it('JCB：スキップ払いは今月に入れず、払う月ごとに手数料こみでまとめる', () => {
    const row = (d: string, t: number) => `"****","≪国内≫"," 2025/12/0${d}","店","500","Ｓ１","","支払方法変更","","国内","実質年率１８．０００％／支払２０２６年０５月\n支払総額${t}円",""\r\n`
    const c = parseCardCsv(J + row('1', 530) + row('2', 1060))!
    expect(c.total).toBe(13277); expect(c.later).toEqual([{ month: '2026-05', amount: 1590, count: 2 }])
  })
  it('JCB：支払いの額が空の買い物は、先に払った分として入れる。取り消しは入れない', () => {
    const row = (amount: string, sign: string) => `"****","≪国内≫"," 2025/12/01","店","${amount}","１回","","${sign}","","国内","","*"\r\n`
    const c = parseCardCsv(J + row('2,000', '') + row('-500', '取消'))!
    expect(c).toMatchObject({ total: 15277, prepaid: 2000, stated: 13277 }); expect(c.later).toBeUndefined()
  })
  it('Shift_JIS も読む。ほかのCSVは読まない', () => {
    expect(decodeCsv(new Uint8Array([0x83, 0x4a, 0x81, 0x5b, 0x83, 0x68]).buffer)).toBe('カード'); expect(parseCardCsv('a,b\n1,2')).toBeNull(); expect(csvRows('"a,""b",c')).toEqual([['a,"b', 'c']])
  })
  it('楽天のPDFでも、高速代（利用者がETC）を読み飛ばさない', () => {
    const p = parseRakuten(['2026/10/19 ＥＴＣカード売上 ETC 1回払い 250 0 250', '2026/11/30 ローソン 家族 1回払い 350 0 350'], '2026年12月ご請求金額')
    expect(p.total).toBe(600)
  })
})
