import {
  argon2,
  randomBytes,
  timingSafeEqual,
  createHash
} from 'node:crypto'

import { promisify } from 'node:util'

const derive = promisify(argon2)

export const sessionName = 'gp13_session'

const origin = process.env.GP_PUBLIC_ORIGIN

if (!origin) throw new Error('GP_PUBLIC_ORIGIN_REQUIRED')

const parsed = new URL(origin)

if (parsed.origin !== origin) {
  throw new Error('INVALID_PUBLIC_ORIGIN')
}

const loopback = [
  'localhost',
  '127.0.0.1',
  '[::1]'
].includes(parsed.hostname)

if (parsed.protocol !== 'https:' &&
    !(loopback && parsed.protocol === 'http:')) {
  throw new Error('HTTPS_REQUIRED')
}

const secure = parsed.protocol === 'https:'

export function fail(status, message) {
  const error = new Error(message)
  error.httpStatus = status
  throw error
}

export function text(value, max = 250, required = false) {
  if (value == null && !required) return null

  if (typeof value !== 'string') {
    fail(400, 'INVALID_TEXT')
  }

  const result = value.trim()

  if (result.length > max || result.includes('\0')) {
    fail(400, 'INVALID_TEXT')
  }

  if (!result && required) {
    fail(400, 'REQUIRED_FIELD')
  }

  return result || null
}

export function uuid(value) {
  if (typeof value !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    fail(400, 'INVALID_ID')
  }

  return value
}

export function phone(value) {
  const raw = text(value, 32, true)

  if (!/^\+?[\d\s().-]+$/.test(raw)) {
    fail(400, 'INVALID_PHONE')
  }

  let digits = raw.replace(/\D/g, '')

  if (digits.length === 10) {
    digits = '7' + digits
  }

  if (digits.length === 11 && digits.startsWith('8')) {
    digits = '7' + digits.slice(1)
  }

  if (!/^[1-9]\d{9,14}$/.test(digits)) {
    fail(400, 'INVALID_PHONE')
  }

  return '+' + digits
}

export function checkPassword(value) {
  if (typeof value !== 'string' ||
      value.length < 10 ||
      value.length > 128 ||
      value.trim().length === 0 ||
      value.includes('\0')) {
    fail(400, 'PASSWORD_LENGTH')
  }

  return value
}

let hashing = 0

async function derivePassword(password, salt) {
  if (hashing >= 2) {
    fail(429, 'AUTH_BUSY')
  }

  hashing++

  try {
    return await derive('argon2id', {
      message: password,
      nonce: salt,
      memory: 32768,
      passes: 3,
      parallelism: 1,
      tagLength: 32
    })
  } finally {
    hashing--
  }
}

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = await derivePassword(password, salt)

  return [
    'argon2id',
    'v1',
    salt.toString('base64url'),
    hash.toString('base64url')
  ].join('$')
}

export async function verifyPassword(password, encoded) {
  const parts = String(encoded || '').split('$')

  const valid = parts.length === 4 &&
                parts[0] === 'argon2id' &&
                parts[1] === 'v1'

  const salt = valid
    ? Buffer.from(parts[2], 'base64url')
    : randomBytes(16)

  const expected = valid
    ? Buffer.from(parts[3], 'base64url')
    : Buffer.alloc(32)

  const actual = await derivePassword(
    password,
    salt.length === 16 ? salt : randomBytes(16)
  )

  return valid &&
         salt.length === 16 &&
         expected.length === actual.length &&
         timingSafeEqual(expected, actual)
}

export function digest(token) {
  return createHash('sha256')
    .update(token)
    .digest('hex')
}

export function tokenFromRequest(request) {
  const cookie = request.headers.cookie || ''

  const matches = cookie.split(';')
    .map(value => value.trim())
    .filter(value => value.startsWith(sessionName + '='))

  if (matches.length !== 1) return null

  const token = matches[0].slice(sessionName.length + 1)

  return /^[a-f0-9]{64}$/.test(token) ? token : null
}

export function setCookie(reply, token, lifetime = 604800) {
  const value = [
    `${sessionName}=${token}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${lifetime}`,
    ...(secure ? ['Secure'] : [])
  ].join('; ')

  reply.header('Set-Cookie', value)
}

export async function createSession(db, userId) {
  const token = randomBytes(32).toString('hex')

  await db.query(`
    INSERT INTO sessions(user_id,token_hash,expires_at)
    VALUES ($1,$2,now() + interval '7 days')
  `, [userId, digest(token)])

  await db.query(`
    UPDATE users SET last_login_at=now()
    WHERE id=$1
  `, [userId])

  return token
}

const attempts = new Map()

export function limit(key, maximum, duration) {
  const now = Date.now()

  let item = attempts.get(key)

  if (!item || item.until <= now) {
    if (attempts.size > 10000 && !item) {
      fail(429, 'TOO_MANY_REQUESTS')
    }

    item = {
      count: 0,
      until: now + duration
    }

    attempts.set(key, item)
  }

  item.count++

  if (item.count > maximum) {
    fail(429, 'TOO_MANY_REQUESTS')
  }
}

setInterval(() => {
  const now = Date.now()

  for (const [key, item] of attempts) {
    if (item.until <= now) attempts.delete(key)
  }
}, 60000).unref()

export function installSecurity(app, pool) {
  app.decorateRequest('account', null)

  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    reply.header('X-Content-Type-Options', 'nosniff')

    const path = req.url.split('?')[0]

    if (path === '/api/health' && req.method === 'GET') {
      return
    }

    if (!['GET', 'HEAD'].includes(req.method)) {
      if (req.headers.origin !== origin ||
          req.headers['x-gp-request'] !== '1') {
        fail(403, 'CSRF_REJECTED')
      }

      if (!/^application\/json(?:\s*;|$)/i.test(
          req.headers['content-type'] || ''
      )) {
        fail(415, 'JSON_REQUIRED')
      }
    }

    if (req.method === 'POST' &&
        ['/api/auth/register','/api/auth/login'].includes(path)) {
      limit('auth-ip:' + req.ip, 30, 600000)
      return
    }

    const token = tokenFromRequest(req)

    if (!token) fail(401, 'AUTH_REQUIRED')

    const result = await pool.query(`
      SELECT u.id,u.phone,u.phone_verified_at,
             r.role,s.id AS session_id,
             coalesce(d.full_name,l.full_name) AS full_name
      FROM sessions s
      JOIN users u ON u.id=s.user_id
      JOIN user_roles r ON r.user_id=u.id
      LEFT JOIN driver_profiles d ON d.user_id=u.id
      LEFT JOIN logistician_profiles l ON l.user_id=u.id
      WHERE s.token_hash=$1
        AND s.revoked_at IS NULL
        AND s.expires_at>now()
        AND u.status='active'
      ORDER BY r.role
      LIMIT 1
    `, [digest(token)])

    if (!result.rowCount) {
      fail(401, 'SESSION_EXPIRED')
    }

    req.account = result.rows[0]

    if (!['GET', 'HEAD'].includes(req.method)) {
      limit('write:' + req.account.id, 90, 60000)
    }
  })
}
