import {
  fail, text, phone, checkPassword,
  hashPassword, verifyPassword,
  createSession, setCookie, limit, digest
} from './security.mjs'

export async function transaction(pool, operation) {
  const db = await pool.connect()

  try {
    await db.query('BEGIN')
    const result = await operation(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    try {
      await db.query('ROLLBACK')
    } catch {}

    throw error
  } finally {
    db.release()
  }
}

function publicAccount(account) {
  return {
    id: account.id,
    role: account.role,
    phone: account.phone,
    fullName: account.full_name,
    phoneVerified: Boolean(account.phone_verified_at)
  }
}

export function accounts(app, pool) {
  app.post('/api/auth/register', async (req, reply) => {
    const b = req.body || {}

    const role = b.role

    if (!['driver', 'logistician'].includes(role)) {
      fail(400, 'INVALID_ROLE')
    }

    if (b.consent !== true) {
      fail(400, 'CONSENT_REQUIRED')
    }

    const number = phone(b.phone)
    const password = checkPassword(b.password)
    const fullName = text(b.fullName, 160, true)

    if (!/\p{L}/u.test(fullName)) {
      fail(400, 'INVALID_NAME')
    }

    const inn = text(b.inn, 12, role === 'driver')

    if (inn && !/^(?:\d{10}|\d{12})$/.test(inn)) {
      fail(400, 'INVALID_INN')
    }

    const company = text(b.company, 255)

    const truck = role === 'driver'
      ? text(b.truckNumber, 24, true) : null

    const trailer = role === 'driver'
      ? text(b.trailerNumber, 24, true) : null

    const vehicle = role === 'driver'
      ? text(b.vehicleType, 160, true) : null

    limit('register:' + req.ip, 10, 600000)

    const encoded = await hashPassword(password)

    const result = await transaction(pool, async db => {
      const created = await db.query(`
        INSERT INTO users(phone,password_hash,status)
        VALUES ($1,$2,'active')
        RETURNING id
      `, [number, encoded])

      const userId = created.rows[0].id

      await db.query(`
        INSERT INTO user_roles(user_id,role)
        VALUES ($1,$2)
      `, [userId, role])

      if (role === 'driver') {
        await db.query(`
          INSERT INTO driver_profiles(
            user_id,full_name,inn,consent_at,consent_version
          )
          VALUES ($1,$2,$3,now(),'test-v1')
        `, [userId, fullName, inn])

        await db.query(`
          INSERT INTO vehicles(
            driver_id,truck_number,trailer_number,
            vehicle_type,is_primary
          )
          VALUES ($1,$2,$3,$4,true)
        `, [userId, truck, trailer, vehicle])
      } else {
        await db.query(`
          INSERT INTO logistician_profiles(
            user_id,full_name,company_name,inn,
            consent_at,consent_version
          )
          VALUES ($1,$2,$3,$4,now(),'test-v1')
        `, [userId, fullName, company, inn])
      }

      const token = await createSession(db, userId)

      return { token, userId }
    })

    setCookie(reply, result.token)

    reply.code(201)

    return {
      ok: true,
      user: {
        id: result.userId,
        phone: number,
        phoneVerified: false,
        fullName,
        role
      }
    }
  })

  app.post('/api/auth/login', async (req, reply) => {
    const b = req.body || {}

    const number = phone(b.phone)
    const password = checkPassword(b.password)

    limit('login:' + digest(number), 10, 600000)

    const result = await pool.query(`
      SELECT u.id,u.status,u.password_hash
      FROM users u
      WHERE u.phone=$1
    `, [number])

    const account = result.rows[0]

    const verified = await verifyPassword(
      password,
      account?.password_hash
    )

    if (!verified || account?.status !== 'active') {
      fail(401, 'INVALID_CREDENTIALS')
    }

    const token = await transaction(
      pool,
      db => createSession(db, account.id)
    )

    setCookie(reply, token)

    return { ok: true }
  })

  app.get('/api/auth/me', async req => {
    return {
      ok: true,
      user: publicAccount(req.account)
    }
  })

  app.post('/api/auth/logout', async (req, reply) => {
    await pool.query(`
      UPDATE sessions SET revoked_at=now()
      WHERE id=$1 AND user_id=$2
    `, [req.account.session_id, req.account.id])

    setCookie(reply, '', 0)

    return { ok: true }
  })

  app.get('/api/vehicles', async req => {
    if (req.account.role !== 'driver') {
      fail(403, 'DRIVER_ONLY')
    }

    const result = await pool.query(`
      SELECT id,
             truck_number AS "truckNumber",
             trailer_number AS "trailerNumber",
             vehicle_type AS "vehicleType",
             is_primary AS "primary"
      FROM vehicles
      WHERE driver_id=$1 AND is_active
      ORDER BY is_primary DESC,created_at
    `, [req.account.id])

    return {
      ok: true,
      vehicles: result.rows
    }
  })
}
