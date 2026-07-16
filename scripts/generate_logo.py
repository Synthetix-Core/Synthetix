#!/usr/bin/env python3
"""Generate Synthetix Platform brand assets — balanced logo (clean but not bare)."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "frontend" / "assets"

ICON_DEFS = """  <defs>
    <linearGradient id="bg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0f766e"/>
      <stop offset="100%" stop-color="#0891b2"/>
    </linearGradient>
  </defs>"""

ICON_MARK = """  <rect x="4" y="4" width="56" height="56" rx="14" fill="url(#bg)"/>
  <rect x="4" y="4" width="56" height="56" rx="14" fill="none" stroke="#99f6e4" stroke-opacity="0.28" stroke-width="1"/>
  <path d="M18 40 C24 40 28 32 32 24 C36 32 40 40 46 40" fill="none" stroke="#ecfdf5" stroke-width="2.4" stroke-linecap="round" opacity="0.92"/>
  <path d="M18 40 L46 40" fill="none" stroke="#ecfdf5" stroke-width="1.8" stroke-linecap="round" opacity="0.45"/>
  <circle cx="18" cy="40" r="5.2" fill="#ffffff"/>
  <circle cx="18" cy="40" r="2.2" fill="#0d9488"/>
  <circle cx="32" cy="24" r="6.2" fill="#ffffff"/>
  <circle cx="32" cy="24" r="2.6" fill="#0d9488"/>
  <path d="M30.2 22.8 L34.8 24.8 L30.2 26.8 Z" fill="#fbbf24"/>
  <circle cx="46" cy="40" r="5.2" fill="#ffffff"/>
  <circle cx="46" cy="40" r="2.2" fill="#0d9488"/>"""

ICON_SVG = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Synthetix Platform">
{ICON_DEFS}
{ICON_MARK}
</svg>"""

FULL_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 48" role="img" aria-label="Synthetix Platform">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="44" y2="44" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0f766e"/>
      <stop offset="100%" stop-color="#0891b2"/>
    </linearGradient>
    <linearGradient id="game" x1="118" x2="178" y1="0" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0d9488"/>
      <stop offset="100%" stop-color="#0891b2"/>
    </linearGradient>
  </defs>
  <g transform="translate(0, 4)">
    <rect x="0" y="0" width="40" height="40" rx="10" fill="url(#bg)"/>
    <rect x="0" y="0" width="40" height="40" rx="10" fill="none" stroke="#99f6e4" stroke-opacity="0.28"/>
    <path d="M11 30 C14 30 16 24 20 16 C24 24 26 30 29 30" fill="none" stroke="#ecfdf5" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M11 30 L29 30" fill="none" stroke="#ecfdf5" stroke-width="1.4" stroke-linecap="round" opacity="0.45"/>
    <circle cx="11" cy="30" r="3.4" fill="#ffffff"/>
    <circle cx="11" cy="30" r="1.4" fill="#0d9488"/>
    <circle cx="20" cy="16" r="4" fill="#ffffff"/>
    <circle cx="20" cy="16" r="1.7" fill="#0d9488"/>
    <path d="M18.8 14.8 L21.2 16 L18.8 17.2 Z" fill="#fbbf24"/>
    <circle cx="29" cy="30" r="3.4" fill="#ffffff"/>
    <circle cx="29" cy="30" r="1.4" fill="#0d9488"/>
  </g>
  <text x="48" y="32" font-family="Segoe UI, system-ui, sans-serif" font-size="22" font-weight="600" fill="#134e4a" letter-spacing="0.3">DATA</text>
  <text x="118" y="32" font-family="Segoe UI, system-ui, sans-serif" font-size="22" font-weight="600" fill="url(#game)" letter-spacing="0.3">GAME</text>
</svg>"""

FULL_SVG_DARK = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 48" role="img" aria-label="Synthetix Platform">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="44" y2="44" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0f766e"/>
      <stop offset="100%" stop-color="#0891b2"/>
    </linearGradient>
    <linearGradient id="game" x1="118" x2="178" y1="0" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#5eead4"/>
      <stop offset="100%" stop-color="#67e8f9"/>
    </linearGradient>
  </defs>
  <g transform="translate(0, 4)">
    <rect x="0" y="0" width="40" height="40" rx="10" fill="url(#bg)"/>
    <rect x="0" y="0" width="40" height="40" rx="10" fill="none" stroke="#99f6e4" stroke-opacity="0.28"/>
    <path d="M11 30 C14 30 16 24 20 16 C24 24 26 30 29 30" fill="none" stroke="#ecfdf5" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M11 30 L29 30" fill="none" stroke="#ecfdf5" stroke-width="1.4" stroke-linecap="round" opacity="0.45"/>
    <circle cx="11" cy="30" r="3.4" fill="#ffffff"/>
    <circle cx="11" cy="30" r="1.4" fill="#0d9488"/>
    <circle cx="20" cy="16" r="4" fill="#ffffff"/>
    <circle cx="20" cy="16" r="1.7" fill="#0d9488"/>
    <path d="M18.8 14.8 L21.2 16 L18.8 17.2 Z" fill="#fbbf24"/>
    <circle cx="29" cy="30" r="3.4" fill="#ffffff"/>
    <circle cx="29" cy="30" r="1.4" fill="#0d9488"/>
  </g>
  <text x="48" y="32" font-family="Segoe UI, system-ui, sans-serif" font-size="22" font-weight="600" fill="#e8f0ed" letter-spacing="0.3">DATA</text>
  <text x="118" y="32" font-family="Segoe UI, system-ui, sans-serif" font-size="22" font-weight="600" fill="url(#game)" letter-spacing="0.3">GAME</text>
</svg>"""


def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    (ASSETS / "logo-icon.svg").write_text(ICON_SVG.strip(), encoding="utf-8")
    (ASSETS / "logo.svg").write_text(FULL_SVG.strip(), encoding="utf-8")
    (ASSETS / "logo-dark.svg").write_text(FULL_SVG_DARK.strip(), encoding="utf-8")
    print(f"Generated logo assets in {ASSETS}")


if __name__ == "__main__":
    main()
