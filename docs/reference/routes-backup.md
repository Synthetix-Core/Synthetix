# Backup routes

Flask blueprint `backup_bp` — prefix `/api/backup`.

## Endpoints

| | Path | Handler |
|---|------|---------|
| <span class="sx-method get">GET</span> | `/api/backup` | [`get_backups`][backend.routes.backup.get_backups] |
| <span class="sx-method post">POST</span> | `/api/backup` | [`post_backup`][backend.routes.backup.post_backup] |
| <span class="sx-method get">GET</span> | `/api/backup/download/<filename>` | [`download_backup`][backend.routes.backup.download_backup] |

## Module reference

::: backend.routes.backup
    options:
      members:
        - get_backups
        - post_backup
        - download_backup
        - backup_bp
