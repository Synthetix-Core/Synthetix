import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone

from backend.config import DATABASE_PATH, DATA_DIR, PROJECTS_DIR
from backend.profile_context import ProfilePaths, build_profile_paths, ensure_profile_dirs


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _deleted_scopes_path(data_dir: str) -> str:
    return os.path.join(data_dir, ".deleted-scopes.json")


def _read_deleted_scopes(data_dir: str) -> set[str]:
    path = _deleted_scopes_path(data_dir)
    if not os.path.isfile(path):
        return set()
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
        return set(data) if isinstance(data, list) else set()
    except (json.JSONDecodeError, OSError):
        return set()


def _write_deleted_scopes(data_dir: str, names: set[str]) -> None:
    os.makedirs(data_dir, exist_ok=True)
    with open(_deleted_scopes_path(data_dir), "w", encoding="utf-8") as handle:
        json.dump(sorted(names), handle)


def mark_scope_deleted(name: str, data_dir: str = DATA_DIR) -> None:
    names = _read_deleted_scopes(data_dir)
    names.add(name)
    _write_deleted_scopes(data_dir, names)


def unmark_scope_deleted(name: str, data_dir: str = DATA_DIR) -> None:
    names = _read_deleted_scopes(data_dir)
    if name not in names:
        return
    names.discard(name)
    _write_deleted_scopes(data_dir, names)


def is_scope_deleted(name: str, data_dir: str = DATA_DIR) -> bool:
    return name in _read_deleted_scopes(data_dir)

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
    name TEXT PRIMARY KEY,
    description TEXT NOT NULL DEFAULT '',
    graph_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""


class Database:
    def __init__(self, paths: ProfilePaths | None = None, db_path: str | None = None) -> None:
        if paths is None:
            paths = build_profile_paths("default")
            if db_path:
                paths = ProfilePaths(
                    profile=paths.profile,
                    data_dir=os.path.dirname(db_path) or paths.data_dir,
                    database_path=db_path,
                    attachments_dir=os.path.join(os.path.dirname(db_path) or paths.data_dir, "attachments"),
                    projects_dir=os.path.join(os.path.dirname(db_path) or paths.data_dir, "projects"),
                    bundle_staging_dir=os.path.join(os.path.dirname(db_path) or paths.data_dir, "bundle-staging"),
                )
        self.paths = paths
        self.db_path = paths.database_path
        ensure_profile_dirs(paths)
        self._init_schema()
        self._migrate_json_files()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        return conn

    @contextmanager
    def connection(self):
        conn = self._connect()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self.connection() as conn:
            conn.executescript(SCHEMA)

    def _migrate_json_files(self) -> None:
        projects_dir = self.paths.projects_dir
        if not os.path.isdir(projects_dir):
            return

        with self.connection() as conn:
            deleted_scopes = _read_deleted_scopes(self.paths.data_dir)
            for filename in sorted(os.listdir(projects_dir)):
                if not filename.endswith(".json"):
                    continue
                name = filename[:-5]
                filepath = os.path.join(projects_dir, filename)
                if name in deleted_scopes:
                    try:
                        if os.path.isfile(filepath):
                            os.remove(filepath)
                    except OSError:
                        pass
                    continue
                exists = conn.execute(
                    "SELECT 1 FROM projects WHERE name = ?",
                    (name,),
                ).fetchone()
                if exists:
                    continue

                try:
                    with open(filepath, encoding="utf-8") as handle:
                        data = json.load(handle)
                except (json.JSONDecodeError, OSError):
                    continue

                meta = data.get("meta", {})
                now = _utc_now()
                created = meta.get("createdAt") or meta.get("updatedAt") or now
                updated = meta.get("updatedAt") or meta.get("createdAt") or now
                conn.execute(
                    """
                    INSERT INTO projects (name, description, graph_json, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        name,
                        meta.get("description", ""),
                        json.dumps(data, ensure_ascii=False),
                        created,
                        updated,
                    ),
                )

    def list_projects(self) -> list[sqlite3.Row]:
        with self.connection() as conn:
            return conn.execute(
                "SELECT name, description, graph_json, created_at, updated_at FROM projects ORDER BY name"
            ).fetchall()

    def get_project(self, name: str) -> sqlite3.Row | None:
        with self.connection() as conn:
            return conn.execute(
                "SELECT name, description, graph_json, created_at, updated_at FROM projects WHERE name = ?",
                (name,),
            ).fetchone()

    def upsert_project(
        self,
        name: str,
        description: str,
        graph_data: dict,
        created_at: str,
        updated_at: str,
    ) -> None:
        payload = json.dumps(graph_data, ensure_ascii=False)
        with self.connection() as conn:
            conn.execute(
                """
                INSERT INTO projects (name, description, graph_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(name) DO UPDATE SET
                    description = excluded.description,
                    graph_json = excluded.graph_json,
                    updated_at = excluded.updated_at
                """,
                (name, description, payload, created_at, updated_at),
            )
        try:
            from backend.services.backup_service import create_backup

            create_backup(self.paths)
        except OSError:
            pass

    def delete_project(self, name: str) -> bool:
        with self.connection() as conn:
            cursor = conn.execute("DELETE FROM projects WHERE name = ?", (name,))
            deleted = cursor.rowcount > 0
        if deleted:
            mark_scope_deleted(name, self.paths.data_dir)
            try:
                with self.connection() as conn:
                    conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            except sqlite3.OperationalError:
                pass
        return deleted

    def rename_project(self, old_name: str, new_name: str) -> bool:
        with self.connection() as conn:
            row = conn.execute(
                "SELECT description, graph_json, created_at, updated_at FROM projects WHERE name = ?",
                (old_name,),
            ).fetchone()
            if not row:
                return False
            if conn.execute(
                "SELECT 1 FROM projects WHERE name = ?",
                (new_name,),
            ).fetchone():
                raise ValueError(f"Test scope '{new_name}' already exists.")
            conn.execute("DELETE FROM projects WHERE name = ?", (old_name,))
            conn.execute(
                """
                INSERT INTO projects (name, description, graph_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (new_name, row["description"], row["graph_json"], row["created_at"], row["updated_at"]),
            )
        mark_scope_deleted(old_name, self.paths.data_dir)
        return True
