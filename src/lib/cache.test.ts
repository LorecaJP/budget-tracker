import { expect, it } from 'vitest'
import { cached, clearCache, load } from './cache'

it('覚えておき、遅れて届いた古い結果では上書きしない', async () => {
  let done = (_: string) => {}
  const old = load('a', () => new Promise<string>(r => { done = r }))
  expect(await load('a', async () => '新しい')).toBe('新しい')
  done('古い')
  expect(await old).toBe('新しい'); expect(cached('a')).toBe('新しい')
})
it('失敗した時は前の内容を残す。消した後に届いたものは覚えない', async () => {
  await expect(load('a', async () => { throw new Error('x') })).rejects.toThrow()
  expect(cached('a')).toBe('新しい')
  let done = (_: string) => {}
  const p = load('a', () => new Promise<string>(r => { done = r }))
  clearCache(); done('前の人'); await p
  expect(cached('a')).toBeUndefined()
})
