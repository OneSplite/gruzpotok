export type AuthUser = {
  role: 'driver' | 'logistician'
  phone: string
  name?: string
}

const KEY = 'gruzpotok.auth.v1'

export function readAuth(): AuthUser | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) as AuthUser : null
  } catch { return null }
}

export function writeAuth(user: AuthUser | null) {
  try {
    if (user) localStorage.setItem(KEY, JSON.stringify(user))
    else localStorage.removeItem(KEY)
  } catch {}
}
