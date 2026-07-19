import { fetchProfileScopes, fetchWorkspaceProfiles, previewWorkspaceMerge, withApiHeaders } from "./api.js";

const EXPORT_DEFAULTS = {
    includeOverview: true,
    includeModules: true,
    includeSteps: true,
    includeTestData: true,
    includeDependencies: true,
    includeTags: true,
    includeNotes: true,
};

let exportProjects = [];
let exportBusy = false;
let activeExportTab = "export";

function getOverlay() {
    return document.getElementById("export-overlay");
}

function renderScopeList(projects, activeName = "", listId = "export-scope-list", inputName = "export-scope") {
    const listEl = document.getElementById(listId);
    if (!listEl) {
        return;
    }

    if (!projects.length) {
        listEl.innerHTML = `
            <div class="export-empty">
                <i class="icon-inbox"></i>
                <p>No test scopes available.</p>
            </div>`;
        return;
    }

    listEl.innerHTML = projects.map((project) => {
        const checked = project.name === activeName ? "checked" : "";
        const meta = `${project.nodeCount || 0} nodes · ${project.edgeCount || 0} links`;
        return `
            <label class="export-scope-item">
                <input type="checkbox" name="${inputName}" value="${project.name}" ${checked}>
                <span class="export-scope-item-body">
                    <span class="export-scope-name">${project.name}</span>
                    <span class="export-scope-meta">${meta}</span>
                </span>
            </label>`;
    }).join("");
}

function renderAllScopeLists(projects, activeName = "") {
    renderScopeList(projects, activeName, "export-scope-list", "export-scope");
    renderScopeList(projects, activeName, "bundle-scope-list", "bundle-scope");
}

function renderOptionCheckboxes() {
    const root = document.getElementById("export-options");
    if (!root) {
        return;
    }

    const options = [
        { key: "includeOverview", label: "Overview map", hint: "Test modules and inter-module dependencies" },
        { key: "includeModules", label: "Test modules", hint: "Each module as its own section in the sheet" },
        { key: "includeSteps", label: "Test steps", hint: "Step name, type, tags, and notes" },
        { key: "includeTestData", label: "Test data sheets", hint: "Sections and field values per step" },
        { key: "includeDependencies", label: "Step dependencies", hint: "Blocking, parallel, conditional links" },
        { key: "includeTags", label: "Tags", hint: "Include tag columns" },
        { key: "includeNotes", label: "Notes", hint: "Include notes columns" },
    ];

    root.innerHTML = options.map((option) => `
        <label class="export-option-item">
            <input type="checkbox" name="export-option" data-option="${option.key}" checked>
            <span class="export-option-body">
                <span class="export-option-label">${option.label}</span>
                <span class="export-option-hint">${option.hint}</span>
            </span>
        </label>`).join("");
}

function getSelectedScopes(scopeList = null) {
    const tab = scopeList === "bundle" ? "bundle" : activeExportTab;
    const panel = document.querySelector(`[data-export-panel="${tab}"]`);
    const root = panel || document;
    const selector = scopeList === "bundle"
        ? 'input[name="bundle-scope"]:checked'
        : scopeList === "merge"
            ? 'input[name="merge-scope"]:checked'
            : 'input[name="export-scope"]:checked';
    return [...root.querySelectorAll(selector)]
        .map((input) => input.value);
}

function getSelectedOptions() {
    const options = { ...EXPORT_DEFAULTS };
    document.querySelectorAll("[data-option]").forEach((input) => {
        options[input.dataset.option] = input.checked;
    });
    return options;
}

function setAllScopes(checked) {
    document.querySelectorAll('input[name="export-scope"]').forEach((input) => {
        input.checked = checked;
    });
}

function syncScopeSelections(fromTab, toTab) {
    const fromPanel = document.querySelector(`[data-export-panel="${fromTab}"]`);
    const toPanel = document.querySelector(`[data-export-panel="${toTab}"]`);
    if (!fromPanel || !toPanel) {
        return;
    }

    const fromInputs = [...fromPanel.querySelectorAll('input[name="export-scope"]')];
    const toInputs = [...toPanel.querySelectorAll('input[name="export-scope"]')];
    fromInputs.forEach((input, index) => {
        if (toInputs[index]) {
            toInputs[index].checked = input.checked;
        }
    });
}

