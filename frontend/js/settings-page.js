import { createWorkspaceProfile, deleteWorkspaceProfile, fetchWorkspaceProfiles, fetchBackups, createBackup, backupDownloadUrl } from "./api.js";
import { buildDependencyOptionsHtml } from "./edge-meta.js";
import {
    formatWorkspaceProfileLabel,
    getActiveWorkspaceProfile,
    setActiveWorkspaceProfile,
} from "./profile-store.js";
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

async function renderBackupList() {
    const container = document.getElementById("backup-list");
    if (!container) {
        return;
    }
    try {
        const data = await fetchBackups();
        const backups = data.backups || [];
        if (!backups.length) {
            container.innerHTML = '<p class="settings-field-hint">No backups yet. They are created automatically when you save.</p>';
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
    } catch (error) {
        container.innerHTML = `<p class="settings-field-hint">${error.message || "Could not load backups."}</p>`;
    }
}

async function initBackupSettings() {
    const createBtn = document.getElementById("btn-create-backup");
    createBtn?.addEventListener("click", async () => {
        createBtn.disabled = true;
        try {
            await createBackup();
            await renderBackupList();
        } catch (error) {
            window.alert(error.message || "Backup failed.");
        } finally {
            createBtn.disabled = false;
        }
    });
    await renderBackupList();
}

initTheme();
bindThemeToggle();
renderThemePicker();
initDependencySelect();
initUserSettingsForm();
bindUserSettingsForm();
bindLayoutSettings();
initWorkspaceProfileSettings();
initBackupSettings();
