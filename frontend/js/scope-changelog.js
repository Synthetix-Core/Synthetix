import { formatWorkspaceProfileLabel, getActiveWorkspaceProfile } from "./profile-store.js";
import { getUserSettings } from "./user-settings.js";
import { t } from "./i18n.js";

function newId() {
    return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function escapeHtml(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function formatDate(value) {
    if (!value) {
        return "—";
    }
    try {
        return new Date(value).toLocaleString();
    } catch {
        return value;
    }
}

export function getActivityAuthor() {
    const displayName = (getUserSettings().displayName || "").trim();
    if (displayName) {
        return displayName;
    }
    const profile = getActiveWorkspaceProfile();
    if (profile && profile !== "default") {
        return formatWorkspaceProfileLabel(profile);
    }
    return "local";
}

export function getScopeMeta(data) {
    return data?.meta || {};
}

export function getChangelog(data) {
    const entries = getScopeMeta(data).changelog;
    return Array.isArray(entries) ? entries : [];
}

export function renderChangelogList(entries) {
    if (!entries.length) {
        return '<p class="changelog-empty">No activity yet. Actions on this scope and manual notes appear here.</p>';
    }

    return entries
        .slice()
        .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))
        .map((entry) => {
            const isManual = entry.kind === "manual";
            const badge = isManual
                ? '<span class="changelog-kind is-manual">Note</span>'
                : '<span class="changelog-kind is-activity">Activity</span>';
            return `
            <article class="changelog-item${isManual ? " is-manual" : " is-activity"}" data-entry-id="${escapeHtml(entry.id)}">
                <header class="changelog-item-head">
                    <span class="changelog-item-head-left">
                        ${badge}
                        <strong>${escapeHtml(entry.release || "General")}</strong>
                    </span>
                    <span class="changelog-item-head-right">
                        <span>${escapeHtml(formatDate(entry.at))}</span>
                        <button type="button" class="changelog-delete-btn" data-entry-id="${escapeHtml(entry.id)}" title="Delete entry" aria-label="Delete entry">
                            <i class="icon-trash-2"></i>
                        </button>
                    </span>
                </header>
                <p>${escapeHtml(entry.text || "")}</p>
                ${entry.author ? `<small class="changelog-author">${escapeHtml(entry.author)}</small>` : ""}
            </article>
        `;
        })
        .join("");
}

export function refreshChangelogListElement(element, data) {
    if (!element) {
        return;
    }
    element.innerHTML = renderChangelogList(getChangelog(data));
}

export function addChangelogEntry(data, { release = "", text = "", author = "", kind = "manual" } = {}) {
    const trimmed = (text || "").trim();
    if (!trimmed || !data?.meta) {
        return null;
    }

    const entry = {
        id: newId(),
        at: new Date().toISOString(),
        release: (release || data.meta.release || "").trim(),
        text: trimmed,
        author: (author || getActivityAuthor()).trim(),
        kind: kind === "manual" ? "manual" : "activity",
    };

    if (!Array.isArray(data.meta.changelog)) {
        data.meta.changelog = [];
    }
    data.meta.changelog.unshift(entry);
    return entry;
}

export function removeChangelogEntry(data, entryId) {
    if (!data?.meta || !Array.isArray(data.meta.changelog) || !entryId) {
        return false;
    }
    const before = data.meta.changelog.length;
    data.meta.changelog = data.meta.changelog.filter((entry) => entry.id !== entryId);
    return data.meta.changelog.length < before;
}

export function recordScopeActivity(data, text, { release = "", author = "" } = {}) {
    return addChangelogEntry(data, {
        release,
        text,
        author,
        kind: "activity",
    });
}

export function updateScopeRelease(data, release) {
    if (!data?.meta) {
        return;
    }
    data.meta.release = (release || "").trim();
}

export function updateScopeCiUrl(data, url) {
    if (!data?.meta) {
        return;
    }
    data.meta.ciPipelineUrl = (url || "").trim();
}

export function updateScopeDescription(data, description) {
    if (!data?.meta) {
        return;
    }
    data.meta.description = (description || "").trim();
}

export const SCOPE_STATUS = {
    COMPLETE: "complete",
    IN_PROGRESS: "in_progress",
    NOT_COMPLETE: "not_complete",
};

export const SCOPE_STATUS_META = {
    [SCOPE_STATUS.COMPLETE]: { className: "is-complete", icon: "icon-circle-check" },
    [SCOPE_STATUS.IN_PROGRESS]: { className: "is-in-progress", icon: "icon-circle-dashed", animated: true },
    [SCOPE_STATUS.NOT_COMPLETE]: { className: "is-not-complete", icon: "icon-circle-x" },
};

const SCOPE_STATUS_VALUES = new Set(Object.values(SCOPE_STATUS));

export function renderScopeStatusIconHtml(status) {
    const meta = SCOPE_STATUS_META[status];
    if (!meta) {
        return "";
    }
    const animatedClass = meta.animated ? " scope-status-icon--progress" : "";
    return `<i class="${meta.icon} scope-status-icon${animatedClass}"></i>`;
}

export function renderScopeStatusBadgeHtml(status) {
    const meta = SCOPE_STATUS_META[status];
    if (!meta) {
        return "";
    }
    const label = scopeStatusLabel(status);
    return `<span class="project-status-badge ${meta.className}" title="${label} scope" aria-label="${label}">${renderScopeStatusIconHtml(status)}</span>`;
}

export function normalizeScopeStatus(meta = {}) {
    if (SCOPE_STATUS_VALUES.has(meta.scopeStatus)) {
        return meta.scopeStatus;
    }
    return meta.verified ? SCOPE_STATUS.COMPLETE : SCOPE_STATUS.NOT_COMPLETE;
}

export function isScopeComplete(status) {
    return status === SCOPE_STATUS.COMPLETE;
}

export function scopeStatusLabel(status) {
    const keys = {
        complete: "scopeStatus.complete",
        in_progress: "scopeStatus.inProgress",
        not_complete: "scopeStatus.notComplete",
    };
    const key = keys[status];
    return key ? t(key) : t("scopeStatus.notComplete");
}

export function updateScopeStatus(data, status) {
    if (!data?.meta) {
        return;
    }
    const normalized = SCOPE_STATUS_VALUES.has(status)
        ? status
        : SCOPE_STATUS.NOT_COMPLETE;
    data.meta.scopeStatus = normalized;
    data.meta.verified = normalized === SCOPE_STATUS.COMPLETE;
}

export function updateScopeVerified(data, verified) {
    updateScopeStatus(data, verified ? SCOPE_STATUS.COMPLETE : SCOPE_STATUS.NOT_COMPLETE);
}
