export const CLODEX_DATA_URL = (import.meta.env.VITE_CLODEX_DATA_URL || '').trim().replace(/\/+$/, '')
export const CLODEX_ANON_KEY = import.meta.env.VITE_CLODEX_ANON_KEY || ''

export async function submitClodexForm(formName: string, fields: Record<string, unknown>): Promise<{ ok: boolean; submissionId?: string }> {
  if (!CLODEX_DATA_URL) {
    return { ok: true, submissionId: 'local-' + Date.now() }
  }
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch(`${CLODEX_DATA_URL}/forms/v1/${encodeURIComponent(formName)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ _gotcha: '', ...fields }),
      signal: controller.signal,
    })
    if (!res.ok) throw new Error('Не удалось отправить заявку')
    const data = await res.json().catch(() => null)
    return { ok: true, submissionId: data?.submission_id }
  } finally {
    clearTimeout(deadline)
  }
}

export async function queryClodexTable<T = Record<string, unknown>>(table: string, query = 'select=*&limit=100'): Promise<T[]> {
  if (!CLODEX_DATA_URL || !CLODEX_ANON_KEY) {
    return []
  }
  const res = await fetch(`${CLODEX_DATA_URL}/rest/v1/${encodeURIComponent(table)}?${query}`, {
    headers: {
      apikey: CLODEX_ANON_KEY,
      Authorization: `Bearer ${CLODEX_ANON_KEY}`,
    },
  })
  if (!res.ok) {
    throw new Error('Ошибка загрузки данных из базы')
  }
  return res.json()
}
