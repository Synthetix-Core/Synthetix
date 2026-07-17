# Bundle service

Team bundle ZIP export/import, workspace merge staging, and layout-aware apply.

::: backend.services.bundle_service
    options:
      members:
        - BundleExportService
        - BundleImportService
        - BUNDLE_FORMAT
        - BUNDLE_VERSION
