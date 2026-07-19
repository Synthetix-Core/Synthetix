import { createWorkspaceProfile, deleteWorkspaceProfile, fetchWorkspaceProfiles, fetchBackups, createBackup, backupDownloadUrl, fetchXrayConfig, saveXrayConfig, testXrayConnection, fetchJiraConfig, saveJiraConfig, testJiraConnection, lookupJiraIssue } from "./api.js";
import { buildDependencyOptionsHtml } from "./edge-meta.js";
import {
    formatWorkspaceProfileLabel,
    getActiveWorkspaceProfile,
    setActiveWorkspaceProfile,
} from "./profile-store.js";
import { applyI18nToDocument, getSupportedLocales, initI18n, setLocale, t } from "./i18n.js";
import { bindThemeToggle, initTheme, renderThemePicker } from "./theme.js";
import {
    bindUserSettingsForm,
    getUserSettings,
    initUserSettingsForm,
    saveUserSettings,
} from "./user-settings.js";

function initDependencySelect() {
    const dep = getUserSettings().defaultDependency || "required";
    const select = document.getElementById("settings-default-dependency");
    if (select) {
        select.innerHTML = buildDependencyOptionsHtml(dep);
    }
}

function bindLayoutSettings() {
    const collapsedInput = document.getElementById("settings-sidebar-collapsed");
    if (!collapsedInput) {
        return;
    }
    collapsedInput.checked = getUserSettings().sidebarCollapsed;
    collapsedInput.addEventListener("change", () => {
        saveUserSettings({ sidebarCollapsed: collapsedInput.checked });
        document.getElementById("settings-toast")?.classList.remove("hidden");
        setTimeout(() => document.getElementById("settings-toast")?.classList.add("hidden"), 2000);
    });
}

async function initWorkspaceProfileSettings() {
    const card = document.getElementById("workspace-profile-card");
    const select = document.getElementById("settings-workspace-profile");
    const createInput = document.getElementById("settings-new-workspace-profile");
    const createBtn = document.getElementById("btn-create-workspace-profile");
    const deleteBtn = document.getElementById("btn-delete-workspace-profile");
    const deleteSelect = document.getElementById("settings-delete-workspace-profile");
    const fixedHint = document.getElementById("workspace-profile-fixed-hint");
    if (!card || !select) {
        return;
    }

    let data;
    try {
        data = await fetchWorkspaceProfiles();
    } catch (error) {
        card.insertAdjacentHTML("beforeend", `<p class="settings-field-hint settings-error">${error.message}</p>`);
        return;
    }

    const active = getActiveWorkspaceProfile();

    function renderProfiles() {
        select.innerHTML = (data.profiles || []).map((profile) => {
            const label = profile.label || formatWorkspaceProfileLabel(profile.name);
            const selected = profile.name === active ? " selected" : "";
            return `<option value="${profile.name}"${selected}>${label}</option>`;
        }).join("");

        const deletable = (data.profiles || []).filter(
            (profile) => profile.name !== "default" && profile.name !== active,
        );
        if (deleteSelect) {
            if (!deletable.length) {
                deleteSelect.innerHTML = '<option value="">No removable workspace</option>';
                deleteSelect.disabled = true;
            } else {
                deleteSelect.disabled = false;
                deleteSelect.innerHTML = deletable.map((profile) => {
                    const label = profile.label || formatWorkspaceProfileLabel(profile.name);
                    return `<option value="${profile.name}">${label}</option>`;
                }).join("");
            }
        }
        updateDeleteButton();
    }

    function updateDeleteButton() {
        if (!deleteBtn) {
            return;
        }
        const canDelete = Boolean(deleteSelect?.value);
        deleteBtn.disabled = !canDelete;
    }

    renderProfiles();

    if (data.fixedDataDir) {
        select.disabled = true;
        createInput?.setAttribute("disabled", "disabled");
        createBtn?.setAttribute("disabled", "disabled");
        deleteBtn?.setAttribute("disabled", "disabled");
        fixedHint?.classList.remove("hidden");
        return;
    }

    if (select.dataset.bound === "1") {
        return;
    }
    select.dataset.bound = "1";

    select.addEventListener("change", () => {
        const next = select.value || "default";
        if (next === getActiveWorkspaceProfile()) {
            return;
        }
        setActiveWorkspaceProfile(next);
        window.location.href = "/";
    });

    deleteSelect?.addEventListener("change", updateDeleteButton);

    createBtn?.addEventListener("click", async () => {
        const name = (createInput?.value || "").trim();
        if (!name) {
            return;
        }
        createBtn.disabled = true;
        try {
            const result = await createWorkspaceProfile(name);
            setActiveWorkspaceProfile(result.profile?.name || name);
            window.location.href = "/";
        } catch (error) {
            window.alert(error.message);
            createBtn.disabled = false;
        }
    });

    deleteBtn?.addEventListener("click", async () => {
        const name = deleteSelect?.value || "";
        if (!name) {
            return;
        }

        const label = formatWorkspaceProfileLabel(name);
        const confirmed = window.confirm(
            `Delete workspace "${label}" permanently?\n\nAll scopes, attachments, and data in this workspace will be removed. This cannot be undone.`,
        );
        if (!confirmed) {
            return;
        }

        deleteBtn.disabled = true;
        try {
            await deleteWorkspaceProfile(name);
            data = await fetchWorkspaceProfiles();
            renderProfiles();
        } catch (error) {
            window.alert(error.message || "Could not delete workspace.");
            updateDeleteButton();
        }
    });
}

