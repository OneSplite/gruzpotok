
## Актуализация MEGA 14

Публичный HTTPS frontend: gruzpotok13-https.
API: gruzpotok13-https-api.
PostgreSQL: gruzpotok12-db-1.
Тестовая площадка: порт 8092.
Секреты и сертификаты отдельно от Git.
Перед обновлением проверить текущие Docker mounts.
Не использовать старый Compose без проверки Origin.
См. docs/LOGISTIC_4_HANDOVER.md.

---

# Deployment rules

## Protected services

Never modify Cyber Pars, its Nginx routes,
domain, containers or port 8080.

Never modify production port 8091 without approval.

Development target: port 8092 only.

Do not delete existing preview containers.

## Backend

Compose project name: gruzpotok12

Use backend/gp-backend as the Compose wrapper.

Do not publish database ports.

Do not print secret files.

Never run broad Docker cleanup or remove volumes.

## Deployment procedure

1. Verify current database migration version.
2. Save source backup and PostgreSQL dump.
3. Prepare changes in a separate candidate directory.
4. Validate configuration.
5. Build candidate image before replacing service.
6. Run automated tests.
7. Deploy only the intended service.
8. Verify API health.
9. Verify the frontend if affected.
10. Restore previous image if deployment fails.
11. Update project state documentation.
12. Review Git changes before pushing.

Database changes require separate rollback planning.

## Large installer scripts

Write the script into a file first.
Use bash -n before execution.

Avoid running the installer from bash standard input
when it invokes docker compose exec.

Keep logs and backup files outside the Git repository.

## Existing host layout

Project root:
 /root/gruzpotok-releases/update11.cxrNji/source

Test Nginx configuration:
 /root/gruzpotok-releases/update11.cxrNji/nginx.conf

Installer directory:
 /root/gruzpotok-installers

Backups:
 /root/gruzpotok-backups

Runtime secrets:
 /root/gruzpotok-runtime

## Backup policy

Source code belongs in GitHub.

Database dumps, credentials, personal data,
runtime secrets and backups must never be committed.

GitHub is not a backup of live PostgreSQL data.
