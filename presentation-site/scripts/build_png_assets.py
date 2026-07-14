"""Download official brand SVGs and export PNG icons for the presentation site."""
from __future__ import annotations

import io
import urllib.request
from pathlib import Path

import fitz
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BRANDS = ROOT / "assets" / "brands"
MEDIA = ROOT / "media"

DEVICON = "https://raw.githubusercontent.com/devicons/devicon/master/icons"
SOURCES = {
    "docker": f"{DEVICON}/docker/docker-original.svg",
    "python": f"{DEVICON}/python/python-original.svg",
    "flask": f"{DEVICON}/flask/flask-original.svg",
    "sqlite": f"{DEVICON}/sqlite/sqlite-original.svg",
    "git": "https://git-scm.com/images/logos/downloads/Git-Icon-1788C.png",
    "github": "https://github.githubassets.com/images/modules/logos_page/GitHub-Mark.png",
}

FEATURE_SVGS = {
    "graph": BRANDS / "graph.svg",
    "excel": BRANDS / "excel.svg",
    "bundle": BRANDS / "bundle.svg",
}

MEDIA_SVGS = {
    "hero-preview.svg": (960, 540),
    "feature-export.svg": (800, 480),
    "feature-team.svg": (800, 480),
}


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Synthetix-presentation-site/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def svg_bytes_to_png(data: bytes, png_path: Path, size: int) -> None:
    doc = fitz.open(stream=data, filetype="svg")
    page = doc[0]
    rect = page.rect
    scale = size / max(rect.width, rect.height)
    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=True)
    png_path.parent.mkdir(parents=True, exist_ok=True)
    pix.save(str(png_path))
    doc.close()


def png_bytes_to_png(data: bytes, png_path: Path, size: int) -> None:
    with Image.open(io.BytesIO(data)) as img:
        img = img.convert("RGBA")
        img.thumbnail((size, size), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        offset = ((size - img.width) // 2, (size - img.height) // 2)
        canvas.paste(img, offset, img)
        png_path.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(png_path, format="PNG", optimize=True)


def svg_file_to_png(svg_path: Path, png_path: Path, size: int) -> None:
    svg_bytes_to_png(svg_path.read_bytes(), png_path, size)


def main() -> None:
    for name, url in SOURCES.items():
        out = BRANDS / f"{name}.png"
        data = fetch_bytes(url)
        if url.endswith(".svg"):
            svg_bytes_to_png(data, out, 128)
        else:
            png_bytes_to_png(data, out, 128)
        print(f"brand: {out.name} ({out.stat().st_size} bytes)")

    for name, svg_path in FEATURE_SVGS.items():
        out = BRANDS / f"{name}.png"
        if svg_path.exists():
            svg_file_to_png(svg_path, out, 64)
            print(f"feature: {out.name}")

    for svg_name, dims in MEDIA_SVGS.items():
        svg = MEDIA / svg_name
        out = MEDIA / svg_name.replace(".svg", ".png")
        if svg.exists():
            doc = fitz.open(str(svg))
            page = doc[0]
            rect = page.rect
            scale_x = dims[0] / rect.width
            scale_y = dims[1] / rect.height
            pix = page.get_pixmap(matrix=fitz.Matrix(scale_x, scale_y), alpha=False)
            pix.save(str(out))
            doc.close()
            print(f"media: {out.name}")

    logo_svg = ROOT / "assets" / "logo-icon.svg"
    logo_png = ROOT / "assets" / "logo-icon.png"
    if logo_svg.exists():
        doc = fitz.open(str(logo_svg))
        page = doc[0]
        pix = page.get_pixmap(matrix=fitz.Matrix(128 / 611, 128 / 611), alpha=True)
        pix.save(str(logo_png))
        doc.close()
        print(f"logo: {logo_png.name}")


if __name__ == "__main__":
    main()