function formatBackupSize(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024) {
        return `${size} B`;
    }
    if (size < 1024 * 1024) {
        return `${(size / 1024).toFixed(1)} KB`;
    }
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

const backupQuery = {
    page: 1,
    pageSize: 5,
    date: "",
};

function buildPaginationItems(current, total) {
    if (total <= 1) {
        return [];
    }
    if (total <= 7) {
        return Array.from({ length: total }, (_, index) => ({ type: "page", value: index + 1 }));
    }
    const items = [];
    const pushPage = (value) => items.push({ type: "page", value });
    const pushEllipsis = () => {
        if (items[items.length - 1]?.type !== "ellipsis") {
            items.push({ type: "ellipsis" });
        }
    };

    pushPage(1);
    if (current > 3) {
        pushEllipsis();
    }
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    for (let page = start; page <= end; page += 1) {
        pushPage(page);
    }
    if (current < total - 2) {
        pushEllipsis();
    }
    if (total > 1) {
        pushPage(total);
    }
    return items;
}

function renderBackupPagination(pagination) {
    const container = document.getElementById("backup-pagination");
    if (!container) {
        return;
    }
    const page = Number(pagination?.page) || 1;
    const totalPages = Number(pagination?.totalPages) || 0;
    const total = Number(pagination?.total) || 0;

    if (!total || totalPages <= 1) {
        container.classList.add("hidden");
        container.innerHTML = "";
        return;
    }

    container.classList.remove("hidden");
    const items = buildPaginationItems(page, totalPages);
    container.innerHTML = `
        <span class="backup-pagination-summary">${total} backup(s)</span>
        <div class="backup-pagination-pages">
            <button type="button" class="backup-page-btn" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""} aria-label="Previous page">‹</button>
            ${items.map((item) => {
                if (item.type === "ellipsis") {
                    return '<span class="backup-page-ellipsis" aria-hidden="true">…</span>';
                }
                const active = item.value === page ? " is-active" : "";
                return `<button type="button" class="backup-page-btn${active}" data-page="${item.value}" aria-label="Page ${item.value}" ${item.value === page ? 'aria-current="page"' : ""}>${item.value}</button>`;
            }).join("")}
            <button type="button" class="backup-page-btn" data-page="${page + 1}" ${page >= totalPages ? "disabled" : ""} aria-label="Next page">›</button>
        </div>`;

    container.querySelectorAll(".backup-page-btn[data-page]").forEach((button) => {
        button.addEventListener("click", () => {
            const nextPage = Number(button.dataset.page);
            if (!Number.isFinite(nextPage) || nextPage < 1 || nextPage === backupQuery.page) {
                return;
            }
            backupQuery.page = nextPage;
            renderBackupList();
        });
    });
}

async function renderBackupList() {
    const container = document.getElementById("backup-list");
    if (!container) {
        return;
    }
    try {
        const data = await fetchBackups({
            page: backupQuery.page,
            pageSize: backupQuery.pageSize,
            date: backupQuery.date,
        });
        const backups = data.backups || [];
        const pagination = data.pagination || {};
        backupQuery.page = pagination.page || backupQuery.page;

        if (!backups.length) {
            const emptyMessage = backupQuery.date
                ? "No backups for this date."
                : "No backups yet. They are created automatically when you save.";
            container.innerHTML = `<p class="settings-field-hint">${emptyMessage}</p>`;
            renderBackupPagination(pagination);
            return;
        }

        container.innerHTML = backups.map((item) => {
            const date = new Date(item.createdAt).toLocaleString();
            const size = formatBackupSize(item.size);
            return `
                <div class="backup-row">
                    <div class="backup-row-meta">
                        <strong>${item.filename}</strong>
                        <span>${date} · ${size}</span>
                    </div>
                    <a class="btn btn-ghost btn-xs" href="${backupDownloadUrl(item.filename)}" download>
                        <i class="icon-download"></i> Download
                    </a>
                </div>`;
        }).join("");
        renderBackupPagination(pagination);
    } catch (error) {
        container.innerHTML = `<p class="settings-field-hint">${error.message || "Could not load backups."}</p>`;
        renderBackupPagination({ total: 0, totalPages: 0 });
    }
}

