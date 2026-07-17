# Scope layout service

Sidebar folders and scope order (`.scope-layout.json`), including merge helpers.

::: backend.services.scope_layout_service
    options:
      members:
        - ScopeLayoutService
        - normalize_layout
        - merge_bundle_layout
        - strip_scopes_from_layout
        - layout_file_path
        - new_folder_id
        - LAYOUT_VERSION
        - LAYOUT_FILENAME
