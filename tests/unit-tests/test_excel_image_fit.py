"""Unit tests for Excel image sizing helpers."""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

import pytest

from backend.services.excel_format import (
    cell_size_pixels,
    image_fit_options,
    image_pixel_size,
)

pytestmark = pytest.mark.unit


def _write_png(path: Path, width: int, height: int) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + (b"\x00\x00\x00" * width) for _ in range(height))
    payload = b"\x89PNG\r\n\x1a\n"
    payload += chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    payload += chunk(b"IDAT", zlib.compress(raw))
    payload += chunk(b"IEND", b"")
    path.write_bytes(payload)


def test_cell_size_pixels_positive():
    width_px, height_px = cell_size_pixels(54, 180)
    assert width_px > 1
    assert height_px > 1


def test_image_pixel_size_png(tmp_path: Path):
    path = tmp_path / "shot.png"
    _write_png(path, 120, 80)
    assert image_pixel_size(str(path)) == (120, 80)


def test_image_pixel_size_missing_file(tmp_path: Path):
    assert image_pixel_size(str(tmp_path / "missing.png")) is None


def test_image_fit_options_keeps_image_inside_cell(tmp_path: Path):
    path = tmp_path / "wide.png"
    _write_png(path, 800, 600)
    col_w, row_h = 54.0, 180.0
    opts = image_fit_options(str(path), col_w, row_h, margin_px=10)
    cell_w, cell_h = cell_size_pixels(col_w, row_h)
    right = 800 * opts["x_scale"] + opts["x_offset"]
    bottom = 600 * opts["y_scale"] + opts["y_offset"]
    assert right <= cell_w + 0.5
    assert bottom <= cell_h + 0.5
    assert opts["object_position"] == 1


def test_image_fit_options_without_size(tmp_path: Path):
    path = tmp_path / "empty.bin"
    path.write_bytes(b"not-an-image")
    opts = image_fit_options(str(path), 20, 40, margin_px=8)
    assert opts["x_offset"] == 8
    assert opts["y_offset"] == 8
    assert "x_scale" not in opts


def test_image_pixel_size_jpeg(tmp_path: Path):
    # Minimal JPEG with SOF0 (baseline) containing 20x10 dimensions.
    sof = b"\xff\xc0\x00\x11\x08" + struct.pack(">HH", 10, 20) + b"\x03\x01\x22\x00\x02\x11\x01\x03\x11\x01"
    path = tmp_path / "shot.jpg"
    path.write_bytes(b"\xff\xd8" + sof + b"\xff\xd9")
    assert image_pixel_size(str(path)) == (20, 10)


def test_export_image_row_height(tmp_path: Path):
    from backend.services.export_service import IMAGE_ROW_HEIGHT_MIN, IMAGE_ROW_HEIGHT_MAX, ExportService

    service = ExportService()
    missing = service._image_row_height(str(tmp_path / "missing.png"))
    assert missing == IMAGE_ROW_HEIGHT_MIN

    path = tmp_path / "tall.png"
    _write_png(path, 40, 900)
    height = service._image_row_height(str(path))
    assert IMAGE_ROW_HEIGHT_MIN <= height <= IMAGE_ROW_HEIGHT_MAX


def test_cell_size_pixels_handles_tiny_values():
    assert cell_size_pixels(0, 0) == (1, 1)
