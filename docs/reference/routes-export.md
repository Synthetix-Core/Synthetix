# Export routes

Flask blueprint `export_bp` — prefix `/api/export`.

## Endpoints

| | Path | Handler |
|---|------|---------|
| <span class="sx-method post">POST</span> | `/api/export/excel` | [`export_excel`][backend.routes.export.export_excel] |
| <span class="sx-method post">POST</span> | `/api/export/excel/import` | [`import_excel`][backend.routes.export.import_excel] |
| <span class="sx-method post">POST</span> | `/api/export/automation` | [`export_automation`][backend.routes.export.export_automation] |
| <span class="sx-method post">POST</span> | `/api/export/bundle` | [`export_bundle`][backend.routes.export.export_bundle] |
| <span class="sx-method post">POST</span> | `/api/export/bundle/preview` | [`preview_bundle`][backend.routes.export.preview_bundle] |
| <span class="sx-method post">POST</span> | `/api/export/bundle/apply` | [`apply_bundle`][backend.routes.export.apply_bundle] |

## Module reference

::: backend.routes.export
    options:
      members:
        - export_excel
        - import_excel
        - export_automation
        - export_bundle
        - preview_bundle
        - apply_bundle
        - export_bp