function setTab(tab) {
    if (activeExportTab !== tab) {
        syncScopeSelections(activeExportTab, tab);
    }
    activeExportTab = tab;

    document.querySelectorAll("[data-export-tab]").forEach((button) => {
        button.classList.toggle("active", button.dataset.exportTab === tab);
    });
    document.querySelectorAll("[data-export-panel]").forEach((panel) => {
        panel.classList.toggle("hidden", panel.dataset.exportPanel !== tab);
    });
    document.querySelector("[data-action-export]")?.classList.toggle("hidden", tab !== "export");
}

function setBusy(busy) {
    exportBusy = busy;
    const btn = document.getElementById("export-run");
    if (!btn) {
        return;
    }
    btn.disabled = busy;
    btn.innerHTML = busy
        ? '<i class="icon-loader"></i><span>Exporting…</span>'
        : '<i class="icon-download"></i><span>Export Excel</span>';
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

function parseFilename(contentDisposition, fallback = "data_game_export.xlsx") {
    if (!contentDisposition) {
        return fallback;
    }
    const match = /filename="([^"]+)"/i.exec(contentDisposition);
    return match?.[1] || fallback;
}

export function openExportModal({ projects = [], activeName = "", tab = "export" } = {}) {
    exportProjects = projects;
    const overlay = getOverlay();
    if (!overlay) {
        return;
    }

    overlay.dataset.activeScope = activeName || "";
    renderAllScopeLists(projects, activeName);
    renderOptionCheckboxes();
    populateMergeWorkspaceOptions();
    const initialTab = ["export", "bundle"].includes(tab) ? tab : "export";
    setTab(initialTab);
    overlay.classList.remove("hidden");
}

async function populateMergeWorkspaceOptions() {
    const select = document.getElementById("merge-source-profile");
    if (!select) {
        return;
    }

    try {
        const data = await fetchWorkspaceProfiles();
        const active = data.active || "default";
        const profiles = (data.profiles || []).filter((profile) => profile.name !== active);
        select.innerHTML = [
            '<option value="">Select workspace…</option>',
            ...profiles.map((profile) => {
                const label = profile.label || profile.name;
                return `<option value="${profile.name}">${label}</option>`;
            }),
        ].join("");
        const list = document.getElementById("merge-scope-list");
        if (list) {
            list.innerHTML = "";
            list.classList.add("hidden");
        }
    } catch {
        select.innerHTML = '<option value="">Could not load workspaces</option>';
    }
}

async function loadMergeScopeList(profileName) {
    const list = document.getElementById("merge-scope-list");
    if (!profileName || !list) {
        return;
    }
    try {
        const projects = await fetchProfileScopes(profileName);
        renderScopeList(projects, "", "merge-scope-list", "merge-scope");
    } catch (error) {
        list.innerHTML = `<p class="export-empty">${error.message || "Could not load scopes."}</p>`;
    }
}

export function closeExportModal() {
    getOverlay()?.classList.add("hidden");
    setBusy(false);
}

function getBundleExportAll() {
    return document.getElementById("bundle-export-all")?.checked !== false;
}