async function initBackupSettings() {
    const createBtn = document.getElementById("btn-create-backup");
    const dateInput = document.getElementById("backup-date-filter");
    const clearDateBtn = document.getElementById("backup-date-clear");

    dateInput?.addEventListener("change", () => {
        backupQuery.date = dateInput.value || "";
        backupQuery.page = 1;
        renderBackupList();
    });

    clearDateBtn?.addEventListener("click", () => {
        backupQuery.date = "";
        backupQuery.page = 1;
        if (dateInput) {
            dateInput.value = "";
        }
        renderBackupList();
    });

    createBtn?.addEventListener("click", async () => {
        createBtn.disabled = true;
        try {
            await createBackup();
            backupQuery.page = 1;
            await renderBackupList();
        } catch (error) {
            window.alert(error.message || "Backup failed.");
        } finally {
            createBtn.disabled = false;
        }
    });
    await renderBackupList();
}

function setXrayStatus(message, isError = false) {
    const el = document.getElementById("xray-status");
    if (!el) {
        return;
    }
    el.textContent = message || "";
    el.classList.toggle("settings-error", Boolean(isError && message));
}

function setJiraStatus(message, isError = false) {
    const el = document.getElementById("jira-status");
    if (!el) {
        return;
    }
    el.textContent = message || "";
    el.classList.toggle("settings-error", Boolean(isError && message));
}

function syncXrayProviderFields() {
    const provider = document.getElementById("xray-provider")?.value || "cloud";
    document.getElementById("xray-cloud-fields")?.classList.toggle("hidden", provider !== "cloud");
    document.getElementById("xray-dc-fields")?.classList.toggle("hidden", provider !== "datacenter");
    const useJira = document.getElementById("xray-use-jira")?.checked !== false;
    document.getElementById("xray-dc-override")?.classList.toggle("hidden", provider !== "datacenter" || useJira);
}

function readXrayForm() {
    return {
        enabled: Boolean(document.getElementById("xray-enabled")?.checked),
        provider: document.getElementById("xray-provider")?.value || "cloud",
        projectKey: document.getElementById("xray-project-key")?.value || "",
        testPlanKey: document.getElementById("xray-test-plan-key")?.value || "",
        summaryPrefix: document.getElementById("xray-summary-prefix")?.value || "Synthetix",
        useJiraConnection: Boolean(document.getElementById("xray-use-jira")?.checked),
        cloudBaseUrl: document.getElementById("xray-cloud-base-url")?.value || "",
        clientId: document.getElementById("xray-client-id")?.value || "",
        clientSecret: document.getElementById("xray-client-secret")?.value || "",
        jiraBaseUrl: document.getElementById("xray-jira-base-url")?.value || "",
        authType: document.getElementById("xray-auth-type")?.value || "token",
        username: document.getElementById("xray-username")?.value || "",
        apiToken: document.getElementById("xray-api-token")?.value || "",
        verifySsl: Boolean(document.getElementById("xray-verify-ssl")?.checked),
    };
}

function fillXrayForm(config) {
    const setVal = (id, value) => {
        const el = document.getElementById(id);
        if (el) {
            el.value = value ?? "";
        }
    };
    const enabled = document.getElementById("xray-enabled");
    if (enabled) {
        enabled.checked = Boolean(config.enabled);
    }
    setVal("xray-provider", config.provider || "cloud");
    setVal("xray-project-key", config.projectKey || "");
    setVal("xray-test-plan-key", config.testPlanKey || "");
    setVal("xray-summary-prefix", config.summaryPrefix || "Synthetix");
    setVal("xray-cloud-base-url", config.cloudBaseUrl || "https://xray.cloud.getxray.app/api/v2");
    setVal("xray-client-id", config.clientId || "");
    setVal("xray-client-secret", "");
    setVal("xray-jira-base-url", config.jiraBaseUrl || "");
    setVal("xray-auth-type", config.authType || "token");
    setVal("xray-username", config.username || "");
    setVal("xray-api-token", "");
    const useJira = document.getElementById("xray-use-jira");
    if (useJira) {
        useJira.checked = config.useJiraConnection !== false;
    }
    const verify = document.getElementById("xray-verify-ssl");
    if (verify) {
        verify.checked = config.verifySsl !== false;
    }
    syncXrayProviderFields();
}

