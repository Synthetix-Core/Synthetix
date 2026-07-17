# Project service

Load, save, rename, and delete test scopes in the active workspace database.

::: backend.services.project_service
    options:
      members:
        - ProjectService
        - SAFE_NAME_PATTERN
        - VERIFIED_LOCK_MESSAGE
