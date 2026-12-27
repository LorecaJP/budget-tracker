// 新しい画面の動きで共通のもの：保存の順番待ち・入力欄を元に戻す・読み直すきっかけ・見ていた場所
import { tick } from 'svelte'

// 保存は1つずつ順番に行う（前の保存の途中に入れた分も捨てない）
export function queue() {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(f: () => Promise<T>): Promise<T> => { const r = last.then(f); last = r.catch(() => {}); return r }
}

// 入力欄の中身を、保存されている値に合わせる。空にした時・おかしな値・保存の失敗のあとは resync() で元に戻る（入力中の欄は触らない）
type Val = string | number | null | undefined
const fields = new Set<() => void>()
export function sync(el: HTMLInputElement | HTMLSelectElement, value: Val) {
  let v = value
  const put = () => { const s = v == null ? '' : String(v); if (el.value !== s) el.value = s }
  const again = () => { if (document.activeElement !== el) put() }
  put(); fields.add(again)
  return { update(n: Val) { if (n !== v) { v = n; put() } }, destroy() { fields.delete(again) } }
}
export async function resync() { await tick(); fields.forEach(f => f()) }

// 開いた時と、しばらく離れてからアプリに戻った時に読み直す
export function live(reload: () => unknown): () => void {
  let at = Date.now()
  reload()
  const back = () => { if (document.visibilityState === 'visible' && Date.now() - at > 60_000) { at = Date.now(); reload() } }
  document.addEventListener('visibilitychange', back)
  return () => document.removeEventListener('visibilitychange', back)
}

// 入力の途中で閉じても保存されるように、先に入力を終わらせる
export const commit = () => { const e = document.activeElement; if (e instanceof HTMLElement && e !== document.body) e.blur() }

// タブごとに見ていた月やページ（同じタブをもう一度押すと忘れる）
export const place: Record<string, string | undefined> = {}

// 下から出る画面を開いている間、後ろを動かさない。中身が短い時や、端まで動かした時に、iPhone では指の動きが後ろに伝わるため
export function holdBack(dlg: () => HTMLElement | null | undefined): () => void {
  let y = 0
  const start = (e: TouchEvent) => { y = e.touches[0].clientY }
  const move = (e: TouchEvent) => {
    const d = dlg()
    if (!d?.matches('[open]') || e.touches.length > 1) return
    const dy = e.touches[0].clientY - y, room = d.scrollHeight - d.clientHeight
    const inside = e.target !== d && d.contains(e.target as Node)
    if (!inside || room <= 1 || (dy > 0 && d.scrollTop <= 0) || (dy < 0 && d.scrollTop >= room - 1)) { if (e.cancelable) e.preventDefault() }
  }
  document.addEventListener('touchstart', start, { passive: true }); document.addEventListener('touchmove', move, { passive: false })
  return () => { document.removeEventListener('touchstart', start); document.removeEventListener('touchmove', move) }
}
