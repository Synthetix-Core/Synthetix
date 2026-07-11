import os
import uuid
from typing import Optional

ALLOWED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
MAX_BYTES = 5 * 1024 * 1024


class AttachmentService:
    def __init__(self, attachments_dir: str) -> None:
        self.attachments_dir = attachments_dir
        os.makedirs(self.attachments_dir, exist_ok=True)

    def save_upload(self, file_storage) -> dict:
        if not file_storage or not file_storage.filename:
            raise ValueError("No image file provided.")

        ext = os.path.splitext(file_storage.filename)[1].lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise ValueError("Only PNG, JPG, and WebP images are allowed.")

        data = file_storage.read()
        if not data:
            raise ValueError("The uploaded file is empty.")
        if len(data) > MAX_BYTES:
            raise ValueError("Image must be 5 MB or smaller.")

        filename = f"{uuid.uuid4().hex}{ext}"
        path = os.path.join(self.attachments_dir, filename)
        with open(path, "wb") as handle:
            handle.write(data)

        return {
            "filename": filename,
            "url": f"/api/attachments/{filename}",
        }

    def save_bytes(self, data: bytes, ext: str = ".png") -> dict:
        ext = ext.lower() if ext.startswith(".") else f".{ext.lower()}"
        if ext not in ALLOWED_EXTENSIONS:
            ext = ".png"
        if not data:
            raise ValueError("The image data is empty.")
        if len(data) > MAX_BYTES:
            raise ValueError("Image must be 5 MB or smaller.")

        filename = f"{uuid.uuid4().hex}{ext}"
        path = os.path.join(self.attachments_dir, filename)
        with open(path, "wb") as handle:
            handle.write(data)

        return {
            "filename": filename,
            "url": f"/api/attachments/{filename}",
        }

    def resolve_path(self, filename: str) -> Optional[str]:
        safe_name = os.path.basename(filename or "")
        if not safe_name or safe_name != filename:
            return None

        ext = os.path.splitext(safe_name)[1].lower()
        if ext not in ALLOWED_EXTENSIONS:
            return None

        path = os.path.join(self.attachments_dir, safe_name)
        if not os.path.isfile(path):
            return None
        return path
