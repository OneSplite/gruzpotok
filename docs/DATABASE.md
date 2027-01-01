
## Актуализация MEGA 14

Схема 001–004 сохранена.
Следующая свободная миграция 005.
Для message_reads необходимо подготовить ограниченную
серверную операцию отметки прочтения.
Существующие назначения и сообщения сохранять.

---

# PostgreSQL database

Checkpoint: migration 004.

Database: gruzpotok
Application role: gp_app
Migration role: gp_admin

## Tables

Accounts:
- users
- user_roles
- sessions
- driver_profiles
- logistician_profiles
- vehicles

Shipments:
- shipments
- shipment_points
- shipment_vehicle_types
- route_subscriptions

Assignments:
- shipment_assignments
- shipment_events

Chat:
- conversations
- messages
- message_reads

Tracking:
- tracking_consents
- driver_locations

Disputes:
- disputes
- dispute_events

Notifications:
- notifications
- messenger_accounts
- notification_outbox

System:
- schema_migrations
- audit_log

Total: 24.

## Existing migrations

001_accounts.sql
002_shipments.sql
003_assignments.sql
004_platform_core.sql

Next available migration number: 005.

## Existing functions

gp_accept_shipment(
  p_shipment_id uuid,
  p_driver_id uuid,
  p_vehicle_id uuid
)

Returns assignment UUID.

gp_trip_action(
  p_shipment uuid,
  p_actor uuid,
  p_action text,
  p_reason text
)

Actions:
- start
- finish
- release
- cancel
- dispute

gp_send_message(
  p_conversation uuid,
  p_sender uuid,
  p_body text,
  p_client_id uuid
)

Returns message UUID.

gp_tracking(
  p_assignment uuid,
  p_driver uuid,
  p_action text,
  p_lat_cell integer,
  p_lon_cell integer
)

Actions:
- enable
- disable
- update

Trigger functions:
- gp_updated_at
- gp_shipment_created_event
- gp_assignment_created
- gp_event_audit

## Security requirements

The database application role is shared by the API.
It does not identify individual HTTP users.

Derive all actor IDs from authenticated server sessions.

Never accept arbitrary actor IDs from browser requests.

Filter database reads by authenticated user ownership
and shipment participation.

Review existing table and column privileges before
implementing routes.

The application role has broad SELECT privileges.
Do not return raw rows containing password hashes,
session hashes, private contact data or unrelated messages.

Shipment status and assignments must be controlled by
the appropriate database functions.

Use parameterized SQL queries and transactions.

## Tests

backend/tests/platform-smoke.sql

This SQL test file uses rollback for temporary records.

Previous results:
- 11 acceptance checks passed.
- 18 platform checks passed.

Pending:
- Two simultaneous acceptance attempts.
- HTTP role and ownership tests.
- Database restore verification.
