import logging

from backend.app_factory import create_app
from backend.config import APP_NAME, DEBUG, HOST, PORT, VERSION
from backend.logging_config import configure_logging

app = create_app()
logger = logging.getLogger("data_game")

if __name__ == "__main__":
    logger.info("%s v%s starting on http://%s:%s (debug=%s)", APP_NAME, VERSION, HOST, PORT, DEBUG)
    app.run(host=HOST, port=PORT, debug=DEBUG)