function readJiraForm() {
    return {
        enabled: Boolean(document.getElementById("jira-enabled")?.checked),
        provider: document.getElementById("jira-provider")?.value || "cloud",
        baseUrl: document.getElementById("jira-base-url")?.value || "",
        projectKey: document.getElementById("jira-project-key")?.value || "",
        authType: document.getElementById("jira-auth-type")?.value || "basic",
        username: document.getElementById("jira-username")?.value || "",
        apiToken: document.getElementById("jira-api-token")?.value || "",
        verifySsl: Boolean(document.getElementById("jira-verify-ssl")?.checked),
    };
}

function fillJiraForm(config) {
    const setVal = (id, value) => {
        const el = document.getElementById(id);
        if (el) {
            el.value = value ?? "";
        }
    };
    const enabled = document.getElementById("jira-enabled");
    if (enabled) {
        enabled.checked = Boolean(config.enabled);
    }
    setVal("jira-provider", config.provider || "cloud");
    setVal("jira-base-url", config.baseUrl || "");
    setVal("jira-project-key", config.projectKey || "");
    setVal("jira-auth-type", config.authType || "basic");
    setVal("jira-username", config.username || "");
    setVal("jira-api-token", "");
    const verify = document.getElementById("jira-verify-ssl");
    if (verify) {
        verify.checked = config.verifySsl !== false;
    }
}

async function initJiraSettings() {
    const card = document.getElementById("jira-card");
    if (!card) {
        return;
    }

    try {
        const config = await fetchJiraConfig();
        fillJiraForm(config);
        setJiraStatus(
            config.enabled
                ? `Loaded (${config.provider || "cloud"} · ${config.baseUrl || "no URL"})`
                : "Loaded — integration disabled.",
        );
    } catch (error) {
        setJiraStatus(error.message || "Could not load Jira settings.", true);
    }

    document.getElementById("btn-jira-save")?.addEventListener("click", async () => {
        const btn = document.getElementById("btn-jira-save");
        if (btn) {
            btn.disabled = true;
        }
        try {
            const result = await saveJiraConfig(readJiraForm());
            fillJiraForm(result.config || result);
            setJiraStatus("Jira settings saved.");
            document.getElementById("settings-toast")?.classList.remove("hidden");
            setTimeout(() => document.getElementById("settings-toast")?.classList.add("hidden"), 2000);
        } catch (error) {
            setJiraStatus(error.message || "Save failed.", true);
        } finally {
            if (btn) {
                btn.disabled = false;
            }
        }
    });

    document.getElementById("btn-jira-test")?.addEventListener("click", async () => {
        const btn = document.getElementById("btn-jira-test");
        if (btn) {
            btn.disabled = true;
        }
        setJiraStatus("Testing connection…");
        try {
            await saveJiraConfig(readJiraForm());
            const result = await testJiraConnection();
            setJiraStatus(result.message || "Connection OK.");
        } catch (error) {
            setJiraStatus(error.message || "Connection failed.", true);
        } finally {
            if (btn) {
                btn.disabled = false;
            }
        }
    });

    document.getElementById("btn-jira-lookup")?.addEventListener("click", async () => {
        const key = document.getElementById("jira-lookup-key")?.value?.trim();
        if (!key) {
            setJiraStatus("Enter an issue key (e.g. QA-12).", true);
            return;
        }
        setJiraStatus(`Looking up ${key}…`);
        try {
            const result = await lookupJiraIssue(key);
            const issue = result.issue || {};
            const link = issue.browseUrl
                ? ` — <a href="${issue.browseUrl}" target="_blank" rel="noopener">${issue.key}</a>`
                : "";
            const el = document.getElementById("jira-status");
            if (el) {
                el.classList.remove("settings-error");
                el.innerHTML = `${issue.key}: ${issue.summary || "(no summary)"} (${issue.status || "—"}${issue.issueType ? ` · ${issue.issueType}` : ""})${link}`;
            }
        } catch (error) {
            setJiraStatus(error.message || "Lookup failed.", true);
        }
    });
}

