# ГрузПоток — актуальная точка входа

Текущая версия: MEGA 14.4.

Следующий чат: Logistic 4.0.

Сначала прочитать:

1. docs/LOGISTIC_4_HANDOVER.md
2. PROJECT_STATE.json
3. docs/NEXT_TASK.md
4. docs/ARCHITECTURE.md
5. docs/DATABASE.md
6. docs/DEPLOYMENT.md
7. CHANGELOG.md

Документ LOGISTIC_4_HANDOVER имеет приоритет
над устаревшими сведениями MEGA 12.

Приложение уже имеет настоящий Backend API,
регистрацию, серверные сессии, заказы и переписку.

Не начинать разработку заново.

---

## История предыдущей контрольной точки

# ГрузПоток 2.0 — START HERE

## Instructions for the next AI development session

Project: ГрузПоток 2.0
Repository: OneSplite/gruzpotok
Branch: main
Checkpoint: MEGA 12.3
Next milestone: MEGA 13
Checkpoint date: 2026-12-31

Read these files in order:

1. PROJECT_STATE.json
2. GRUZPOTOK_CONTEXT.txt
3. docs/NEXT_TASK.md
4. docs/ARCHITECTURE.md
5. docs/DATABASE.md
6. docs/DEPLOYMENT.md

## Current situation

The frontend exists and must be preserved.

The backend and PostgreSQL are running in Docker.
There are 24 public tables and 4 applied migrations.

Database business logic has passed two SQL test batches:
11 acceptance tests and 18 platform tests.

The only implemented HTTP endpoint is GET /api/health.

There is NO implemented server authentication yet.
There is NO frontend/backend business integration yet.

Current web data is stored locally in the browser.

Do not confuse database implementation with completed
user-facing functionality.

## Critical restrictions

- Never modify Cyber Pars.
- Never modify port 8080.
- Never modify existing production port 8091.
- Development target is port 8092.
- Preserve current UI, navigation, map and visual design.
- No Google Maps.
- Backup before deployment.
- Build before restart.
- No global Docker cleanup.
- Never commit secrets or database dumps.
- Never recreate existing database volumes.
- Never rerun migrations 001-004.
- No fake synchronization.

## Development workflow

The user wants large copy-paste installers in Russian.

Save installers to files before executing them.
Do not feed large installer scripts directly to bash stdin
when Docker Compose exec is used.

Prefer:

1. Write installer file.
2. Check bash syntax.
3. Execute installer from file.
4. Save log.
5. Print short verification summary.
6. Roll back failed deployments.

Continue with MEGA 13, not with database reconstruction.
