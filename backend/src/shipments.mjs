import { fail, text, uuid, phone } from './security.mjs'
import { transaction } from './accounts.mjs'

import {
  validRoute,
  validPickup,
  paymentMethods,
  charterOptions,
  requestedVehicleTypes
} from './freight.mjs'

function positive(value, max, optional = false, digits = 2) {
  if (value == null && optional) return null

  if (typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value <= 0 ||
      value > max ||
      Math.abs(value - Number(value.toFixed(digits))) > 1e-8) {
    fail(400, 'INVALID_NUMBER')
  }

  return value
}

function normalize(b) {
  const from = text(b.from, 150, true)
  const to = text(b.to, 150, true)

  const fromArea = text(b.fromArea, 300)
  const toArea = text(b.toArea, 300)

  if (!Array.isArray(b.stops) || b.stops.length > 5) {
    fail(400, 'INVALID_STOPS')
  }

  const stops = b.stops.map(s => text(s, 150, true))

  if (!validRoute(from, to, stops, { fromArea, toArea })) {
    fail(400, 'INVALID_ROUTE')
  }

  if (!validPickup(text(b.date, 10, true))) {
    fail(400, 'INVALID_DATE')
  }

  if (!charterOptions.includes(b.documents)) {
    fail(400, 'INVALID_DOCUMENTS')
  }

  if (!paymentMethods.includes(b.paymentMethod)) {
    fail(400, 'INVALID_PAYMENT')
  }

  if (b.phoneConsent !== true) {
    fail(400, 'PHONE_CONSENT_REQUIRED')
  }

  const types = Array.isArray(b.requiredVehicle)
    ? b.requiredVehicle
    : [b.requiredVehicle]

  if (!types.length || types.length > 20) {
    fail(400, 'INVALID_VEHICLES')
  }

  const vehicles = [
    ...new Set(types.map(item => text(item, 160, true)))
  ]

  return {
    stops,
    vehicles,
    values: [
      from,
      fromArea,
      text(b.loadingAddress, 500),
      to,
      toArea,
      text(b.unloadingAddress, 500),
      positive(b.distanceKm, 100000, true, 3),
      text(b.cargo, 300, true),
      positive(b.weight, 1000),
      text(String(b.volume ?? ''), 120, true),
      text(b.loadingMethod, 300, true),
      positive(b.scaleLength, 999999999, true),
      positive(b.scaleCapacity, 999999999, true),
      positive(b.heightLimit, 999999999, true),
      positive(b.weightLimit, 999999999, true),
      b.documents,
      b.date,
      positive(b.price, 100000000),
      b.paymentMethod,
      phone(b.phone),
      text(b.notes, 3000) || ''
    ]
  }
}

const selection = `
  SELECT
    s.id,
    s.order_number::text AS "orderNumber",
    s.status,
    s.from_city AS "from",
    s.to_city AS "to",
    s.from_area AS "fromArea",
    s.to_area AS "toArea",

    CASE WHEN s.logistician_id=$1 OR a.driver_id=$1
      THEN s.loading_address END AS "loadingAddress",

    CASE WHEN s.logistician_id=$1 OR a.driver_id=$1
      THEN s.unloading_address END AS "unloadingAddress",

    s.distance_km::float8 AS "distanceKm",
    s.cargo,
    s.weight_tons::float8 AS weight,
    coalesce(s.volume_text,s.volume_m3::text) AS volume,
    s.loading_method AS "loadingMethod",

    s.scale_length_m::float8 AS "scaleLength",
    s.scale_capacity_tons::float8 AS "scaleCapacity",
    s.height_limit_m::float8 AS "heightLimit",
    s.weight_limit_tons::float8 AS "weightLimit",

    s.documents,
    to_char(s.pickup_date,'YYYY-MM-DD') AS date,
    s.price_rub::float8 AS price,
    s.payment_method AS "paymentMethod",

    CASE WHEN s.logistician_id=$1 OR a.driver_id=$1
      THEN s.contact_phone END AS phone,

    CASE WHEN s.logistician_id=$1 OR a.driver_id=$1
      THEN s.notes ELSE '' END AS notes,

    floor(extract(epoch FROM s.created_at)*1000)::float8
      AS "createdAt",

    floor(extract(epoch FROM s.updated_at)*1000)::float8
      AS "updatedAt",

    ARRAY(
      SELECT p.city FROM shipment_points p
      WHERE p.shipment_id=s.id
      ORDER BY p.position
    ) AS stops,

    ARRAY(
      SELECT t.vehicle_type
      FROM shipment_vehicle_types t
      WHERE t.shipment_id=s.id
      ORDER BY t.position
    ) AS "requiredVehicle",

    CASE WHEN s.logistician_id=$1 OR a.driver_id=$1
      THEN a.id END AS "assignmentId",

    CASE WHEN s.logistician_id=$1 OR a.driver_id=$1
      THEN c.id END AS "conversationId",

    CASE WHEN a.id IS NOT NULL AND
      (s.logistician_id=$1 OR a.driver_id=$1)
      THEN json_build_object(
        'fullName',d.full_name,
        'phone',du.phone,
        'truckNumber',v.truck_number,
        'trailerNumber',v.trailer_number,
        'vehicleType',v.vehicle_type
      )
    END AS driver,

    CASE WHEN a.driver_id=$1 OR s.logistician_id=$1
      THEN json_build_object(
        'fullName',lp.full_name,
        'company',lp.company_name,
        'phone',s.contact_phone
      )
    END AS logistician

  FROM shipments s

  JOIN logistician_profiles lp
    ON lp.user_id=s.logistician_id

  LEFT JOIN shipment_assignments a
    ON a.shipment_id=s.id AND a.released_at IS NULL

  LEFT JOIN driver_profiles d ON d.user_id=a.driver_id
  LEFT JOIN users du ON du.id=a.driver_id
  LEFT JOIN vehicles v ON v.id=a.vehicle_id
  LEFT JOIN conversations c ON c.assignment_id=a.id
`

