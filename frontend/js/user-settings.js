import { t } from "./i18n.js";

const STORAGE_KEY = "qa-user-settings";

const DEFAULTS = {
    displayName: "",
    autoSave: true,
    confirmBeforeLeave: true,
    sidebarCollapsed: false,
    locale: "en",
    defaultDependency: "required",
    nodeEditorMode: "sidebar",
    defaultPanelTab: "read",
    defaultNodeType: "feature",
    graphAnimations: true,
    compactEditor: false,
    showCanvasGrid: false,
};

let cache = null;

function readRaw() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {
        return {};
    }
}

export function getUserSettings() {
    if (!cache) {
        cache = { ...DEFAULTS, ...readRaw() };
    }
    return { ...cache };
}

export function saveUserSettings(partial) {
    cache = { ...getUserSettings(), ...partial };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
    window.dispatchEvent(new CustomEvent("usersettingschange", { detail: getUserSettings() }));
    return cache;
}

export function applyEditorPreferences(settings = getUserSettings()) {
    document.body.classList.toggle("editor-compact", Boolean(settings.compactEditor));
    document.getElementById("network")?.classList.toggle("canvas-grid", Boolean(settings.showCanvasGrid));
}

export function applySidebarCollapsed(collapsed) {
    document.body.classList.toggle("sidebar-collapsed", collapsed);
    const sidebar = document.getElementById("sidebar");
    if (sidebar) {
        sidebar.classList.toggle("collapsed", collapsed);
    }
    const toggle = document.getElementById("btn-sidebar-toggle");
    if (toggle) {
        const label = collapsed ? t("sidebar.expandSidebar") : t("sidebar.collapseSidebar");
        toggle.title = label;
        toggle.setAttribute("aria-label", label);
        toggle.dataset.tooltip = label;
    }
}

export function initUserSettingsForm() {
    const settings = getUserSettings();
    applySidebarCollapsed(settings.sidebarCollapsed);

    const nameInput = document.getElementById("settings-display-name");
    const autoSaveInput = document.getElementById("settings-auto-save");
    const confirmInput = document.getElementById("settings-confirm-leave");
    const dependencyInput = document.getElementById("settings-default-dependency");
    const nodeEditorModeInput = document.getElementById("settings-node-editor-mode");
    const defaultPanelTabInput = document.getElementById("settings-default-panel-tab");
    const defaultNodeTypeInput = document.getElementById("settings-default-node-type");
    const graphAnimationsInput = document.getElementById("settings-graph-animations");
    const compactEditorInput = document.getElementById("settings-compact-editor");
    const showCanvasGridInput = document.getElementById("settings-canvas-grid");

    if (nameInput) {
        nameInput.value = settings.displayName;
    }
    if (autoSaveInput) {
        autoSaveInput.checked = settings.autoSave;
    }
    if (confirmInput) {
        confirmInput.checked = settings.confirmBeforeLeave;
    }
    if (dependencyInput && dependencyInput.options.length > 0) {
        dependencyInput.value = settings.defaultDependency;
    }
    if (nodeEditorModeInput) {
        nodeEditorModeInput.value = settings.nodeEditorMode === "popup" ? "popup" : "sidebar";
    }
    if (defaultPanelTabInput) {
        defaultPanelTabInput.value = settings.defaultPanelTab === "edit" ? "edit" : "read";
    }
    if (defaultNodeTypeInput) {
        defaultNodeTypeInput.value = settings.defaultNodeType || "feature";
    }
    if (graphAnimationsInput) {
        graphAnimationsInput.checked = settings.graphAnimations !== false;
    }
    if (compactEditorInput) {
        compactEditorInput.checked = Boolean(settings.compactEditor);
    }
    if (showCanvasGridInput) {
        showCanvasGridInput.checked = Boolean(settings.showCanvasGrid);
    }

    applyEditorPreferences(settings);
}

