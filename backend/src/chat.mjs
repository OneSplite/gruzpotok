import { fail, text, uuid, limit } from './security.mjs'

export function chat(app, pool) {
  app.get('/api/conversations', async req => {
    const result = await pool.query(`
      SELECT
        c.id,
        c.shipment_id AS "shipmentId",
        c.assignment_id AS "assignmentId",
        c.closed_at AS "closedAt",
        s.order_number::text AS "orderNumber",
        s.from_city AS "from",
        s.to_city AS "to",
        s.status,
        (
          SELECT max(m.created_at)
          FROM messages m
          WHERE m.conversation_id=c.id
        ) AS "lastMessageAt"
      FROM conversations c
      JOIN shipment_assignments a ON a.id=c.assignment_id
      JOIN shipments s ON s.id=c.shipment_id
      WHERE a.driver_id=$1 OR s.logistician_id=$1
      ORDER BY c.created_at DESC
      LIMIT 200
    `, [req.account.id])

    return { ok: true, conversations: result.rows }
  })

  app.get('/api/conversations/:id/messages', async req => {
    const id = uuid(req.params.id)

    const access = await pool.query(`
      SELECT c.id,c.closed_at
      FROM conversations c
      JOIN shipment_assignments a ON a.id=c.assignment_id
      JOIN shipments s ON s.id=c.shipment_id
      WHERE c.id=$1
        AND (a.driver_id=$2 OR s.logistician_id=$2)
    `, [id, req.account.id])

    if (!access.rowCount) {
      fail(404, 'CONVERSATION_NOT_FOUND')
    }

    const before = req.query?.before
      ? uuid(req.query.before)
      : null

    const result = await pool.query(`
      SELECT
        m.id,
        m.body,
        m.sender_id=$2 AS mine,
        m.created_at AS "createdAt",
        m.client_message_id AS "clientMessageId"
      FROM messages m
      WHERE m.conversation_id=$1
        AND (
          $3::uuid IS NULL OR
          (m.created_at,m.id) < (
             SELECT p.created_at,p.id
             FROM messages p
             WHERE p.id=$3 AND p.conversation_id=$1
          )
        )
      ORDER BY m.created_at DESC,m.id DESC
      LIMIT 101
    `, [id, req.account.id, before])

    return {
      ok: true,
      closed: Boolean(access.rows[0].closed_at),
      hasMore: result.rows.length > 100,
      messages: result.rows.slice(0,100).reverse()
    }
  })

  app.post('/api/conversations/:id/messages', async (req, reply) => {
    const id = uuid(req.params.id)

    const body = text(req.body?.body, 4000, true)

    const clientId = uuid(req.body?.clientMessageId)

    limit('chat:' + req.account.id, 60, 60000)

    const result = await pool.query(`
      SELECT gp_send_message($1,$2,$3,$4) AS id
    `, [id, req.account.id, body, clientId])

    reply.code(201)

    return {
      ok: true,
      id: result.rows[0].id
    }
  })

  app.get('/api/notifications', async req => {
    const result = await pool.query(`
      SELECT
        id,
        shipment_id AS "shipmentId",
        event_type AS type,
        title,
        body,
        created_at AS "createdAt",
        read_at AS "readAt"
      FROM notifications
      WHERE user_id=$1
      ORDER BY created_at DESC
      LIMIT 100
    `, [req.account.id])

    const unread = await pool.query(`
      SELECT count(*)::int AS total
      FROM notifications
      WHERE user_id=$1 AND read_at IS NULL
    `, [req.account.id])

    return {
      ok: true,
      notifications: result.rows,
      unread: unread.rows[0].total
    }
  })

  app.post('/api/notifications/:id/read', async req => {
    const id = uuid(req.params.id)

    const result = await pool.query(`
      UPDATE notifications
      SET read_at=coalesce(read_at,now())
      WHERE id=$1 AND user_id=$2
      RETURNING id
    `, [id, req.account.id])

    if (!result.rowCount) {
      fail(404, 'NOTIFICATION_NOT_FOUND')
    }

    return { ok: true }
  })
}
