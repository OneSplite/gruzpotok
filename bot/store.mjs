import { DatabaseSync } from 'node:sqlite'
import { matchesRoute, normalizeCity } from '../shared/freight.mjs'

export function openStore(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS chats (
      chat_id INTEGER PRIMARY KEY,
      consent_at INTEGER NOT NULL,
      draft TEXT
    );
    CREATE TABLE IF NOT EXISTS routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER NOT NULL REFERENCES chats(chat_id) ON DELETE CASCADE,
      origin TEXT NOT NULL,
      destination TEXT NOT NULL,
      origin_key TEXT NOT NULL,
      destination_key TEXT NOT NULL,
      UNIQUE(chat_id, origin_key, destination_key)
    );
    CREATE TABLE IF NOT EXISTS driver_vehicles (
      chat_id INTEGER PRIMARY KEY REFERENCES chats(chat_id) ON DELETE CASCADE,
      vehicle_type TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner INTEGER NOT NULL REFERENCES chats(chat_id) ON DELETE CASCADE,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deliveries (
      shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
      chat_id INTEGER NOT NULL REFERENCES chats(chat_id) ON DELETE CASCADE,
      available_at INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(shipment_id, chat_id)
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value INTEGER NOT NULL
    );
  `)

  return {
    hasConsent: chat => Boolean(db.prepare('SELECT 1 FROM chats WHERE chat_id = ?').get(chat)),
    accept: chat => db.prepare('INSERT OR IGNORE INTO chats (chat_id, consent_at) VALUES (?, ?)').run(chat, Date.now()),
    erase: chat => db.prepare('DELETE FROM chats WHERE chat_id = ?').run(chat),
    draft: chat => JSON.parse(db.prepare('SELECT draft FROM chats WHERE chat_id = ?').get(chat)?.draft ?? 'null'),
    setDraft: (chat, draft) => db.prepare('UPDATE chats SET draft = ? WHERE chat_id = ?')
      .run(draft ? JSON.stringify(draft) : null, chat),
    vehicleType: chat => db.prepare('SELECT vehicle_type FROM driver_vehicles WHERE chat_id = ?').get(chat)?.vehicle_type,
    setVehicleType: (chat, vehicle) => db.prepare(`
      INSERT INTO driver_vehicles (chat_id, vehicle_type) VALUES (?, ?)
      ON CONFLICT (chat_id) DO UPDATE SET vehicle_type = excluded.vehicle_type
    `).run(chat, vehicle),
    clearVehicleType: chat => db.prepare('DELETE FROM driver_vehicles WHERE chat_id = ?').run(chat),
    listRoutes: chat => db.prepare('SELECT id, origin AS "from", destination AS "to" FROM routes WHERE chat_id = ? ORDER BY id DESC').all(chat),
    addRoute(chat, { from, to }) {
      return db.prepare(`
        INSERT OR IGNORE INTO routes (chat_id, origin, destination, origin_key, destination_key)
        VALUES (?, ?, ?, ?, ?)
      `).run(chat, from, to, normalizeCity(from), normalizeCity(to)).changes > 0
    },
    removeRoute: (chat, id) => db.prepare('DELETE FROM routes WHERE chat_id = ? AND id = ?').run(chat, id),
    listShipments: (chat, limit = 5, offset = 0) => db.prepare('SELECT id, payload FROM shipments WHERE owner = ? ORDER BY id DESC LIMIT ? OFFSET ?')
      .all(chat, limit, offset).map(row => ({ ...JSON.parse(row.payload), id: row.id })),
    getShipment(chat, id) {
      const row = db.prepare('SELECT payload FROM shipments WHERE owner = ? AND id = ?').get(chat, id)
      return row ? JSON.parse(row.payload) : null
    },
    removeShipment: (chat, id) => db.prepare('DELETE FROM shipments WHERE owner = ? AND id = ?').run(chat, id).changes > 0,
    publish(chat, shipment) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const draft = this.draft(chat)
        if (draft?.mode !== 'shipment' || draft.step !== 'confirm' || draft.confirmation !== shipment.confirmation) {
          db.exec('ROLLBACK')
          return false
        }
        const { confirmation, ...payload } = shipment
        const { lastInsertRowid } = db.prepare('INSERT INTO shipments (owner, payload) VALUES (?, ?)')
          .run(chat, JSON.stringify(payload))
        const queue = db.prepare('INSERT OR IGNORE INTO deliveries (shipment_id, chat_id) VALUES (?, ?)')
        for (const route of db.prepare('SELECT chat_id, origin AS "from", destination AS "to" FROM routes').all()) {
          if (matchesRoute(payload, route)) queue.run(lastInsertRowid, route.chat_id)
        }
        this.setDraft(chat, null)
        db.exec('COMMIT')
        return true
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    pending: () => db.prepare(`
      SELECT shipment_id, chat_id, payload, attempts
      FROM deliveries JOIN shipments ON shipments.id = deliveries.shipment_id
      WHERE available_at <= ? ORDER BY shipment_id LIMIT 50
    `).all(Date.now()),
    hasPendingDelivery: item => Boolean(db.prepare('SELECT 1 FROM deliveries WHERE shipment_id = ? AND chat_id = ?')
      .get(item.shipment_id, item.chat_id)),
    finish: item => db.prepare('DELETE FROM deliveries WHERE shipment_id = ? AND chat_id = ?')
      .run(item.shipment_id, item.chat_id),
    retry: (item, availableAt) => db.prepare(`
      UPDATE deliveries SET attempts = attempts + 1, available_at = ? WHERE shipment_id = ? AND chat_id = ?
    `).run(availableAt, item.shipment_id, item.chat_id),
    offset: () => db.prepare("SELECT value FROM settings WHERE key = 'offset'").get()?.value ?? 0,
    saveOffset: offset => db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('offset', ?)").run(offset),
    close: () => db.close(),
  }
}