export function bindUserSettingsForm(handlers = {}) {
    const nameInput = document.getElementById("settings-display-name");
    const autoSaveInput = document.getElementById("settings-auto-save");
    const confirmInput = document.getElementById("settings-confirm-leave");
    const dependencyInput = document.getElementById("settings-default-dependency");
    const nodeEditorModeInput = document.getElementById("settings-node-editor-mode");
    const defaultPanelTabInput = document.getElementById("settings-default-panel-tab");
    const defaultNodeTypeInput = document.getElementById("settings-default-node-type");
    const graphAnimationsInput = document.getElementById("settings-graph-animations");
    const compactEditorInput = document.getElementById("settings-compact-editor");
    const showCanvasGridInput = document.getElementById("settings-canvas-grid");

    nameInput?.addEventListener("change", () => {
        saveUserSettings({ displayName: nameInput.value.trim() });
        toastSettingsSaved();
    });

    autoSaveInput?.addEventListener("change", () => {
        saveUserSettings({ autoSave: autoSaveInput.checked });
        handlers.onAutoSaveChange?.(autoSaveInput.checked);
        toastSettingsSaved();
    });

    confirmInput?.addEventListener("change", () => {
        saveUserSettings({ confirmBeforeLeave: confirmInput.checked });
        toastSettingsSaved();
    });

    dependencyInput?.addEventListener("change", () => {
        saveUserSettings({ defaultDependency: dependencyInput.value });
        handlers.onDefaultDependencyChange?.(dependencyInput.value);
        toastSettingsSaved();
    });

    nodeEditorModeInput?.addEventListener("change", () => {
        const nodeEditorMode = nodeEditorModeInput.value === "popup" ? "popup" : "sidebar";
        saveUserSettings({ nodeEditorMode });
        handlers.onNodeEditorModeChange?.(nodeEditorMode);
        toastSettingsSaved();
    });

    defaultPanelTabInput?.addEventListener("change", () => {
        const defaultPanelTab = defaultPanelTabInput.value === "edit" ? "edit" : "read";
        saveUserSettings({ defaultPanelTab });
        toastSettingsSaved();
    });

    defaultNodeTypeInput?.addEventListener("change", () => {
        saveUserSettings({ defaultNodeType: defaultNodeTypeInput.value || "feature" });
        toastSettingsSaved();
    });

    graphAnimationsInput?.addEventListener("change", () => {
        saveUserSettings({ graphAnimations: graphAnimationsInput.checked });
        toastSettingsSaved();
    });

    compactEditorInput?.addEventListener("change", () => {
        saveUserSettings({ compactEditor: compactEditorInput.checked });
        applyEditorPreferences({ ...getUserSettings(), compactEditor: compactEditorInput.checked });
        toastSettingsSaved();
    });

    showCanvasGridInput?.addEventListener("change", () => {
        saveUserSettings({ showCanvasGrid: showCanvasGridInput.checked });
        applyEditorPreferences({ ...getUserSettings(), showCanvasGrid: showCanvasGridInput.checked });
        toastSettingsSaved();
    });
}

export function bindSidebarToggle() {
    const expandSidebar = () => {
        saveUserSettings({ sidebarCollapsed: false });
        applySidebarCollapsed(false);
    };

    document.getElementById("btn-sidebar-toggle")?.addEventListener("click", () => {
        const next = !getUserSettings().sidebarCollapsed;
        saveUserSettings({ sidebarCollapsed: next });
        applySidebarCollapsed(next);
    });

    document.getElementById("btn-sidebar-scopes")?.addEventListener("click", expandSidebar);
}

export function ensureSidebarExpanded() {
    if (getUserSettings().sidebarCollapsed) {
        saveUserSettings({ sidebarCollapsed: false });
        applySidebarCollapsed(false);
    }
}

function toastSettingsSaved() {
    const toastEl = document.getElementById("settings-toast");
    if (toastEl) {
        toastEl.classList.remove("hidden");
        setTimeout(() => toastEl.classList.add("hidden"), 2000);
    }
}
