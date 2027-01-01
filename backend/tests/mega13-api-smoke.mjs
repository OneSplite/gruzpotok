import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'

const base = 'http://127.0.0.1:3000/api'
const origin = 'http://127.0.0.1:8092'

let passed = 0

function ok(label) {
  passed++
  console.log(`PASS ${String(passed).padStart(2,'0')} ${label}`)
}

function client() {
  let cookie = ''

  return async function request(
    path,
    method = 'GET',
    body,
    expected = 200,
    customOrigin = origin
  ) {
    const headers = {}

    if (cookie) headers.cookie = cookie

    if (method !== 'GET') {
      headers['Content-Type'] = 'application/json'
      headers.Origin = customOrigin
      headers['X-GP-Request'] = '1'
    }

    const result = await fetch(base + path, {
      method,
      headers,
      body: body === undefined
        ? undefined
        : JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    })

    const data = await result.json()

    if (expected !== null &&
        result.status !== expected) {
      throw new Error(
        `${method} ${path}: expected ${expected}, ` +
        `received ${result.status}, ` +
        `error=${data.error || 'unexpected'}`
      )
    }

    const set = result.headers.get('set-cookie')

    if (set) {
      assert.match(set, /HttpOnly/i)
      assert.match(set, /SameSite=Strict/i)
      cookie = set.split(';')[0]
    }

    return {
      ...data,
      httpStatus: result.status
    }
  }
}

const logistician = client()
const driverA = client()
const driverB = client()
const outsider = client()
const guest = client()

const password = randomBytes(20).toString('hex')

const common = {
  password,
  consent: true,
  inn: '0000000000'
}

const makeDriver = (num, suffix) => ({
  ...common,
  role: 'driver',
  fullName: 'Тестовый Водитель ' + suffix,
  phone: num,
  truckNumber: 'TEST-' + suffix,
  trailerNumber: 'TRAILER-' + suffix,
  vehicleType: 'Еврофура'
})

const owner = {
  ...common,
  role: 'logistician',
  fullName: 'Тестовый Логист',
  company: 'Изолированный тест',
  phone: '+70000000001'
}

const health = await guest('/health')

assert.equal(health.database, 'connected')
ok('Health and real database connection')

await guest('/auth/me', 'GET', undefined, 401)
ok('Anonymous access rejected')

await guest(
  '/auth/register',
  'POST',
  owner,
  403,
  'https://invalid.example'
)
ok('CSRF protection')

const registered = await logistician(
  '/auth/register', 'POST', owner, 201
)

assert.equal(registered.user.role, 'logistician')
assert.equal(registered.user.phoneVerified, false)

ok('Logistician registration; phone unverified')

await guest('/auth/register', 'POST', owner, 409)
ok('Duplicate registration rejected')

await driverA(
  '/auth/register',
  'POST',
  makeDriver('+70000000002','A'),
  201
)

await driverB(
  '/auth/register',
  'POST',
  makeDriver('+70000000003','B'),
  201
)

await outsider(
  '/auth/register',
  'POST',
  makeDriver('+70000000004','C'),
  201
)

ok('Three independent driver registrations')

const me = await logistician('/auth/me')

assert.equal(me.user.role, 'logistician')
assert.equal(me.user.fullName, owner.fullName)

ok('Session restoration')

const vehicleA = (await driverA('/vehicles')).vehicles[0]
const vehicleB = (await driverB('/vehicles')).vehicles[0]

assert(vehicleA.id)
assert(vehicleB.id)
assert.notEqual(vehicleA.id, vehicleB.id)

ok('Driver vehicles')

const shipment = {
  from: 'Москва',
  to: 'Воронеж',
  stops: ['Тула'],
  loadingAddress: 'Тестовая погрузка',
  unloadingAddress: 'Тестовая выгрузка',
  distanceKm: 520,
  cargo: 'Оборудование',
  weight: 20,
  volume: '82 м³',
  loadingMethod: 'Погрузчиком',
  requiredVehicle: ['Еврофура'],
  scaleLength: 18,
  documents: 'Без хартии',
  date: new Date(Date.now() + 86400000)
    .toISOString().slice(0,10),
  price: 65000,
  paymentMethod: 'Безнал с НДС',
  phone: owner.phone,
  phoneConsent: true,
  notes: 'Изолированная проверка'
}

await driverA('/shipments','POST',shipment,403)

ok('Driver cannot create logistician shipment')

const created = await logistician(
  '/shipments','POST',shipment,201
)

assert(created.id)
assert(Number(created.orderNumber) >= 10001)

const id = created.id

ok('Real shipment created with order number')

const available = await driverA('/shipments')

const found = available.shipments.find(s => s.id === id)

assert(found)
assert.equal(found.status, 'new')
assert.deepEqual(found.stops, ['Тула'])
assert.deepEqual(found.requiredVehicle, ['Еврофура'])

ok('Shipment visible to independent driver')

assert.equal(found.phone, null)
assert.equal(found.loadingAddress, null)
assert.equal(found.logistician, null)

ok('Private details hidden before assignment')

await driverA(
  `/shipments/${id}/accept`,
  'POST',
  { vehicleId: vehicleB.id },
  409
)

ok('Foreign vehicle rejected')