export function bindExportModal({ onExport, onBundleExport, onBundleImport, onWorkspaceMerge, toast }) {
    const overlay = getOverlay();
    if (!overlay) {
        return;
    }

    renderOptionCheckboxes();

    document.getElementById("export-close")?.addEventListener("click", closeExportModal);
    document.getElementById("export-cancel")?.addEventListener("click", closeExportModal);

    overlay.addEventListener("click", (event) => {
        if (event.target === overlay && !exportBusy) {
            closeExportModal();
        }
    });

    document.getElementById("export-select-all")?.addEventListener("click", () => setAllScopes(true));
    document.getElementById("export-select-none")?.addEventListener("click", () => setAllScopes(false));
    document.getElementById("export-select-current")?.addEventListener("click", () => {
        setAllScopes(false);
        const current = overlay.dataset.activeScope;
        if (!current) {
            return;
        }
        document.querySelectorAll(`input[name="export-scope"][value="${CSS.escape(current)}"]`).forEach((input) => {
            input.checked = true;
        });
    });

    document.querySelectorAll("[data-export-tab]").forEach((button) => {
        button.addEventListener("click", () => setTab(button.dataset.exportTab));
    });

    document.getElementById("export-run")?.addEventListener("click", async () => {
        if (exportBusy) {
            return;
        }

        const scopes = getSelectedScopes();
        if (!scopes.length) {
            toast?.("Select at least one test scope.", "warning");
            return;
        }

        const options = getSelectedOptions();
        if (!options.includeModules && !options.includeOverview) {
            toast?.("Enable at least Overview or Test modules.", "warning");
            return;
        }

        setBusy(true);
        try {
            await onExport?.({ scopes, options });
            closeExportModal();
            toast?.(`Exported ${scopes.length} test scope(s) to Excel.`, "success");
        } catch (error) {
            toast?.(error.message || "Export failed.", "error");
        } finally {
            setBusy(false);
        }
    });

    document.getElementById("bundle-export-all")?.addEventListener("change", (event) => {
        const list = document.getElementById("bundle-scope-list");
        if (list) {
            list.classList.toggle("hidden", event.target.checked);
        }
    });

    document.getElementById("bundle-export-run")?.addEventListener("click", async () => {
        if (exportBusy) {
            return;
        }

        const exportAll = getBundleExportAll();
        const scopes = exportAll ? null : getSelectedScopes("bundle");
        if (!exportAll && !scopes.length) {
            toast?.("Select at least one test scope, or enable Export all scopes.", "warning");
            return;
        }

        const btn = document.getElementById("bundle-export-run");
        if (btn) {
            btn.disabled = true;
        }
        try {
            await onBundleExport?.({ scopes });
            closeExportModal();
            toast?.("Team bundle exported.", "success");
        } catch (error) {
            toast?.(error.message || "Team bundle export failed.", "error");
        } finally {
            if (btn) {
                btn.disabled = false;
            }
        }
    });

    const bundleImportInput = document.getElementById("bundle-import-file");
    bundleImportInput?.addEventListener("change", async () => {
        const file = bundleImportInput.files?.[0];
        if (!file) {
            return;
        }
        try {
            await onBundleImport?.(file);
            closeExportModal();
            bundleImportInput.value = "";
            document.getElementById("bundle-import-file-label").textContent = "Choose team bundle (.zip)";
        } catch (error) {
            toast?.(error.message || "Bundle preview failed.", "error");
            bundleImportInput.value = "";
        }
    });

    document.getElementById("merge-all-scopes")?.addEventListener("change", (event) => {
        const list = document.getElementById("merge-scope-list");
        if (list) {
            list.classList.toggle("hidden", event.target.checked);
        }
    });

    document.getElementById("merge-source-profile")?.addEventListener("change", async (event) => {
        const profileName = event.target.value;
        const mergeAll = document.getElementById("merge-all-scopes")?.checked !== false;
        if (!profileName) {
            return;
        }
        if (!mergeAll) {
            await loadMergeScopeList(profileName);
            document.getElementById("merge-scope-list")?.classList.remove("hidden");
        }
    });

    document.getElementById("merge-workspace-run")?.addEventListener("click", async () => {
        if (exportBusy) {
            return;
        }

        const sourceProfile = document.getElementById("merge-source-profile")?.value || "";
        if (!sourceProfile) {
            toast?.("Select a source workspace.", "warning");
            return;
        }

        const mergeAll = document.getElementById("merge-all-scopes")?.checked !== false;
        const scopes = mergeAll ? null : getSelectedScopes("merge");
        if (!mergeAll && !scopes.length) {
            toast?.("Select at least one scope, or enable all scopes from source.", "warning");
            return;
        }

        const btn = document.getElementById("merge-workspace-run");
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="icon-loader"></i><span>Comparing…</span>';
        }
        try {
            const preview = await previewWorkspaceMerge({ sourceProfile, scopes });
            await onWorkspaceMerge?.(preview);
            closeExportModal();
        } catch (error) {
            toast?.(error.message || "Workspace merge preview failed.", "error");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="icon-git-compare"></i> Compare and review merge';
            }
        }
    });
}

export async function downloadExcelExport({ scopes, options }) {
    const response = await fetch("/api/export/excel", withApiHeaders({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scopes, options }),
    }));

    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || `Export failed (${response.status})`);
    }

    const blob = await response.blob();
    const filename = parseFilename(response.headers.get("Content-Disposition"));
    downloadBlob(blob, filename);
}

export async function downloadTeamBundleExport({ scopes = null } = {}) {
    const response = await fetch("/api/export/bundle", withApiHeaders({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scopes }),
    }));

    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || `Team bundle export failed (${response.status})`);
    }

    const blob = await response.blob();
    const filename = parseFilename(response.headers.get("Content-Disposition"), "data_game_team_bundle.zip");
    downloadBlob(blob, filename);
}

export function setExportModalActiveScope(name) {
    const overlay = getOverlay();
    if (overlay) {
        overlay.dataset.activeScope = name || "";
    }
}
