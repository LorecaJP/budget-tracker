// 一度読んだ内容を覚えておき、タブを開き直した時にすぐ出す（最新は裏で読み直して入れ替える）。
// 端末には保存しない（アプリを閉じると消える）。サインアウトした時は clearCache で消す。
const store = new Map<string, unknown>()
const latest = new Map<string, number>()
let n = 0

export const cached = <T>(key: string) => store.get(key) as T | undefined
// 読み直す。後から始めた読み込みの方が新しいので、遅れて届いた古い結果では上書きしない
export async function load<T>(key: string, f: () => Promise<T>): Promise<T> {
  const id = ++n
  latest.set(key, id)
  const v = await f()
  if (latest.get(key) !== id) return (store.get(key) as T | undefined) ?? v
  store.set(key, v)
  return v
}
export function clearCache() { store.clear(); latest.clear() }
