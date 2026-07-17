# Projects routes

Flask blueprint `projects_bp` — prefix `/api/projects`.

## Endpoints

| | Path | Handler |
|---|------|---------|
| <span class="sx-method get">GET</span> | `/api/projects` | [`list_projects`][backend.routes.projects.list_projects] |
| <span class="sx-method get">GET</span> | `/api/projects/<name>` | [`get_project`][backend.routes.projects.get_project] |
| <span class="sx-method post">POST</span> | `/api/projects/<name>` | [`save_project`][backend.routes.projects.save_project] |
| <span class="sx-method delete">DELETE</span> | `/api/projects/<name>` | [`delete_project`][backend.routes.projects.delete_project] |
| <span class="sx-method post">POST</span> | `/api/projects/<name>/rename` | [`rename_project`][backend.routes.projects.rename_project] |

## Module reference

::: backend.routes.projects
    options:
      members:
        - list_projects
        - get_project
        - save_project
        - delete_project
        - rename_project
        - projects_bp
