import { expect, it } from 'vitest'
import { queue } from './live'

it('保存は順番に。途中で失敗しても次は動く', async () => {
  const q = queue(), log: string[] = []
  const a = q(async () => { await new Promise(r => setTimeout(r, 5)); log.push('a') })
  const b = q(async () => { throw new Error('x') })
  const c = q(async () => { log.push('c'); return 3 })
  await a; await expect(b).rejects.toThrow(); expect(await c).toBe(3); expect(log).toEqual(['a', 'c'])
})