const results = await Promise.all([
  driverA(
    `/shipments/${id}/accept`,
    'POST',
    { vehicleId: vehicleA.id },
    null
  ),
  driverB(
    `/shipments/${id}/accept`,
    'POST',
    { vehicleId: vehicleB.id },
    null
  )
])

const codes = results.map(r => r.httpStatus).sort()

assert.deepEqual(codes, [200,409])

ok('CONCURRENCY: exactly one acceptance succeeds')

const winner = results[0].httpStatus === 200
  ? driverA : driverB

const loser = winner === driverA
  ? driverB : driverA

const mine = await logistician('/shipments/mine')

const accepted = mine.shipments.find(s => s.id === id)

assert.equal(accepted.status, 'accepted')
assert(accepted.driver?.fullName)
assert(accepted.driver?.truckNumber)
assert(accepted.conversationId)

ok('Logistician sees assigned driver and vehicle')

const trips = await winner('/trips')

assert.equal(trips.trips.length, 1)
assert.equal(trips.trips[0].phone, owner.phone)

ok('Driver sees assigned shipment and contact')

await loser(`/shipments/${id}`, 'GET', undefined, 404)

ok('Other driver cannot read assigned order')

const conversation = accepted.conversationId

const chatPath = `/conversations/${conversation}/messages`

await outsider(chatPath, 'GET', undefined, 404)

ok('Foreign chat access rejected')

const message = {
  body: 'Проверка сообщения',
  clientMessageId: randomUUID()
}

const sent = await winner(chatPath,'POST',message,201)

const repeated = await winner(chatPath,'POST',message,201)

assert.equal(sent.id, repeated.id)

ok('Message deduplication')

const history = await logistician(chatPath)

assert.equal(history.messages.length, 1)
assert.equal(history.messages[0].body, message.body)
assert.equal(history.messages[0].mine, false)

ok('Real chat delivery between independent sessions')

await logistician(chatPath, 'POST', {
  body: 'Сообщение получено',
  clientMessageId: randomUUID()
}, 201)

const reply = await winner(chatPath)

assert.equal(reply.messages.length, 2)

ok('Two-way chat')

await outsider(chatPath,'POST',{
  body: 'Forbidden',
  clientMessageId: randomUUID()
},403)

ok('Foreign chat sending rejected')

await logistician(
  `/shipments/${id}/action`,
  'POST',
  { action: 'start' },
  403
)

ok('Logistician cannot start driver trip')

const started = await winner(
  `/shipments/${id}/action`,
  'POST',
  { action: 'start' }
)

assert.equal(started.status,'in_transit')

ok('Trip started')

const active = await logistician(`/shipments/${id}`)

assert.equal(active.shipment.status,'in_transit')

ok('Logistician sees in-transit status')

await winner(
  `/shipments/${id}/action`,
  'POST',
  { action: 'release', reason: 'Test' },
  403
)

ok('Release forbidden after start')

const finished = await winner(
  `/shipments/${id}/action`,
  'POST',
  { action: 'finish' }
)

assert.equal(finished.status,'completed')

ok('Trip completed')

const completed = await logistician(`/shipments/${id}`)

assert.equal(completed.shipment.status,'completed')

ok('Completion visible to logistician')

await winner(chatPath,'POST',{
  body: 'Closed',
  clientMessageId: randomUUID()
},403)

ok('Closed chat rejects new messages')

const archive = await winner(chatPath)

assert.equal(archive.closed,true)
assert.equal(archive.messages.length,2)

ok('Chat history preserved after completion')

const notices = await logistician('/notifications')

assert(notices.notifications.length > 0)
assert(notices.unread > 0)

ok('Database notifications')

await logistician(
  `/notifications/${notices.notifications[0].id}/read`,
  'POST',
  {}
)

ok('Notification read status')

await logistician('/auth/logout','POST',{})

await logistician('/auth/me','GET',undefined,401)

ok('Logout and session revocation')

await logistician('/auth/login','POST',{
  phone: owner.phone,
  password: 'incorrect-password'
},401)

ok('Incorrect password rejected')

await logistician('/auth/login','POST',{
  phone: owner.phone,
  password
})

const restored = await logistician('/shipments/mine')

assert.equal(restored.shipments[0].status,'completed')

ok('Login and shipment persistence')

const second = await logistician(
  '/shipments','POST',shipment,201
)

const cancelled = await logistician(
  `/shipments/${second.id}/action`,
  'POST',
  { action: 'cancel', reason: 'Тест отмены' }
)

assert.equal(cancelled.status,'cancelled')

ok('Cancellation')

const third = await logistician(
  '/shipments','POST',shipment,201
)

await driverA(
  `/shipments/${third.id}/accept`,
  'POST',
  { vehicleId: vehicleA.id }
)

const released = await driverA(
  `/shipments/${third.id}/action`,
  'POST',
  { action: 'release', reason: 'Проверка отказа' }
)

assert.equal(released.status,'new')

ok('Release before departure')

await driverB(
  `/shipments/${third.id}/accept`,
  'POST',
  { vehicleId: vehicleB.id }
)

ok('Reassignment to another driver')

const disputed = await driverB(
  `/shipments/${third.id}/action`,
  'POST',
  { action: 'dispute', reason: 'Проверка спора' }
)

assert.equal(disputed.status,'dispute')

ok('Dispute creation')

console.log('')
console.log('====================================')
console.log('API TESTS PASSED:', passed)
console.log('====================================')
