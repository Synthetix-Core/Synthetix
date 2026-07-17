# Profile context

Workspace profile names, header `X-Data-Game-Profile`, and per-profile path layout.

::: backend.profile_context
    options:
      members:
        - ProfilePaths
        - PROFILE_HEADER
        - normalize_profile_name
        - resolve_profile_name
        - build_profile_paths
        - ensure_profile_dirs
        - list_workspace_profiles
        - create_workspace_profile
        - delete_workspace_profile
        - request_wants_verified_edit
