// 「手元のお金と支払い」で、何を数えるか（印）と、いつまでの支払いを見るか。この端末にだけ覚えておく
import { SvelteSet } from 'svelte/reactivity'
import { shiftKey } from './allocation'

const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const put = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* 保存できなくても動く */ } }
const list = (k: string): string[] => { try { const v = JSON.parse(get(k) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }

const sets = { off: new SvelteSet(list('yutori_cover_off')), on: new SvelteSet(list('yutori_cover_on')) }
const keep = (w: 'off' | 'on') => put(`yutori_cover_${w}`, JSON.stringify([...sets[w]]))
let until = $state(get('yutori_cover_until') ?? '')

export const coverPref = {
  off: sets.off, on: sets.on,
  // 決めていない時と、過ぎた月の時は、2つ先の月度まで
  untilFrom: (cur: string) => (/^\d{4}-\d\d$/.test(until) && until >= cur ? until : shiftKey(cur, 2)),
  setUntil(k: string) { until = k; put('yutori_cover_until', k) },
  flip(w: 'off' | 'on', id: string) { if (!sets[w].delete(id)) sets[w].add(id); keep(w) },
  setAll(ids: string[], count: boolean) { for (const i of ids) if (count) sets.off.delete(i); else sets.off.add(i); keep('off') },
}
