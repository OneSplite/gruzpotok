# NEXT TASK — MEGA 13

Continue directly with server authentication and
business HTTP API.

Do not recreate the database or frontend.

## Current dependencies

Node.js 24.24.0
Fastify 5.12.10
pg 8.23.1

## Proposed backend structure

backend/src/
  server.ts
  db.ts
  auth.ts
  validation.ts
  routes/
    auth.ts
    profile.ts
    vehicles.ts
    shipments.ts
    trips.ts
    chat.ts
    tracking.ts
    notifications.ts

## Authentication

Implement:
- Phone normalization.
- Password hashing with established password hashing.
- Secure random session tokens.
- Store only token hashes in PostgreSQL.
- Expiration and revocation.
- HttpOnly and Secure session cookies for HTTPS.
- CSRF protection.
- Login rate limits.
- Account status validation.
- Server-side role checks.
- No hard-coded credentials.

Phone verification is not implemented.

Use test accounts until verification and HTTPS
are ready.

Do not treat phone numbers as verified without proof.

## Planned HTTP endpoints

POST /api/auth/register
POST /api/auth/login
POST /api/auth/logout
GET /api/auth/me
GET /api/auth/sessions

GET /api/profile
PUT /api/profile

GET /api/vehicles
POST /api/vehicles
PUT /api/vehicles/:id

GET /api/shipments
POST /api/shipments
GET /api/shipments/:id

POST /api/shipments/:id/accept
POST /api/shipments/:id/start
POST /api/shipments/:id/finish
POST /api/shipments/:id/release
POST /api/shipments/:id/cancel
POST /api/shipments/:id/dispute

GET /api/chats
GET /api/chats/:id/messages
POST /api/chats/:id/messages
POST /api/chats/:id/read

POST /api/tracking/enable
POST /api/tracking/update
POST /api/tracking/disable
GET /api/tracking/:shipmentId

GET /api/notifications
POST /api/notifications/:id/read

## Required automated HTTP tests

- Register logistician.
- Register two drivers.
- Login.
- Validate sessions.
- Reject unauthenticated calls.
- Reject wrong roles.
- Create vehicle.
- Create shipment.
- Accept shipment.
- Reject competing acceptance.
- Reject unrelated chat access.
- Send and read messages.
- Start trip.
- Enable approximate tracking.
- Read tracking as assigned logistician.
- Reject unrelated access.
- Finish trip.
- Verify location cleanup.
- Logout and verify revocation.

Use isolated test data and avoid affecting real users.

## Next milestones

MEGA 14:
Frontend API integration, active shipment screen,
real-time chat, maps, notifications and test Nginx.

MEGA 15:
Telegram integration, backups, monitoring,
HTTPS and deployment preparation.

HTTPS must be ready before real customer credentials
or browser geolocation are used.

## Active trip screen

Required buttons:
- Map
- Shipment details
- Call logistician
- Chat
- Open dispute
- Finish trip

Logistician sees assigned driver, vehicle,
shipment status, approximate location and last update.

## User instructions

Respond in Russian.
Provide complete copy-paste deployment packages.
Avoid repeated diagnostics already available in the repository.