const available = `
  s.status='new'
  AND s.archived_at IS NULL
  AND s.logistician_id<>$1
  AND s.pickup_date>=CURRENT_DATE
  AND EXISTS (
    SELECT 1 FROM users owner
    WHERE owner.id=s.logistician_id
      AND owner.status='active'
  )
`

export function shipments(app, pool) {
  app.post('/api/shipments', async (req, reply) => {
    if (req.account.role !== 'logistician') {
      fail(403, 'LOGISTICIAN_ONLY')
    }

    const data = normalize(req.body || {})

    const result = await transaction(pool, async db => {
      const inserted = await db.query(`
        INSERT INTO shipments(
          logistician_id,
          from_city,from_area,loading_address,
          to_city,to_area,unloading_address,
          distance_km,cargo,weight_tons,
          volume_text,loading_method,
          scale_length_m,scale_capacity_tons,
          height_limit_m,weight_limit_tons,
          documents,pickup_date,price_rub,
          payment_method,contact_phone,notes,
          phone_consent_at
        )
        VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
          $12,$13,$14,$15,$16,$17,$18,$19,$20,
          $21,$22,now()
        )
        RETURNING id,order_number::text AS "orderNumber"
      `, [req.account.id, ...data.values])

      const order = inserted.rows[0]

      for (const [index, city] of data.stops.entries()) {
        await db.query(`
          INSERT INTO shipment_points(shipment_id,position,city)
          VALUES ($1,$2,$3)
        `, [order.id, index + 1, city])
      }

      for (const [index, vehicle] of data.vehicles.entries()) {
        await db.query(`
          INSERT INTO shipment_vehicle_types(
            shipment_id,vehicle_type,is_custom,position
          )
          VALUES ($1,$2,$3,$4)
        `, [
          order.id,
          vehicle,
          !requestedVehicleTypes.includes(vehicle),
          index + 1
        ])
      }

      return order
    })

    reply.code(201)

    return { ok: true, ...result }
  })

  app.get('/api/shipments', async req => {
    if (req.account.role !== 'driver') {
      fail(403, 'DRIVER_ONLY')
    }

    const result = await pool.query(`
      ${selection}
      WHERE ${available}
      ORDER BY s.created_at DESC
      LIMIT 300
    `, [req.account.id])

    return { ok: true, shipments: result.rows }
  })

  app.get('/api/shipments/mine', async req => {
    if (req.account.role !== 'logistician') {
      fail(403, 'LOGISTICIAN_ONLY')
    }

    const result = await pool.query(`
      ${selection}
      WHERE s.logistician_id=$1
      ORDER BY s.updated_at DESC
      LIMIT 300
    `, [req.account.id])

    return { ok: true, shipments: result.rows }
  })

  app.get('/api/trips', async req => {
    if (req.account.role !== 'driver') {
      fail(403, 'DRIVER_ONLY')
    }

    const result = await pool.query(`
      ${selection}
      WHERE a.driver_id=$1
      ORDER BY s.updated_at DESC
      LIMIT 300
    `, [req.account.id])

    return { ok: true, trips: result.rows }
  })

  async function detail(req, tripOnly) {
    const id = uuid(req.params.id)

    const permission = tripOnly
      ? 'a.driver_id=$1'
      : req.account.role === 'driver'
        ? `(a.driver_id=$1 OR (${available}))`
        : 's.logistician_id=$1'

    const result = await pool.query(`
      ${selection}
      WHERE s.id=$2 AND (${permission})
    `, [req.account.id, id])

    if (!result.rowCount) {
      fail(404, 'SHIPMENT_NOT_FOUND')
    }

    return { ok: true, shipment: result.rows[0] }
  }

  app.get('/api/shipments/:id', req => detail(req, false))

  app.get('/api/trips/:id', async req => {
    if (req.account.role !== 'driver') {
      fail(403, 'DRIVER_ONLY')
    }

    return detail(req, true)
  })

  app.post('/api/shipments/:id/accept', async req => {
    if (req.account.role !== 'driver') {
      fail(403, 'DRIVER_ONLY')
    }

    const id = uuid(req.params.id)
    const vehicleId = uuid(req.body?.vehicleId)

    const result = await pool.query(`
      SELECT gp_accept_shipment($1,$2,$3) AS id
      WHERE EXISTS(
        SELECT 1 FROM shipments
        WHERE id=$1 AND pickup_date>=CURRENT_DATE
      )
    `, [id, req.account.id, vehicleId])

    if (!result.rowCount) {
      fail(409, 'SHIPMENT_NOT_AVAILABLE')
    }

    return {
      ok: true,
      assignmentId: result.rows[0].id
    }
  })

  app.post('/api/shipments/:id/action', async req => {
    const id = uuid(req.params.id)
    const action = req.body?.action

    const allowed = req.account.role === 'driver'
      ? ['start','finish','release','dispute']
      : ['cancel','dispute']

    if (!allowed.includes(action)) {
      fail(403, 'ACTION_FORBIDDEN')
    }

    const reason = text(
      req.body?.reason,
      action === 'dispute' ? 3000 : 1000,
      ['release','dispute'].includes(action)
    )

    const result = await pool.query(`
      SELECT gp_trip_action($1,$2,$3,$4) AS status
    `, [id, req.account.id, action, reason])

    return {
      ok: true,
      status: result.rows[0].status
    }
  })
}
