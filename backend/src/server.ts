import Fastify from 'fastify'
import pg from 'pg'

const { Pool } = pg

const app = Fastify({
  logger: {
    level: 'info',
    redact: [
      'req.headers.authorization',
      'req.headers.cookie'
    ]
  },
  bodyLimit: 1024 * 1024
})

const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 3000,
  statement_timeout: 5000
})

pool.on('error', (error: Error) => {
  app.log.error({ message: error.message }, 'Database pool error')
})

app.get('/api/health', async (_request, reply) => {
  reply.header('Cache-Control', 'no-store')

  try {
    const result = await pool.query(
      'SELECT 1 AS connected, NOW() AS database_time'
    )

    if (result.rows[0]?.connected !== 1) {
      throw new Error('Unexpected database response')
    }

    return {
      ok: true,
      service: 'gruzpotok-api',
      version: '2.0.0',
      database: 'connected',
      databaseTime: result.rows[0].database_time
    }
  } catch (error) {
    app.log.error({ err: error }, 'Database health check failed')

    return reply.code(503).send({
      ok: false,
      service: 'gruzpotok-api',
      database: 'unavailable'
    })
  }
})

app.setNotFoundHandler((_request, reply) => {
  return reply.code(404).send({
    ok: false,
    error: 'NOT_FOUND'
  })
})

app.setErrorHandler((error, _request, reply) => {
  app.log.error({ err: error }, 'API error')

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
  app.log.error({ err: error }, 'Startup failed')
  await pool.end()
  process.exit(1)
}
