import { t } from "./i18n.js";

export const RUN_STATUSES = {
    not_run: { label: "Not run", icon: "icon-circle", color: "#64748b", badge: "" },
    pass: { label: "Pass", icon: "icon-check-circle", color: "#16a34a", badge: "✓" },
    fail: { label: "Fail", icon: "icon-x-circle", color: "#dc2626", badge: "✗" },
    blocked: { label: "Blocked", icon: "icon-minus-circle", color: "#d97706", badge: "!" },
};

export function resolveRunStatus(status) {
    return Object.prototype.hasOwnProperty.call(RUN_STATUSES, status) ? status : "not_run";
}

export function getRunStatusMeta(status) {
    const key = resolveRunStatus(status);
    const base = RUN_STATUSES[key];
    return {
        ...base,
        label: t(`runStatus.${key}`, {}, base.label),
    };
}

export function buildRunStatusPillsHtml(active = "not_run") {
    return Object.keys(RUN_STATUSES).map((key) => {
        const meta = getRunStatusMeta(key);
        return `
        <button type="button" data-run-status="${key}" class="${key === active ? "active" : ""}" title="${meta.label}">
            <i class="${RUN_STATUSES[key].icon}"></i>
            <span>${meta.label}</span>
        </button>
    `;
    }).join("");
}
