
## Актуализация MEGA 14.4

Frontend использует /api через отдельный HTTPS Nginx.
Backend Fastify выполняет бизнес-операции PostgreSQL.
Реализованы регистрация, сессии, грузы, назначения,
рейсы, чат и уведомления.
Изучить также docs/LOGISTIC_4_HANDOVER.md.

---

# Architecture — MEGA 12.3

## Frontend

React 19, TypeScript, Vite 6, Tailwind CSS 4.

Existing browser application must not be rewritten
without explicit approval.

Map:
- src/RouteMap.tsx
- public/gp-route-map/index.html
- src/route-map.css

UI:
- src/App.tsx
- src/BottomNav.tsx

Domain models:
- shared/freight.mjs
- shared/freight.d.mts
- src/lib/freight.ts

Current login and role selection are not server
authentication.

Role selection uses query parameters and URL hash.

Current driver form contains:
fullName, truckNumber, trailerNumber, inn, phone,
consent, consentAt.

Check optional external form submissions before
integrating the new backend.

## Backend

Node.js 24, Fastify 5, pg.

Docker builds from backend/Dockerfile.

Container uses unprivileged node user.

COPY --chown=node:node is required because deployment
files are created with restrictive host permissions.

Server entry point: backend/src/server.ts

Current HTTP endpoint:
GET /api/health

Database pool:
- max 5 connections
- connection timeout 3000 ms
- statement timeout 5000 ms

## Resource limits

API:
192 MiB memory
0.50 CPU

PostgreSQL:
256 MiB memory
0.60 CPU

Avoid memory-intensive builds and unnecessary services.

## Pending integration

Browser -> HTTPS -> Test Nginx -> Backend API -> PostgreSQL

Maintain separate application and database networks
when connecting Nginx. Do not expose PostgreSQL.

The existing private Docker network is internal.
External messenger integrations require an explicitly
planned outbound connection.

## Tracking

Only approximate location cells.

Round coordinates on the client before transmission.
Do not store precise driver GPS data.

Tracking requires explicit consent and active trip.

Cell encoding:
latitude_cell = round(latitude * 10)
longitude_cell = round(longitude * 10)

Tracking is automatically cleared on finish,
release or dispute.

Display the update timestamp.
Never simulate live movement.
