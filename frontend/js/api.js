import { getWorkspaceProfileHeaders } from "./profile-store.js";
import { mapApiError, t } from "./i18n.js";

const API_BASE = "/api/projects";

export function withApiHeaders(options = {}) {
    const headers = new Headers(options.headers || {});
    Object.entries(getWorkspaceProfileHeaders()).forEach(([key, value]) => {
        headers.set(key, value);
    });
    return { ...options, headers };
}

function buildQuerySuffix({ revive = false, editVerified = false } = {}) {
    const params = new URLSearchParams();
    if (revive) {
        params.set("revive", "1");
    }
    if (editVerified) {
        params.set("editVerified", "1");
    }
    const query = params.toString();
    return query ? `?${query}` : "";
}

async function request(url, options = {}) {
    const response = await fetch(url, withApiHeaders(options));
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(mapApiError(data, data.message || t("errors.http", { status: response.status })));
    }

    return data;
}

export async function fetchWorkspaceProfiles() {
    return request("/api/workspace/profiles");
}

export async function fetchProfileScopes(profileName) {
    return request(`/api/workspace/profiles/${encodeURIComponent(profileName)}/scopes`);
}

export async function previewWorkspaceMerge({ sourceProfile, scopes = null }) {
    return request("/api/workspace/merge/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceProfile, scopes }),
    });
}

export async function createWorkspaceProfile(name) {
    return request("/api/workspace/profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
    });
}

export async function deleteWorkspaceProfile(name) {
    return request(`/api/workspace/profiles/${encodeURIComponent(name)}`, {
        method: "DELETE",
    });
}

export async function fetchProjects() {
    return request(API_BASE);
}

export async function fetchScopeLayout() {
    const data = await request("/api/workspace/scope-layout");
    return data.layout;
}

export async function saveScopeLayout(layout) {
    const data = await request("/api/workspace/scope-layout", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layout }),
    });
    return data.layout;
}

export async function fetchProject(name) {
    return request(`${API_BASE}/${encodeURIComponent(name)}`);
}

export async function saveProject(name, payload, { revive = false, editVerified = false } = {}) {
    const suffix = buildQuerySuffix({ revive, editVerified });
    return request(`${API_BASE}/${encodeURIComponent(name)}${suffix}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
}

export function saveProjectKeepalive(name, payload, { revive = false, editVerified = false } = {}) {
    const suffix = buildQuerySuffix({ revive, editVerified });
    return fetch(`${API_BASE}/${encodeURIComponent(name)}${suffix}`, withApiHeaders({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
    }));
}

export async function deleteProject(name, { editVerified = false } = {}) {
    const suffix = buildQuerySuffix({ editVerified });
    return request(`${API_BASE}/${encodeURIComponent(name)}${suffix}`, {
        method: "DELETE",
    });
}

export async function renameProject(oldName, newName, { editVerified = false } = {}) {
    const suffix = buildQuerySuffix({ editVerified });
    return request(`${API_BASE}/${encodeURIComponent(oldName)}/rename${suffix}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newName }),
    });
}

export async function importProjectFromJson(name, payload) {
    return saveProject(name, payload, { revive: true });
}

export async function uploadAttachment(file) {
    const form = new FormData();
    form.append("file", file);
    return request("/api/attachments", {
        method: "POST",
        body: form,
    });
}

export async function downloadTeamBundle(scopes = null) {
    const response = await fetch("/api/export/bundle", withApiHeaders({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scopes }),
    }));

    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(mapApiError(data, data.message || t("errors.http", { status: response.status })));
    }

    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="([^"]+)"/i.exec(disposition);
    const filename = match?.[1] || "data_game_team_bundle.zip";
    return { blob, filename };
}

export async function previewTeamBundle(file) {
    const form = new FormData();
    form.append("file", file);
    const response = await fetch("/api/export/bundle/preview", withApiHeaders({
        method: "POST",
        body: form,
    }));
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(mapApiError(data, data.message || t("errors.http", { status: response.status })));
    }
    return data;
}

export async function applyTeamBundle(bundleId, selectedIds) {
    return request("/api/export/bundle/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bundleId, selectedIds }),
    });
}

export async function fetchBackups({ page = 1, pageSize = 5, date = "", dateFrom = "", dateTo = "" } = {}) {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    if (date) {
        params.set("date", date);
    }
    if (dateFrom) {
        params.set("dateFrom", dateFrom);
    }
    if (dateTo) {
        params.set("dateTo", dateTo);
    }
    return request(`/api/backup?${params.toString()}`);
}

export async function createBackup() {
    return request("/api/backup", { method: "POST" });
}

export function backupDownloadUrl(filename) {
    return `/api/backup/download/${encodeURIComponent(filename)}`;
}

export async function fetchXrayConfig() {
    return request("/api/xray/config");
}

export async function saveXrayConfig(payload) {
    return request("/api/xray/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
}

export async function testXrayConnection() {
    return request("/api/xray/test-connection", { method: "POST" });
}

export async function previewXrayPublish(scope) {
    return request("/api/xray/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
    });
}

export async function publishXrayScope(scope, { persistKeys = true, moduleSlug = "" } = {}) {
    return request("/api/xray/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, persistKeys, moduleSlug: moduleSlug || undefined }),
    });
}

export async function syncXrayModule(scope, moduleSlug) {
    return request("/api/xray/modules/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, moduleSlug }),
    });
}

export async function fetchJiraConfig() {
    return request("/api/jira/config");
}

export async function saveJiraConfig(payload) {
    return request("/api/jira/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
}

export async function testJiraConnection() {
    return request("/api/jira/test-connection", { method: "POST" });
}

export async function lookupJiraIssue(issueKey) {
    return request(`/api/jira/issues/${encodeURIComponent(issueKey)}`);
}

export async function syncJiraIssue(payload) {
    return request("/api/jira/issues/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}),
    });
}
