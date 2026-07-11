const STORAGE_KEY = "qa-graph-theme";

export const THEME_OPTIONS = [
    { id: "teal", label: "Teal", swatch: ["#0d9488", "#eef6f4"] },
    { id: "ocean", label: "Ocean", swatch: ["#0284c7", "#eff6ff"] },
    { id: "forest", label: "Forest", swatch: ["#15803d", "#f0fdf4"] },
    { id: "violet", label: "Violet", swatch: ["#7c3aed", "#f5f3ff"] },
    { id: "rose", label: "Rose", swatch: ["#e11d48", "#fff1f2"] },
    { id: "amber", label: "Amber", swatch: ["#d97706", "#fffbeb"] },
    { id: "sand", label: "Sand", swatch: ["#a16207", "#faf7f2"] },
    { id: "slate", label: "Slate", swatch: ["#475569", "#f1f5f9"] },
    { id: "midnight", label: "Midnight", swatch: ["#1d4ed8", "#eff6ff"] },
    { id: "crimson", label: "Crimson", swatch: ["#be123c", "#fff1f2"] },
    { id: "dark", label: "Dark Teal", swatch: ["#2dd4bf", "#0c1210"], dark: true },
    { id: "dark-ocean", label: "Dark Ocean", swatch: ["#38bdf8", "#0a1018"], dark: true },
    { id: "dark-violet", label: "Dark Violet", swatch: ["#a78bfa", "#110f18"], dark: true },
    { id: "dark-ember", label: "Dark Ember", swatch: ["#fb923c", "#14100e"], dark: true },
    { id: "dark-graphite", label: "Dark Graphite", swatch: ["#cbd5e1", "#101114"], dark: true },
    { id: "dark-rose", label: "Dark Rose", swatch: ["#fb7185", "#140f12"], dark: true },
];

function normalizeThemeId(theme) {
    if (!theme || theme === "light") {
        return "teal";
    }
    return THEME_OPTIONS.some((option) => option.id === theme) ? theme : "teal";
}

export function getTheme() {
    return normalizeThemeId(document.documentElement.getAttribute("data-theme"));
}

export function isDarkTheme(themeId = getTheme()) {
    const option = THEME_OPTIONS.find((entry) => entry.id === themeId);
    return Boolean(option?.dark || themeId.startsWith("dark"));
}

export function applyTheme(themeId) {
    const next = normalizeThemeId(themeId);
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(STORAGE_KEY, next);
    syncThemeToggleUi();
    syncThemePickerUi();
    window.dispatchEvent(new CustomEvent("themechange", { detail: { theme: next } }));
}

export function cycleTheme() {
    const ids = THEME_OPTIONS.map((option) => option.id);
    const index = ids.indexOf(getTheme());
    applyTheme(ids[(index + 1) % ids.length]);
}

export function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEY);
    applyTheme(saved || "teal");
}

function syncThemeToggleUi() {
    const current = THEME_OPTIONS.find((option) => option.id === getTheme()) || THEME_OPTIONS[0];
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
        const icon = btn.querySelector("i");
        const label = btn.querySelector("span");
        if (icon) {
            icon.className = isDarkTheme(current.id) ? "icon-sun" : "icon-palette";
        }
        if (label) {
            label.textContent = current.label;
        }
        btn.setAttribute("aria-label", `Theme: ${current.label}. Click to switch.`);
        btn.setAttribute("title", `Theme: ${current.label}`);
    });
}

export function renderThemePicker(containerId = "theme-picker") {
    const root = document.getElementById(containerId);
    if (!root) {
        return;
    }

    const active = getTheme();
    root.innerHTML = THEME_OPTIONS.map((option) => `
        <button
            type="button"
            class="theme-picker-item${option.id === active ? " active" : ""}"
            data-theme-id="${option.id}"
            role="radio"
            aria-checked="${option.id === active}"
            aria-label="${option.label} theme"
        >
            <span class="theme-picker-swatch" style="--swatch-a: ${option.swatch[0]}; --swatch-b: ${option.swatch[1]}"></span>
            <span class="theme-picker-label">${option.label}</span>
        </button>
    `).join("");

    root.querySelectorAll("[data-theme-id]").forEach((button) => {
        button.addEventListener("click", () => {
            applyTheme(button.dataset.themeId);
            document.getElementById("settings-toast")?.classList.remove("hidden");
            setTimeout(() => document.getElementById("settings-toast")?.classList.add("hidden"), 2000);
        });
    });
}

function syncThemePickerUi() {
    const active = getTheme();
    document.querySelectorAll(".theme-picker-item").forEach((button) => {
        const selected = button.dataset.themeId === active;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-checked", String(selected));
    });
}

export function bindThemeToggle(selector = "[data-theme-toggle]") {
    document.querySelectorAll(selector).forEach((btn) => {
        btn.onclick = () => cycleTheme();
    });
}
