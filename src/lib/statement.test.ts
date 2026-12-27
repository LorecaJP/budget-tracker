import { describe, expect, it } from 'vitest'
import { kindOf, payday } from './statement'

describe('明細を見分ける', () => {
  it('カードの名前と給与の言葉で見分ける', () => {
    expect(kindOf('楽天カード ご利用代金請求明細書 2026年 12月 ご請求金額')).toBe('rakuten')
    expect(kindOf('ＪＣＢカード ご利用代金明細書 楽天市場 3,000')).toBe('jcb')
    expect(kindOf('給 与 明 細 書 総支給額')).toBe('pay')
    expect(kindOf('お知らせ')).toBeNull()
  })
  it('前倒しの給料と賞与は25日に', () => {
    expect(payday('2026-10-23', 'salary')).toBe('2026-10-25'); expect(payday('2026-10-31', 'salary')).toBe('2026-10-31'); expect(payday('2026-09-18', 'bonus')).toBe('2026-09-25')
  })
})
