# Workspace routes

Flask blueprint `workspace_bp` — prefix `/api/workspace`.

## Endpoints

| | Path | Handler |
|---|------|---------|
| <span class="sx-method get">GET</span> | `/api/workspace/profiles` | [`list_profiles`][backend.routes.workspace.list_profiles] |
| <span class="sx-method post">POST</span> | `/api/workspace/profiles` | [`create_profile`][backend.routes.workspace.create_profile] |
| <span class="sx-method delete">DELETE</span> | `/api/workspace/profiles/<name>` | [`delete_profile`][backend.routes.workspace.delete_profile] |
| <span class="sx-method get">GET</span> | `/api/workspace/active` | [`active_profile`][backend.routes.workspace.active_profile] |
| <span class="sx-method get">GET</span> | `/api/workspace/profiles/<name>/scopes` | [`list_profile_scopes`][backend.routes.workspace.list_profile_scopes] |
| <span class="sx-method post">POST</span> | `/api/workspace/merge/preview` | [`preview_workspace_merge`][backend.routes.workspace.preview_workspace_merge] |
| <span class="sx-method get">GET</span> | `/api/workspace/scope-layout` | [`get_scope_layout`][backend.routes.workspace.get_scope_layout] |
| <span class="sx-method put">PUT</span> | `/api/workspace/scope-layout` | [`save_scope_layout`][backend.routes.workspace.save_scope_layout] |

## Module reference

::: backend.routes.workspace
    options:
      members:
        - list_profiles
        - create_profile
        - delete_profile
        - active_profile
        - list_profile_scopes
        - preview_workspace_merge
        - get_scope_layout
        - save_scope_layout
        - workspace_bp
