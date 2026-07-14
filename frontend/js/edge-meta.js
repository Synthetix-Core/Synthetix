import { t } from "./i18n.js";

export const DEPENDENCY_TYPES = {
    required: {
        label: "Blocking",
        hint: "Target step cannot run until the source step is done.",
        color: "#dc2626",
        dashes: false,
        width: 2,
    },
    optional: {
        label: "Optional",
        hint: "Suggested order — the target step may be skipped in this run.",
        color: "#64748b",
        dashes: [8, 6],
        width: 1.5,
    },
    suggests: {
        label: "Suggested",
        hint: "Soft recommendation for test order — not enforced by the flow.",
        color: "#0d9488",
        dashes: [4, 4],
        width: 1.5,
    },
    parallel: {
        label: "Parallel",
        hint: "Both steps can run at the same time — no ordering constraint.",
        color: "#2563eb",
        dashes: false,
        width: 1.5,
    },
    conditional: {
        label: "Conditional",
        hint: "Target runs only if the source step passes or meets its assertion.",
        color: "#7c3aed",
        dashes: [10, 5],
        width: 1.5,
    },
    fallback: {
        label: "Fallback",
        hint: "Alternative test path if the source step fails or data is unavailable.",
        color: "#ea580c",
        dashes: [6, 4],
        width: 1.5,
    },
    exclusive: {
        label: "Exclusive",
        hint: "Either this branch or another exclusive one from the same step — never both in one run.",
        color: "#db2777",
        dashes: [8, 4, 2, 4],
        width: 1.5,
    },
};

export function resolveDependency(type) {
    return DEPENDENCY_TYPES[type] ? type : "required";
}

export function getDependencyMeta(type) {
    const key = resolveDependency(type);
    const base = DEPENDENCY_TYPES[key];
    return {
        ...base,
        label: t(`deps.${key}.label`, {}, base.label),
        hint: t(`deps.${key}.hint`, {}, base.hint),
    };
}

export function decorateEdge(edge, isDark = false) {
    const dep = resolveDependency(edge.dependency);
    const meta = getDependencyMeta(dep);
    let color = meta.color;
    if (isDark) {
        const darkMap = {
            required: "#f87171",
            optional: "#94a3b8",
            suggests: "#2dd4bf",
            parallel: "#60a5fa",
            conditional: "#a78bfa",
            fallback: "#fb923c",
            exclusive: "#f472b6",
        };
        color = darkMap[dep] || meta.color;
    }

    return {
        ...edge,
        id: edge.id || `${edge.from}__${edge.to}`,
        dependency: dep,
        label: meta.label,
        title: meta.hint,
        width: meta.width,
        dashes: meta.dashes,
        font: {
            size: 10,
            align: "horizontal",
            color: isDark ? "#a1a8b8" : "#64748b",
            strokeWidth: 0,
        },
        color: { color, highlight: color, hover: color },
        smooth: { type: "cubicBezier", roundness: 0.25 },
        arrows: { to: { enabled: true, scaleFactor: 0.65 } },
    };
}

export function buildDependencyOptionsHtml(selected = "required") {
    return Object.entries(DEPENDENCY_TYPES)
        .map(([key, meta]) => `<option value="${key}" ${key === selected ? "selected" : ""}>${meta.label}</option>`)
        .join("");
}

export function buildDependencyPillsHtml(active = "required") {
    const icons = {
        required: "lock",
        optional: "unlink",
        suggests: "lightbulb",
        parallel: "git-branch",
        conditional: "git-pull-request",
        fallback: "corner-down-right",
        exclusive: "toggle-left",
    };
    return Object.entries(DEPENDENCY_TYPES)
        .map(([key, meta]) => `
            <button type="button" data-dep="${key}" class="${key === active ? "active" : ""}">
                <i class="icon-${icons[key] || "circle"}"></i>
                ${meta.label}
            </button>`)
        .join("");
}
