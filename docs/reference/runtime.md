# Runtime

Request-scoped factories for the active workspace profile (DB, projects, attachments).

::: backend.runtime
    options:
      members:
        - get_active_profile_name
        - get_profile_paths
        - get_database
        - get_project_service
        - get_attachment_service
        - clear_profile_cache
