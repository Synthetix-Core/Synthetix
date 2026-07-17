"""Application paths, version, and runtime environment defaults."""

import os

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")
ROOT_DATA_DIR = os.path.join(BASE_DIR, "data")
DATA_DIR = ROOT_DATA_DIR
PROJECTS_DIR = os.path.join(DATA_DIR, "projects")
ATTACHMENTS_DIR = os.path.join(DATA_DIR, "attachments")
DATABASE_PATH = os.environ.get(
    "QA_GRAPH_DB",
    os.path.join(DATA_DIR, "data_game.db"),
)

VERSION = "1.0.1"
APP_NAME = "Synthetix Platform"

HOST = os.environ.get("QA_GRAPH_HOST", "127.0.0.1")
PORT = int(os.environ.get("QA_GRAPH_PORT", "5000"))
DEBUG = os.environ.get("QA_GRAPH_DEBUG", "true").lower() == "true"