async function initXraySettings() {
    const card = document.getElementById("xray-card");
    if (!card) {
        return;
    }

    document.getElementById("xray-provider")?.addEventListener("change", syncXrayProviderFields);
    document.getElementById("xray-use-jira")?.addEventListener("change", syncXrayProviderFields);

    try {
        const config = await fetchXrayConfig();
        fillXrayForm(config);
        setXrayStatus(
            config.enabled
                ? `Loaded (${config.provider || "cloud"} · project ${config.projectKey || "—"})`
                : "Loaded — integration disabled.",
        );
    } catch (error) {
        setXrayStatus(error.message || "Could not load Xray settings.", true);
    }

    document.getElementById("btn-xray-save")?.addEventListener("click", async () => {
        const btn = document.getElementById("btn-xray-save");
        if (btn) {
            btn.disabled = true;
        }
        try {
            const result = await saveXrayConfig(readXrayForm());
            fillXrayForm(result.config || result);
            setXrayStatus("Xray settings saved.");
            document.getElementById("settings-toast")?.classList.remove("hidden");
            setTimeout(() => document.getElementById("settings-toast")?.classList.add("hidden"), 2000);
        } catch (error) {
            setXrayStatus(error.message || "Save failed.", true);
        } finally {
            if (btn) {
                btn.disabled = false;
            }
        }
    });

    document.getElementById("btn-xray-test")?.addEventListener("click", async () => {
        const btn = document.getElementById("btn-xray-test");
        if (btn) {
            btn.disabled = true;
        }
        setXrayStatus("Testing connection…");
        try {
            await saveXrayConfig(readXrayForm());
            const result = await testXrayConnection();
            setXrayStatus(result.message || "Connection OK.");
        } catch (error) {
            setXrayStatus(error.message || "Connection failed.", true);
        } finally {
            if (btn) {
                btn.disabled = false;
            }
        }
    });
}

function initSettingsSections() {
    const navItems = [...document.querySelectorAll("[data-settings-section]")];
    const panels = [...document.querySelectorAll("[data-settings-panel]")];
    if (!navItems.length || !panels.length) {
        return;
    }

    function showSection(id) {
        navItems.forEach((item) => {
            item.classList.toggle("active", item.dataset.settingsSection === id);
        });
        panels.forEach((panel) => {
            panel.classList.toggle("hidden", panel.dataset.settingsPanel !== id);
        });
        try {
            localStorage.setItem("qa-settings-section", id);
        } catch (_) {
            /* ignore */
        }
        if (id === "integrations") {
            document.getElementById("integration-jira")?.setAttribute("open", "");
        }
    }

    navItems.forEach((item) => {
        item.addEventListener("click", () => showSection(item.dataset.settingsSection));
    });

    let initial = "general";
    try {
        const stored = localStorage.getItem("qa-settings-section");
        if (stored && navItems.some((item) => item.dataset.settingsSection === stored)) {
            initial = stored;
        }
    } catch (_) {
        /* ignore */
    }
    const hash = (window.location.hash || "").replace(/^#/, "");
    if (hash && navItems.some((item) => item.dataset.settingsSection === hash)) {
        initial = hash;
    }
    showSection(initial);
}

function initLanguageSettings() {
    const select = document.getElementById("settings-locale");
    if (!select) {
        return;
    }
    select.innerHTML = getSupportedLocales().map((locale) => (
        `<option value="${locale.code}">${locale.native}</option>`
    )).join("");
    select.value = getUserSettings().locale || "en";
    select.addEventListener("change", async () => {
        await setLocale(select.value);
        saveUserSettings({ locale: select.value });
        applyI18nToDocument();
        initDependencySelect();
        renderThemePicker();
        document.title = t("settings.pageTitle");
    });
}

async function bootstrapSettingsPage() {
    await initI18n(getUserSettings().locale);
    document.title = t("settings.pageTitle");
    applyI18nToDocument();
    initLanguageSettings();
    initTheme();
    bindThemeToggle();
    renderThemePicker();
    initDependencySelect();
    initUserSettingsForm();
    bindUserSettingsForm();
    bindLayoutSettings();
    initWorkspaceProfileSettings();
    initBackupSettings();
    initJiraSettings();
    initXraySettings();
    initSettingsSections();
    window.addEventListener("localechange", () => {
        applyI18nToDocument();
        initDependencySelect();
        renderThemePicker();
        document.title = t("settings.pageTitle");
    });
}

bootstrapSettingsPage().catch((error) => {
    console.error(error);
});
