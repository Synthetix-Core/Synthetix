import { t } from "./i18n.js";

export const NODE_TYPES = {
    subproject: { label: "Test module", icon: "icon-folder", color: "#0d9488" },
    feature: { label: "Feature", icon: "icon-zap", color: "#0891b2" },
    step: { label: "Test step", icon: "icon-footprints", color: "#7c3aed" },
    action: { label: "UI action", icon: "icon-mouse-pointer-click", color: "#d97706" },
    input: { label: "Test input", icon: "icon-text-cursor-input", color: "#059669" },
    coords: { label: "UI target", icon: "icon-crosshair", color: "#db2777" },
    check: { label: "Assertion", icon: "icon-check-check", color: "#16a34a" },
    output: { label: "Module exit", icon: "icon-log-out", color: "#6366f1" },
    data: { label: "Data", icon: "icon-database", color: "#64748b" },
    other: { label: "Other", icon: "icon-circle", color: "#94a3b8" },
};

export const FIELD_TYPE_COLORS = {
    text: "#3b82f6",
    paragraph: "#6366f1",
    number: "#d97706",
    email: "#2563eb",
    password: "#dc2626",
    phone: "#0891b2",
    date: "#7c3aed",
    datetime: "#7c3aed",
    yesno: "#059669",
    selector: "#a855f7",
    coordinates: "#db2777",
    action: "#ea580c",
    url: "#0891b2",
    file: "#64748b",
    image: "#0d9488",
    json: "#6366f1",
    api_method: "#0d9488",
    status: "#059669",
    header: "#0ea5e9",
    cookie: "#f59e0b",
    env: "#84cc16",
    variable: "#8b5cf6",
    duration: "#d97706",
    regex: "#ec4899",
    list: "#64748b",
    table: "#0d9488",
};

export const NODE_TYPE_ALIASES = {
    test: "feature",
    fixture: "data",
    api: "feature",
    db: "data",
    flow: "step",
};

export function resolveNodeType(type) {
    return NODE_TYPE_ALIASES[type] || type || "feature";
}

export function getNodeTypeMeta(type) {
    const key = resolveNodeType(type);
    const base = NODE_TYPES[key] || NODE_TYPES.other;
    return {
        ...base,
        label: t(`nodes.${key}`, {}, base.label),
    };
}

export function getFieldTypeColor(type) {
    return FIELD_TYPE_COLORS[type] || "#64748b";
}

export function getGraphNodeStyle(type, isDark = false) {
    const accent = getNodeTypeMeta(type).color;
    if (isDark) {
        return {
            bg: "#1e2433",
            border: accent,
            font: "#e8eaed",
            highlightBg: "#252b3d",
            highlightBorder: accent,
        };
    }
    return {
        bg: "#ffffff",
        border: accent,
        font: "#1e293b",
        highlightBg: "#f8fafc",
        highlightBorder: accent,
    };
}
