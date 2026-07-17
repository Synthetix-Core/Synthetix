# Attachments routes

Flask blueprint `attachments_bp` — prefix `/api/attachments`.

## Endpoints

| | Path | Handler |
|---|------|---------|
| <span class="sx-method post">POST</span> | `/api/attachments` | [`upload_attachment`][backend.routes.attachments.upload_attachment] |
| <span class="sx-method get">GET</span> | `/api/attachments/<filename>` | [`get_attachment`][backend.routes.attachments.get_attachment] |

## Module reference

::: backend.routes.attachments
    options:
      members:
        - upload_attachment
        - get_attachment
        - attachments_bp
