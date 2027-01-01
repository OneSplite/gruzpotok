import Fastify from 'fastify'
import pg from 'pg'

import { installSecurity } from './security.mjs'
import { accounts } from './accounts.mjs'
import { shipments } from './shipments.mjs'
import { chat } from './chat.mjs'

const { Pool } = pg

const app = Fastify({
  logger: {
    level: 'info',
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers.set-cookie'
    ]
  },
  disableRequestLogging: true,
  trustProxy: 1,
  bodyLimit: 65536,
  requestTimeout: 15000,
  connectionTimeout: 10000
})

const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 4000,
  statement_timeout: 8000
})

pool.on('error', error => {
  app.log.error({
    code: error.code || 'DB_CONNECTION_ERROR'
  }, 'Database pool failure')
})

installSecurity(app, pool)

app.get('/api/health', async (_request, reply) => {
  try {
    const result = await pool.query(`
      SELECT 1 AS connected,now() AS database_time
    `)

    return {
      ok: true,
      service: 'gruzpotok-api',
      version: '2.1.0-mega13a',
      database: 'connected',
      databaseTime: result.rows[0].database_time
    }
  } catch {
    return reply.code(503).send({
      ok: false,
      database: 'unavailable'
    })
  }
})

accounts(app, pool)
shipments(app, pool)
chat(app, pool)

app.setNotFoundHandler((_request, reply) => {
  return reply.code(404).send({
    ok: false,
    error: 'NOT_FOUND'
  })
})

app.setErrorHandler((error, _request, reply) => {
  const status = error.httpStatus

  if (Number.isInteger(status) &&
      status >= 400 && status < 500) {
    return reply.code(status).send({
      ok: false,
      error: error.message
    })
  }

  if (error.code === '23505') {
    return reply.code(409).send({
      ok: false,
      error: 'ALREADY_EXISTS'
    })
  }

  if (['23514','23502','22001','22003','22007','22008','22P02']
      .includes(error.code)) {
    return reply.code(400).send({
      ok: false,
      error: 'INVALID_DATA'
    })
  }

  if (error.code === 'P0001') {
    const known = [
      'INVALID_ARGUMENTS',
      'SHIPMENT_NOT_FOUND',
      'SHIPMENT_NOT_AVAILABLE',
      'OWN_SHIPMENT_FORBIDDEN',
      'DRIVER_NOT_ACTIVE',
      'LOGISTICIAN_NOT_ACTIVE',
      'VEHICLE_NOT_AVAILABLE',
      'SHIPMENT_ARCHIVED',
      'USER_NOT_ACTIVE',
      'CANCEL_FORBIDDEN',
      'START_FORBIDDEN',
      'FINISH_FORBIDDEN',
      'RELEASE_FORBIDDEN',
      'REASON_REQUIRED',
      'DISPUTE_FORBIDDEN',
      'UNKNOWN_ACTION',
      'INVALID_MESSAGE',
      'CHAT_FORBIDDEN'
    ]

    const reason = known.includes(error.message)
      ? error.message
      : 'OPERATION_REJECTED'

    const code = reason === 'SHIPMENT_NOT_FOUND'
      ? 404
      : reason.endsWith('_FORBIDDEN') ? 403 : 409

    return reply.code(code).send({
      ok: false,
      error: reason
    })
  }

  if (error.statusCode >= 400 && error.statusCode < 500) {
    return reply.code(error.statusCode).send({
      ok: false,
      error: 'BAD_REQUEST'
    })
  }

  app.log.error({
    code: error.code || 'INTERNAL_ERROR',
    name: error.name
  }, 'API request failed')

  return reply.code(500).send({
    ok: false,
    error: 'INTERNAL_SERVER_ERROR'
  })
})

const shutdown = async () => {
  await app.close()
  await pool.end()
}

process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)

try {
  await pool.query('SELECT 1')

  await app.listen({
    host: '0.0.0.0',
    port: 3000
  })
} catch (error) {
  app.log.error({
    code: error.code || 'STARTUP_ERROR'
  }, 'API startup failed')

  await pool.end()
  process.exit(1)
}
