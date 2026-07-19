import {
    buildDependencyOptionsHtml,
    buildDependencyPillsHtml,
    getDependencyMeta,
    resolveDependency,
} from "./edge-meta.js";
import {
    deleteProject,
    fetchProject,
    fetchProjects,
    fetchScopeLayout,
    renameProject,
    saveProject,
    saveProjectKeepalive,
    saveScopeLayout,
    lookupJiraIssue,
    syncJiraIssue,
    fetchJiraConfig,
    fetchXrayConfig,
    syncXrayModule,
} from "./api.js";
import {
    formatWorkspaceProfileLabel,
    getActiveWorkspaceProfile,
    isVerifiedEditUnlocked,
    setVerifiedEditUnlocked,
} from "./profile-store.js";
import {
    cloneScopePayload,
    duplicateModuleInPayload,
    duplicateNodesInGraphWithLinks,
} from "./clone-utils.js";
import { buildGraphClipboard, pasteGraphClipboard } from "./graph-clipboard.js";
import { loadGraphClipboard, saveGraphClipboard } from "./graph-clipboard-store.js";
import { HistoryManager } from "./history-manager.js";
import {
    bindExportModal,
    downloadExcelExport,
    downloadTeamBundleExport,
    openExportModal,
    setExportModalActiveScope,
} from "./export-modal.js";
import { bindBundleReview, openBundleReview, uploadBundleForReview } from "./bundle-import.js";
import {
    getModuleOptions,
    isSynthesizedEdge,
    parseSynthEdgeId,
} from "./cross-module-links.js";
import { countOverviewModuleEdges, enhanceOverviewEdges } from "./overview-edges.js";
import { FieldEditor, FIELD_TYPES, normalizeSections } from "./field-editor.js";
import { DEFAULT_GROUP_COLOR, GROUP_COLOR_PRESETS } from "./graph-groups.js";
import { GraphManager, resolveNodeType, snapLayoutCoord } from "./graph.js";
import { ProjectStore } from "./project-store.js";
import { renderNodeReader, renderEditableStepOrderList } from "./node-reader.js";
import { TagInput } from "./tags.js";
import { readViewerVisibility, setViewerLockButton } from "./viewer-visibility.js";
import {
    closeModal,
    hideNodePanel,
    openModal,
    resetEmptyPanel,
    setDirtyIndicator,
    setEdgeModeActive,
    setGraphEmptyVisible,
    setPanelTab,
    setProjectActionsVisible,
    setStatus,
    setToolbarEnabled,
    showEdgePanel,
    showNodePanel,
    showMultiSelectPanel,
    showUnsavedDialog,
    showConfirmDialog,
    showDeleteChoiceDialog,
    showGroupDialog,
    showPromptDialog,
    showSelectDialog,
    resetWorkspaceUi,
    scheduleAppLoadingSplash,
    hideAppLoadingSplash,
    toast,
} from "./ui.js";

import { bindThemeToggle, initTheme } from "./theme.js";
import {
    applyNodeEditorMode,
    bindNodeEditorPopupClose,
    isNodeEditorPopupMode,
    syncNodeEditorPopupVisible,
} from "./node-editor-layout.js";
import {
    applySidebarCollapsed,
    bindSidebarToggle,
    applyEditorPreferences,
    ensureSidebarExpanded,
    getUserSettings,
} from "./user-settings.js";
import { formatSearchResult, searchScope } from "./scope-search.js";
import { buildScopeFromTemplate } from "./scope-templates.js";
import {
    addChangelogEntry,
    isScopeComplete,
    normalizeScopeStatus,
    recordScopeActivity,
    refreshChangelogListElement,
    removeChangelogEntry,
    SCOPE_STATUS,
    SCOPE_STATUS_META,
    renderScopeStatusBadgeHtml,
    renderScopeStatusIconHtml,
    scopeStatusLabel,
    updateScopeCiUrl,
    updateScopeDescription,
    updateScopeRelease,
    updateScopeStatus,
} from "./scope-changelog.js";
import { buildNodeOrderFromNodes, getStepPosition, orderModuleSteps, orderOverviewModules } from "./step-order.js";
import { sanitizeGraphEdges } from "./edge-dedup.js";
import {
    addScopeToLayout,
    createEmptyLayout,
    createFolderInLayout,
    deleteFolderFromLayout,
    layoutHasFolders,
    normalizeScopeLayout,
    removeScopeFromLayout,
    renameFolderInLayout,
    renameScopeInLayout,
} from "./scope-layout.js";
import { bindScopeListInteractions, renderScopeListTree } from "./scope-list.js";
import { applyI18nToDocument, initI18n, t } from "./i18n.js";

const graph = new GraphManager("network");
const store = new ProjectStore();
const history = new HistoryManager();

let currentProjectName = null;
let currentProjectDescription = "";
let addEdgeMode = false;
let dirty = false;
let applyTimer = null;
let graphClipboard = null;
let saveTimer = null;
let layoutSaveTimer = null;
let saveInFlight = false;
let saveChain = Promise.resolve();
let saveGeneration = 0;
let reviveNextSave = false;
let formNodeId = null;
let lastDeselectedNodeId = null;
let historyCapturedForEdit = false;
let formBaseline = null;
/** True while the Edit panel has changes not yet saved to disk. */
let editorDirty = false;
let popupManuallyClosed = false;
let scopeLayout = createEmptyLayout();
let integrationFlags = { jira: false, xray: false };
let selectedSyncKind = "story";

const SYNC_KIND_HINTS = {
    story: "Story: full module/step details in the Jira description.",
    test: "Test: one Xray Manual Test for the module — steps + data inside.",
    bug: "Bug: pick which step fails, then publish a Jira Bug.",
};

const ui = {
    projectList: document.getElementById("project-list"),
    currentProjectTitle: document.getElementById("current-project-title"),
    currentProjectVerified: document.getElementById("current-project-verified"),
    saveIndicator: null,
    nodeForm: document.getElementById("node-form"),
    nodeLabel: document.getElementById("node-label"),
    nodeType: document.getElementById("node-type"),
    nodeNotes: document.getElementById("node-notes"),
    typePills: document.getElementById("type-pills"),
    subprojectDesc: document.getElementById("subproject-desc"),
    subprojectBlock: document.getElementById("subproject-block"),
    moduleStepOrderBlock: document.getElementById("module-step-order-block"),
    moduleStepOrderList: document.getElementById("module-step-order-list"),
    nodeTypeWrap: document.getElementById("node-type-wrap"),
    tagsSection: document.getElementById("tags-section"),
    notesSection: document.getElementById("notes-section"),
    integrationsUploadSection: document.getElementById("integrations-upload-section"),
    jiraIssueKey: document.getElementById("jira-issue-key"),
    jiraLinkedRow: document.getElementById("jira-linked-row"),
    jiraBrowseLink: document.getElementById("jira-browse-link"),
    jiraLinkExisting: document.getElementById("jira-link-existing"),
    jiraLinkHint: document.getElementById("jira-link-hint"),
    btnJiraSync: document.getElementById("btn-jira-sync"),
    btnJiraSyncLabel: document.getElementById("btn-jira-sync-label"),
    btnJiraLink: document.getElementById("btn-jira-link"),
    btnJiraUnlink: document.getElementById("btn-jira-unlink"),
    btnXrayUpload: document.getElementById("btn-xray-upload"),
    btnXraySyncLabel: document.getElementById("btn-xray-sync-label"),
    btnXrayUnlink: document.getElementById("btn-xray-unlink"),
    btnXrayLink: document.getElementById("btn-xray-link"),
    xrayLinkedRow: document.getElementById("xray-linked-row"),
    xrayLinkedKey: document.getElementById("xray-linked-key"),
    xrayLinkExisting: document.getElementById("xray-link-existing"),
    xrayTestKey: document.getElementById("xray-test-key"),
    syncKindPills: document.getElementById("sync-kind-pills"),
    syncKindHint: document.getElementById("sync-kind-hint"),
    viewerLockTags: document.getElementById("viewer-lock-tags"),
    viewerLockNotes: document.getElementById("viewer-lock-notes"),
    viewerLockDescription: document.getElementById("viewer-lock-description"),
    dataBoard: document.querySelector(".data-board"),
    breadcrumb: document.getElementById("view-breadcrumb"),
    breadcrumbProject: document.getElementById("breadcrumb-project"),
    breadcrumbSepProject: document.getElementById("breadcrumb-sep-project"),
    breadcrumbSepView: document.getElementById("breadcrumb-sep-view"),
    breadcrumbCurrent: document.getElementById("breadcrumb-current"),
    btnNavOverview: document.getElementById("btn-nav-overview"),
    btnAddNode: document.getElementById("btn-add-node"),
    btnAddSubproject: document.getElementById("btn-add-subproject"),
    btnAddGroup: document.getElementById("btn-add-group"),
    btnUngroup: document.getElementById("btn-ungroup"),
    btnAddOutput: document.getElementById("btn-add-output"),
    outputTargetsSection: document.getElementById("output-targets-section"),
    outputTargetsList: document.getElementById("output-targets-list"),
    btnAddOutputTarget: document.getElementById("btn-add-output-target"),
    edgeCrossModulePanel: document.getElementById("edge-cross-module-panel"),
    edgeNormalPanel: document.getElementById("edge-normal-panel"),
    edgeCrossModuleText: document.getElementById("edge-cross-module-text"),
    btnOverview: document.getElementById("btn-overview"),
    overviewEmpty: document.getElementById("overview-empty"),
    panelTitle: document.querySelector(".panel-title h2"),
    panelSub: document.querySelector(".panel-sub"),
    scopeMetaPanel: document.getElementById("scope-meta-panel"),
    scopeNameInput: document.getElementById("scope-name-input"),
    scopeDescInput: document.getElementById("scope-desc-input"),
    scopeReleaseInput: document.getElementById("scope-release-input"),
    scopeCiInput: document.getElementById("scope-ci-input"),
    scopeStatusComplete: document.getElementById("scope-status-complete"),
    scopeStatusInProgress: document.getElementById("scope-status-in-progress"),
    scopeStatusNotComplete: document.getElementById("scope-status-not-complete"),
    scopeVerifiedLockBanner: document.getElementById("scope-verified-lock-banner"),
    scopeVerifiedUnlockedBanner: document.getElementById("scope-verified-unlocked-banner"),
    btnVerifiedUnlock: document.getElementById("btn-verified-unlock"),
    btnVerifiedRelock: document.getElementById("btn-verified-relock"),
    workspaceProfileLabel: document.getElementById("workspace-profile-label"),
    changelogInput: document.getElementById("changelog-input"),
    changelogList: document.getElementById("changelog-list"),
};

const fieldEditor = new FieldEditor("sections-root", "section-presets", {
    onChange: () => scheduleApply(),
    onImageAttached: () => {
        clearTimeout(applyTimer);
        const nodeId = formNodeId || graph.selectedNodeId;
        if (nodeId) {
            if (!historyCapturedForEdit) {
                pushHistoryBeforeChange();
                historyCapturedForEdit = true;
            }
            applyNodeChanges(nodeId);
            persistCurrentGraph();
            formBaseline = serializeNodeForm(nodeId);
            editorDirty = true;
        }
        markDirty();
        clearTimeout(saveTimer);
        saveTimer = null;
        flushSave({ silent: true, refreshList: false });
    },
});

const tagInput = new TagInput("tags-input", {
    onChange: () => scheduleApply(),
});

function refreshChangelogUi() {
    refreshChangelogListElement(ui.changelogList, store.data);
}

function logScopeActivity(text, { save = true } = {}) {
    if (!store.data?.meta || !text) {
        return;
    }
    recordScopeActivity(store.data, text);
    refreshChangelogUi();
    if (save) {
        markDirty();
        scheduleSave();
    }
}

function syncScopeMetaContent() {
    if (!store.data?.meta) {
        return;
    }

    const meta = store.data.meta;
    if (ui.scopeNameInput && document.activeElement !== ui.scopeNameInput) {
        ui.scopeNameInput.value = currentProjectName || meta.name || "";
    }
    if (ui.scopeDescInput && document.activeElement !== ui.scopeDescInput) {
        ui.scopeDescInput.value = meta.description || currentProjectDescription || "";
    }
    if (ui.scopeReleaseInput && document.activeElement !== ui.scopeReleaseInput) {
        ui.scopeReleaseInput.value = meta.release || "";
    }
    if (ui.scopeCiInput && document.activeElement !== ui.scopeCiInput) {
        ui.scopeCiInput.value = meta.ciPipelineUrl || "";
    }
    if (ui.changelogList) {
        refreshChangelogUi();
    }
    syncScopeStatusUi();
    syncVerifiedLockUi();
}

function syncVerifiedLockUi() {
    const status = normalizeScopeStatus(store.data?.meta || {});
    const complete = isScopeComplete(status);
    const unlocked = complete && isVerifiedEditUnlocked(currentProjectName);
    const showLock = complete && !unlocked;
    ui.scopeVerifiedLockBanner?.classList.toggle("hidden", !showLock);
    ui.scopeVerifiedUnlockedBanner?.classList.toggle("hidden", !unlocked);
}

function wantsVerifiedEditParam() {
    const status = normalizeScopeStatus(store.data?.meta || {});
    return isScopeComplete(status) && isVerifiedEditUnlocked(currentProjectName);
}

function syncWorkspaceProfileBadge() {
    if (!ui.workspaceProfileLabel) {
        return;
    }
    const profile = getActiveWorkspaceProfile();
    ui.workspaceProfileLabel.textContent = formatWorkspaceProfileLabel(profile);
    const badge = document.getElementById("workspace-profile-badge");
    if (badge) {
        badge.title = `Workspace: ${formatWorkspaceProfileLabel(profile)}`;
    }
}

function syncScopeStatusUi() {
    const status = normalizeScopeStatus(store.data?.meta || {});
    ui.scopeStatusComplete?.classList.toggle("active", status === SCOPE_STATUS.COMPLETE);
    ui.scopeStatusInProgress?.classList.toggle("active", status === SCOPE_STATUS.IN_PROGRESS);
    ui.scopeStatusNotComplete?.classList.toggle("active", status === SCOPE_STATUS.NOT_COMPLETE);

    if (ui.currentProjectVerified && currentProjectName) {
        const meta = SCOPE_STATUS_META[status];
        if (meta) {
            ui.currentProjectVerified.className = `project-status-badge ${meta.className}`;
            ui.currentProjectVerified.innerHTML = renderScopeStatusIconHtml(status);
            ui.currentProjectVerified.title = `${scopeStatusLabel(status)} scope`;
            ui.currentProjectVerified.classList.remove("hidden");
            ui.currentProjectVerified.setAttribute("aria-hidden", "false");
            ui.currentProjectVerified.setAttribute("aria-label", scopeStatusLabel(status));
        }
    } else if (ui.currentProjectVerified) {
        ui.currentProjectVerified.classList.add("hidden");
        ui.currentProjectVerified.innerHTML = "";
        ui.currentProjectVerified.setAttribute("aria-hidden", "true");
    }
}

function getProjectScopeStatus(project) {
    if (project?.name === currentProjectName && store.data?.meta) {
        return normalizeScopeStatus(store.data.meta);
    }
    if (project?.scopeStatus) {
        return normalizeScopeStatus({ scopeStatus: project.scopeStatus, verified: project.verified });
    }
    return normalizeScopeStatus({ verified: project?.verified });
}

function updateProjectListScopeStatus(name, status) {
    syncScopeStatusUi();
    ui.projectList?.querySelectorAll(".project-item").forEach((item) => {
        const projectName = item.querySelector(".project-name")?.textContent?.trim();
        if (projectName !== name) {
            return;
        }
        const row = item.querySelector(".project-name-row");
        if (!row) {
            return;
        }
        row.querySelector(".project-status-badge, .project-verified-badge")?.remove();
        row.insertAdjacentHTML("beforeend", renderScopeStatusBadgeHtml(status));
    });
}

function isMultiSelectPanelActive() {
    const empty = document.getElementById("node-empty");
    return Boolean(
        empty
        && !empty.classList.contains("hidden")
        && empty.textContent.includes("test steps selected"),
    );
}

function isDetailsPanelEditing() {
    const nodeForm = document.getElementById("node-form");
    const edgeForm = document.getElementById("edge-form");
    return Boolean(
        (nodeForm && !nodeForm.classList.contains("hidden"))
        || (edgeForm && !edgeForm.classList.contains("hidden")),
    );
}

function isNodeOrEdgePanelOpen() {
    const panelTabs = document.getElementById("panel-tabs");
    const edgeForm = document.getElementById("edge-form");
    return Boolean(
        (panelTabs && !panelTabs.classList.contains("hidden"))
        || (edgeForm && !edgeForm.classList.contains("hidden")),
    );
}

function setScopePanelHeader(active) {
    const panelIcon = document.querySelector(".panel-header .panel-icon i");
    if (ui.panelTitle) {
        ui.panelTitle.textContent = active ? "Test scope" : (store.isOverview?.() ? "Test module" : "Test step editor");
    }
    if (ui.panelSub) {
        ui.panelSub.textContent = active
            ? "Name, description, release, and journal"
            : (store.isOverview?.()
                ? "Name, scope, and flow between test modules"
                : "Test data, UI targets, actions, and assertions");
    }
    if (panelIcon) {
        panelIcon.className = active ? "icon-clipboard-list" : "icon-box";
    }
}

function syncPopupEditorVisibility({
    showScopeMeta = false,
    editing = false,
    multiSelect = false,
    nodeOrEdgeOpen = false,
} = {}) {
    if (!isNodeEditorPopupMode()) {
        return;
    }
    const shouldShow = (showScopeMeta || editing || multiSelect || nodeOrEdgeOpen) && !popupManuallyClosed;
    syncNodeEditorPopupVisible(shouldShow);
}

function refreshDetailsIdleState() {
    const nodeEmpty = document.getElementById("node-empty");
    const hasProject = Boolean(currentProjectName && store.data);
    const editing = isDetailsPanelEditing();
    const multiSelect = isMultiSelectPanelActive();
    const nodeOrEdgeOpen = isNodeOrEdgePanelOpen();
    const showScopeMeta = hasProject && !editing && !multiSelect && !nodeOrEdgeOpen;

    ui.scopeMetaPanel?.classList.toggle("hidden", !showScopeMeta);
    syncPopupEditorVisibility({ showScopeMeta, editing, multiSelect, nodeOrEdgeOpen });

    if (showScopeMeta) {
        nodeEmpty?.classList.add("hidden");
        syncScopeMetaContent();
        setScopePanelHeader(true);
        return;
    }

    setScopePanelHeader(false);

    if (editing || multiSelect || nodeOrEdgeOpen) {
        nodeEmpty?.classList.add("hidden");
        return;
    }

    if (!hasProject) {
        nodeEmpty?.classList.remove("hidden");
    }
}

function syncScopeMetaPanel() {
    refreshDetailsIdleState();
}

async function persistScopeDescription() {
    if (!store.data?.meta) {
        return;
    }
    pushHistoryBeforeChange();
    const description = ui.scopeDescInput?.value || "";
    updateScopeDescription(store.data, description);
    currentProjectDescription = description;
    markDirty();
    scheduleSave();
}

async function persistScopeRename() {
    if (!store.data?.meta || !currentProjectName) {
        return;
    }

    const rawName = (ui.scopeNameInput?.value || "").trim();
    const normalized = normalizeProjectName(rawName);
    if (!normalized || !isValidProjectName(normalized)) {
        toast(t("toast.invalidName"), "error");
        if (ui.scopeNameInput) {
            ui.scopeNameInput.value = currentProjectName;
        }
        return;
    }

    if (normalized === currentProjectName) {
        return;
    }

    flushPendingApply();
    persistCurrentGraph();
    await flushSave({ silent: true, refreshList: false });

    try {
        await renameProject(currentProjectName, normalized, { editVerified: wantsVerifiedEditParam() });
        const previousName = currentProjectName;
        logScopeActivity(`Scope renamed to "${normalized}".`);
        store.data.meta.name = normalized;
        currentProjectName = normalized;
        scopeLayout = renameScopeInLayout(scopeLayout, previousName, normalized);
        await persistScopeLayout(scopeLayout);
        sessionStorage.setItem("qa-active-project", normalized);
        ui.currentProjectTitle.textContent = normalized;
        if (ui.scopeNameInput) {
            ui.scopeNameInput.value = normalized;
        }
        await refreshProjectList(normalized);
        toast(t("toast.scopeRenamed", { name: normalized }), "success");
    } catch (error) {
        if (ui.scopeNameInput) {
            ui.scopeNameInput.value = currentProjectName;
        }
        toast(error.message, "error");
    }
}

function persistScopeMetaFromUi() {
    if (!store.data?.meta) {
        return;
    }
    const previousRelease = store.data.meta.release || "";
    updateScopeRelease(store.data, ui.scopeReleaseInput?.value || "");
    updateScopeCiUrl(store.data, ui.scopeCiInput?.value || "");
    const nextRelease = store.data.meta.release || "";
    if (nextRelease !== previousRelease) {
        logScopeActivity(
            nextRelease
                ? `Release / sprint set to "${nextRelease}".`
                : "Release / sprint cleared.",
            { save: false },
        );
    }
    markDirty();
    scheduleSave();
}

function bindScopeMetaEvents() {
    ui.scopeDescInput?.addEventListener("change", () => {
        persistScopeDescription();
    });
    ui.scopeNameInput?.addEventListener("change", () => {
        persistScopeRename();
    });
    ui.scopeReleaseInput?.addEventListener("change", () => {
        pushHistoryBeforeChange();
        persistScopeMetaFromUi();
    });
    ui.scopeCiInput?.addEventListener("change", () => {
        pushHistoryBeforeChange();
        persistScopeMetaFromUi();
    });

    const setScopeStatus = async (status) => {
        if (!store.data?.meta) {
            return;
        }
        pushHistoryBeforeChange();
        updateScopeStatus(store.data, status);
        if (isScopeComplete(status)) {
            setVerifiedEditUnlocked(currentProjectName, false);
        }
        logScopeActivity(
            `Scope marked as ${scopeStatusLabel(status).toLowerCase()}.`,
            { save: false },
        );
        updateProjectListScopeStatus(currentProjectName, status);
        syncVerifiedLockUi();
        markDirty();
        await flushSave({ silent: true, refreshList: true });
        toast(t("toast.scopeStatusUpdated", { status: scopeStatusLabel(status).toLowerCase() }), "success");
    };
    ui.scopeStatusComplete?.addEventListener("click", () => setScopeStatus(SCOPE_STATUS.COMPLETE));
    ui.scopeStatusInProgress?.addEventListener("click", () => setScopeStatus(SCOPE_STATUS.IN_PROGRESS));
    ui.scopeStatusNotComplete?.addEventListener("click", () => setScopeStatus(SCOPE_STATUS.NOT_COMPLETE));

    ui.btnVerifiedUnlock?.addEventListener("click", () => {
        if (!currentProjectName) {
            return;
        }
        setVerifiedEditUnlocked(currentProjectName, true);
        syncVerifiedLockUi();
        logScopeActivity("Complete scope unlocked for editing (this session).", { save: false });
        markDirty();
        scheduleSave();
        toast(t("toast.scopeUnlocked"), "success");
    });
    ui.btnVerifiedRelock?.addEventListener("click", () => {
        if (!currentProjectName) {
            return;
        }
        setVerifiedEditUnlocked(currentProjectName, false);
        syncVerifiedLockUi();
        logScopeActivity("Complete scope re-locked.", { save: false });
        markDirty();
        scheduleSave();
        toast(t("toast.scopeRelocked"), "success");
    });

    ui.changelogList?.addEventListener("click", async (event) => {
        const button = event.target.closest(".changelog-delete-btn");
        if (!button || !store.data?.meta) {
            return;
        }
        const entryId = button.dataset.entryId;
        if (!entryId) {
            return;
        }
        const confirmed = await showConfirmDialog({
            title: t("dialog.journalDeleteTitle"),
            message: t("dialog.journalDeleteMessage"),
            confirmLabel: t("common.delete"),
            cancelLabel: t("common.cancel"),
            danger: true,
            icon: "icon-trash-2",
        });
        if (!confirmed) {
            return;
        }
        pushHistoryBeforeChange();
        if (removeChangelogEntry(store.data, entryId)) {
            refreshChangelogUi();
            markDirty();
            scheduleSave();
            toast(t("toast.journalDeleted"), "success");
        }
    });

    document.getElementById("btn-add-changelog")?.addEventListener("click", () => {
        if (!store.data?.meta) {
            return;
        }
        const text = ui.changelogInput?.value || "";
        const entry = addChangelogEntry(store.data, {
            release: store.data.meta.release || "",
            text,
            kind: "manual",
        });
        if (!entry) {
            toast(t("toast.journalEmpty"), "warning");
            return;
        }
        if (ui.changelogInput) {
            ui.changelogInput.value = "";
        }
        refreshChangelogUi();
        refreshDetailsIdleState();
        markDirty();
        scheduleSave();
        toast(t("toast.journalAdded"), "success");
    });
}

function normalizeProjectName(rawName) {
    return rawName.trim().replace(/\s+/g, "_");
}

function isValidProjectName(name) {
    return /^[a-zA-Z0-9_-]+$/.test(name);
}

function setSaveState(state) {
    if (!currentProjectName) {
        return;
    }
    if (state === "error") {
        ui.currentProjectTitle.textContent = `${currentProjectName} *`;
        setStatus(t("status.saveFailed"));
        return;
    }
    if (state === "saved") {
        ui.currentProjectTitle.textContent = currentProjectName;
    }
}

function updateDirtyUi() {
    const visible = isUnsaved();
    setDirtyIndicator(visible, { saving: saveInFlight });
}

function isUnsaved() {
    // Pending layout-only auto-saves (node drag positions) are not content edits.
    return dirty || saveInFlight || saveTimer !== null || applyTimer !== null;
}

function flushPendingApply() {
    clearTimeout(applyTimer);
    applyTimer = null;
}

async function reloadCurrentProjectFromDisk() {
    if (!currentProjectName) {
        return;
    }
    const currentView = store.view;
    const data = await fetchProject(currentProjectName);
    currentProjectDescription = data.meta?.description || currentProjectDescription;
    store.load(data, currentProjectName);
    if (currentView !== "overview" && store.data?.subProjects?.[currentView]) {
        store.view = currentView;
        store.rememberView();
    }
    loadCurrentView();
}

async function flushLayoutSaveIfPending() {
    if (!layoutSaveTimer) {
        return true;
    }
    clearTimeout(layoutSaveTimer);
    layoutSaveTimer = null;
    return flushSave({ silent: true, refreshList: false });
}

async function confirmLeaveUnsaved() {
    await flushLayoutSaveIfPending();

    if (!isUnsaved()) {
        return true;
    }

    const settings = getUserSettings();
    if (!settings.confirmBeforeLeave) {
        if (settings.autoSave) {
            return flushSave({ silent: true, refreshList: false });
        }
        dirty = false;
        clearTimeout(saveTimer);
        clearTimeout(layoutSaveTimer);
        saveTimer = null;
        layoutSaveTimer = null;
        updateDirtyUi();
        return true;
    }

    const choice = await showUnsavedDialog();
    if (choice === "cancel") {
        return false;
    }
    if (choice === "save") {
        const ok = await flushSave({ silent: false, notify: true, refreshList: false });
        return ok;
    }

    dirty = false;
    clearTimeout(saveTimer);
    clearTimeout(layoutSaveTimer);
    saveTimer = null;
    layoutSaveTimer = null;
    updateDirtyUi();
    await reloadCurrentProjectFromDisk();
    return true;
}

async function runWithUnsavedGuard(action) {
    const allowed = await confirmLeaveUnsaved();
    if (!allowed) {
        return false;
    }
    await action();
    return true;
}

function markDirty() {
    dirty = true;
    updateDirtyUi();
}

function markClean() {
    dirty = false;
    editorDirty = false;
    saveInFlight = false;
    clearTimeout(saveTimer);
    clearTimeout(layoutSaveTimer);
    saveTimer = null;
    layoutSaveTimer = null;
    updateDirtyUi();
    setSaveState("saved");
}

const AUTO_SAVE_MS = 2000;
const LAYOUT_AUTO_SAVE_MS = 2000;

function cancelPendingSave() {
    saveGeneration += 1;
    clearTimeout(saveTimer);
    clearTimeout(layoutSaveTimer);
    clearTimeout(applyTimer);
    saveTimer = null;
    layoutSaveTimer = null;
    applyTimer = null;
}

async function saveProjectWithVerifiedUnlock(projectName, payload, options = {}) {
    try {
        await saveProject(projectName, payload, options);
        return true;
    } catch (error) {
        const message = error.message || "";
        if (!message.includes("complete and locked") && !message.includes("verified and locked")) {
            throw error;
        }

        const unlock = await showConfirmDialog({
            title: t("dialog.unlockSaveTitle"),
            message: t("dialog.unlockSaveMessage"),
            confirmLabel: t("dialog.unlockSaveConfirm"),
            cancelLabel: t("dialog.unlockSaveCancel"),
            icon: "icon-lock",
        });
        if (!unlock) {
            return false;
        }

        setVerifiedEditUnlocked(projectName, true);
        syncVerifiedLockUi();
        logScopeActivity("Complete scope unlocked for editing (save).", { save: false });
        await saveProject(projectName, payload, { ...options, editVerified: true });
        return true;
    }
}

async function flushSave({ silent = true, refreshList = true, notify = false, opening = false } = {}) {
    if (!currentProjectName || !store.data) {
        return false;
    }

    clearTimeout(saveTimer);
    clearTimeout(layoutSaveTimer);
    saveTimer = null;
    layoutSaveTimer = null;

    const generation = saveGeneration;
    const projectName = currentProjectName;
    const description = currentProjectDescription;

    const task = async () => {
        if (generation !== saveGeneration || projectName !== currentProjectName || !store.data) {
            return false;
        }

        saveInFlight = true;
        updateDirtyUi();

        flushPendingApply();
        applyNodeChanges();

        if (generation !== saveGeneration || projectName !== currentProjectName || !store.data) {
            saveInFlight = false;
            return false;
        }

        try {
            persistCurrentGraph();
            const payload = store.exportPayload(description);
            const saved = await saveProjectWithVerifiedUnlock(projectName, payload, {
                revive: reviveNextSave,
                editVerified: wantsVerifiedEditParam(),
            });
            if (!saved) {
                dirty = true;
                saveInFlight = false;
                updateDirtyUi();
                if (!opening) {
                    setSaveState("error");
                }
                return false;
            }
            reviveNextSave = false;
            if (generation !== saveGeneration || projectName !== currentProjectName) {
                saveInFlight = false;
                return false;
            }
            dirty = false;
            clearTimeout(saveTimer);
            clearTimeout(layoutSaveTimer);
            saveTimer = null;
            layoutSaveTimer = null;
            saveInFlight = false;
            updateDirtyUi();
            setSaveState("saved");
            if (refreshList) {
                await refreshProjectList(projectName);
            }
            return true;
        } catch (error) {
            if (generation !== saveGeneration || projectName !== currentProjectName) {
                saveInFlight = false;
                return false;
            }
            saveInFlight = false;
            const message = error.message || "";
            const verifiedLock = message.includes("complete and locked") || message.includes("verified and locked");
            dirty = true;
            updateDirtyUi();
            if (!opening) {
                setSaveState("error");
            }
            if ((!silent || notify) && !opening) {
                if (verifiedLock) {
                    toast(t("toast.saveCancelled"), "warning", 5000);
                } else {
                    toast(message, "error");
                }
            }
            return false;
        }
    };

    saveChain = saveChain.then(task);
    return saveChain;
}

function scheduleSave() {
    markDirty();
    if (!getUserSettings().autoSave) {
        return;
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = null;
        updateDirtyUi();
        flushSave({ silent: true, refreshList: false });
    }, AUTO_SAVE_MS);
    updateDirtyUi();
}

function scheduleLayoutSave() {
    clearTimeout(layoutSaveTimer);
    layoutSaveTimer = setTimeout(() => {
        layoutSaveTimer = null;
        flushSave({ silent: true, refreshList: false });
    }, LAYOUT_AUTO_SAVE_MS);
}

function scheduleApply() {
    clearTimeout(applyTimer);
    applyTimer = setTimeout(() => {
        const nodeId = formNodeId || graph.selectedNodeId;
        if (!nodeId || !nodeHasFormChanges(nodeId)) {
            return;
        }
        if (!historyCapturedForEdit) {
            pushHistoryBeforeChange();
            historyCapturedForEdit = true;
        }
        applyNodeChanges(nodeId);
        persistCurrentGraph();
        formBaseline = serializeNodeForm(nodeId);
        editorDirty = true;
        scheduleSave();
    }, 280);
}

function snapshotFromStore() {
    if (!store.data || !currentProjectName) {
        return null;
    }
    return {
        data: structuredClone(store.data),
        view: store.view,
        projectName: currentProjectName,
    };
}

function captureHistorySnapshot() {
    if (!store.data || !currentProjectName) {
        return null;
    }
    persistCurrentGraph();
    return snapshotFromStore();
}

function emergencyPersistAndSave() {
    if (!currentProjectName || !store.data) {
        return;
    }
    flushPendingApply();
    applyNodeChanges();
    persistCurrentGraph();
    saveProjectKeepalive(
        currentProjectName,
        store.exportPayload(currentProjectDescription),
        { revive: reviveNextSave, editVerified: wantsVerifiedEditParam() },
    );
    dirty = false;
    editorDirty = false;
    clearTimeout(saveTimer);
    clearTimeout(layoutSaveTimer);
    saveTimer = null;
    layoutSaveTimer = null;
    updateDirtyUi();
}

function updateHistoryButtons() {
    const undoBtn = document.getElementById("btn-undo");
    const redoBtn = document.getElementById("btn-redo");
    if (undoBtn) {
        undoBtn.disabled = !history.canUndo();
    }
    if (redoBtn) {
        redoBtn.disabled = !history.canRedo();
    }
}

function pushHistoryBeforeChange() {
    const snapshot = captureHistorySnapshot();
    if (snapshot) {
        history.push(snapshot);
    }
    updateHistoryButtons();
}

function restoreHistorySnapshot(snapshot) {
    if (!snapshot?.data) {
        return;
    }

    history.runSuspended(() => {
        store.data = structuredClone(snapshot.data);
        store.view = snapshot.view;
        store.projectName = snapshot.projectName;
        store.rememberView();
        historyCapturedForEdit = false;
        formNodeId = null;
        formBaseline = null;
        loadCurrentView();
        hideNodePanel();
        updateViewUi();
        markDirty();
        scheduleSave();
    });
    updateHistoryButtons();
}

function performUndo() {
    if (!history.canUndo()) {
        return;
    }
    flushPendingApply();
    const current = captureHistorySnapshot();
    const restored = history.undo(current);
    if (restored) {
        restoreHistorySnapshot(restored);
        setStatus("Undo");
    }
}

function performRedo() {
    if (!history.canRedo()) {
        return;
    }
    flushPendingApply();
    const current = captureHistorySnapshot();
    const restored = history.redo(current);
    if (restored) {
        restoreHistorySnapshot(restored);
        setStatus("Redo");
    }
}

function openSearchModal() {
    if (!currentProjectName) {
        toast(t("toast.openScopeFirst"), "warning");
        return;
    }
    const overlay = document.getElementById("search-overlay");
    const input = document.getElementById("search-input");
    overlay.classList.remove("hidden");
    renderSearchResults("");
    setTimeout(() => input?.focus(), 50);
}

function closeSearchModal() {
    document.getElementById("search-overlay")?.classList.add("hidden");
}

function renderSearchResults(query) {
    const container = document.getElementById("search-results");
    if (!container) {
        return;
    }

    const trimmed = (query || "").trim();
    if (trimmed.length < 2) {
        container.innerHTML = '<p class="search-empty">Type at least 2 characters to search the active test scope.</p>';
        return;
    }

    const results = searchScope(store.data, trimmed);
    if (results.length === 0) {
        container.innerHTML = '<p class="search-empty">No matches found in this test scope.</p>';
        return;
    }

    container.innerHTML = results.map((result, index) => {
        const formatted = formatSearchResult(result);
        return `
            <button type="button" class="search-result-item" data-search-index="${index}">
                <span class="search-result-title">${escapeHtml(formatted.title)}</span>
                <span class="search-result-subtitle">${escapeHtml(formatted.subtitle)}</span>
                <span class="search-result-snippet">${escapeHtml(formatted.snippet)}</span>
            </button>`;
    }).join("");

    container.querySelectorAll(".search-result-item").forEach((button) => {
        button.onclick = () => {
            const index = Number(button.dataset.searchIndex);
            const result = results[index];
            if (result) {
                goToSearchResult(result);
            }
        };
    });
}

function escapeHtml(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

async function goToSearchResult(result) {
    closeSearchModal();
    await runWithUnsavedGuard(async () => {
        persistCurrentGraph();
        if (result.view === "overview") {
            store.navigateOverview();
        } else {
            store.navigateSubProject(result.view);
        }
        loadCurrentView();
        graph.network.selectNodes([result.nodeId]);
        showNodeEditor(result.nodeId);
        graph.fitView(true);
    });
}

function getGraphSelectionSnapshot() {
    if (graph.selectedGroupId) {
        const group = graph.getGroup(graph.selectedGroupId);
        if (group?.nodeIds?.length) {
            return {
                nodes: [...group.nodeIds],
                edges: [],
                groupId: graph.selectedGroupId,
            };
        }
    }

    const selection = graph.getSelection();
    const nodeIds = selection.nodes?.length
        ? [...selection.nodes]
        : (graph.selectedNodeIds?.length
            ? [...graph.selectedNodeIds]
            : (graph.selectedNodeId ? [graph.selectedNodeId] : []));

    return { nodes: nodeIds, edges: selection.edges || [], groupId: null };
}

function copyGraphSelection() {
    if (!currentProjectName) {
        toast(t("toast.openScopeFirst"), "warning");
        return false;
    }
    const selection = getGraphSelectionSnapshot();
    if (!selection.nodes.length && !selection.groupId) {
        toast(t("toast.selectToCopy"), "warning");
        return false;
    }
    flushPendingApply();
    persistCurrentGraph();
    graphClipboard = buildGraphClipboard(store, graph, selection);
    if (!graphClipboard) {
        toast(t("toast.copyFailed"), "warning");
        return false;
    }
    saveGraphClipboard(graphClipboard);
    const count = graphClipboard.kind === "module" ? 1 : graphClipboard.nodes.length;
    const group = selection.groupId ? graph.getGroup(selection.groupId) : null;
    const memberLabel = store.isOverview() ? t("common.modules") : t("common.steps");
    if (group) {
        toast(t("toast.copiedGroup", { title: group.title, count, members: memberLabel }), "success");
        setStatus(`Copied group "${group.title}" — Ctrl+V to paste elsewhere`);
    } else {
        toast(t("toast.copiedItems", { count }), "success");
        setStatus(`Copied ${count} item(s) — Ctrl+V to paste`);
    }
    return true;
}

async function pasteGraphSelection() {
    if (!currentProjectName) {
        toast(t("toast.openScopeFirst"), "warning");
        return;
    }
    if (!graphClipboard) {
        graphClipboard = loadGraphClipboard();
    }
    if (!graphClipboard) {
        toast(t("toast.nothingCopied"), "warning");
        return;
    }

    flushPendingApply();
    persistCurrentGraph();
    pushHistoryBeforeChange();

    try {
        const result = pasteGraphClipboard(store, graph, graphClipboard);
        if (!result.count) {
            toast(t("toast.nothingToPaste"), "warning");
            return;
        }
        loadCurrentView();
        if (result.nodeIds?.length) {
            graph.network.selectNodes(result.nodeIds);
            const pastedSet = new Set(result.nodeIds);
            const pastedGroup = (store.getCurrentGraph().groups || []).find((group) => (
                (group.nodeIds || []).length === pastedSet.size
                && (group.nodeIds || []).every((id) => pastedSet.has(id))
            ));
            if (pastedGroup) {
                graph.selectedGroupId = pastedGroup.id;
                graph.graphGroups?.setSelectedGroupId(pastedGroup.id);
            }
            if (result.nodeIds.length === 1) {
                showNodeEditor(result.nodeIds[0]);
            } else {
                showMultiNodeEditor(result.nodeIds);
            }
        }
        markDirty();
        scheduleSave();
        const pastedGroup = graph.selectedGroupId ? graph.getGroup(graph.selectedGroupId) : null;
        if (pastedGroup) {
            toast(t("toast.pastedGroup", { title: pastedGroup.title, count: result.count }), "success");
        } else {
            toast(t("toast.pastedItems", { count: result.count }), "success");
        }
    } catch (error) {
        toast(error.message, "error");
    }
}

async function duplicateSelection() {
    if (!currentProjectName) {
        toast(t("toast.openScopeFirst"), "warning");
        return;
    }

    flushPendingApply();
    persistCurrentGraph();

    const selection = getGraphSelectionSnapshot();
    if (store.isOverview()) {
        if (selection.nodes.length !== 1) {
            toast(t("toast.selectOneModule"), "warning");
            return;
        }
        const node = graph.getNode(selection.nodes[0]);
        if (resolveNodeType(node?.type) !== "subproject" || !node?.slug) {
            toast(t("toast.selectModuleOverview"), "warning");
            return;
        }

        pushHistoryBeforeChange();
        try {
            const { slug, nodeId } = duplicateModuleInPayload(store.data, node.slug);
            loadCurrentView();
            graph.network.selectNodes([nodeId]);
            showNodeEditor(nodeId);
            markDirty();
            scheduleSave();
            toast(t("toast.moduleDuplicated", { slug }), "success");
        } catch (error) {
            toast(error.message, "error");
        }
        return;
    }

    if (selection.nodes.length === 0) {
        toast(t("toast.selectStepsDuplicate"), "warning");
        return;
    }

    pushHistoryBeforeChange();
    const current = store.getCurrentGraph();
    const { nodes, edges, groups = [], groupEdges = [] } = duplicateNodesInGraphWithLinks(
        current,
        selection.nodes,
        selection.groupId || null,
    );
    current.nodes.push(...nodes);
    current.edges.push(...edges);
    current.groups = [...(current.groups || []), ...groups];
    current.groupEdges = [...(current.groupEdges || []), ...groupEdges];
    loadCurrentView();
    graph.network.selectNodes(nodes.map((node) => node.id));
    markDirty();
    scheduleSave();
    toast(t("toast.duplicatedSteps", { count: nodes.length }), "success");
}

async function duplicateCurrentScope() {
    if (!currentProjectName) {
        toast(t("toast.openScopeFirst"), "warning");
        return;
    }

    const name = await showPromptDialog({
        title: t("dialog.duplicateScopeTitle"),
        label: t("dialog.duplicateScopeLabel"),
        placeholder: `${currentProjectName}_copy`,
        defaultValue: `${currentProjectName}_copy`,
        hint: t("dialog.duplicateScopeHint"),
        confirmLabel: t("common.duplicate"),
        icon: "icon-copy",
    });
    if (!name?.trim()) {
        return;
    }

    const normalized = normalizeProjectName(name.trim());
    if (!isValidProjectName(normalized)) {
        toast(t("toast.invalidName"), "error");
        return;
    }

    flushPendingApply();
    persistCurrentGraph();

    try {
        const payload = cloneScopePayload(store.exportPayload(currentProjectDescription), normalized);
        const sourceName = currentProjectName;
        await saveProject(normalized, payload, { revive: true });
        scopeLayout = addScopeToLayout(scopeLayout, normalized);
        await persistScopeLayout(scopeLayout);
        await refreshProjectList(normalized);
        await openProject(normalized, { force: true, revive: true });
        logScopeActivity(`Scope duplicated from "${sourceName}".`);
        toast(t("toast.scopeDuplicated", { name: normalized }), "success");
    } catch (error) {
        toast(error.message, "error");
    }
}

function serializeSections(sections) {
    return JSON.stringify(
        (sections || []).map((section) => ({
            title: section.title || "",
            fields: (section.fields || []).map((field) => ({
                label: (field.label || "").trim(),
                value: String(field.value ?? ""),
                type: field.type || "text",
            })),
        })),
    );
}

function serializeNodeForm(nodeId) {
    const node = graph.getNode(nodeId);
    if (!node) {
        return null;
    }

    const isSubProject = store.isOverview() && resolveNodeType(node.type) === "subproject";

    if (isSubProject) {
        return JSON.stringify({
            label: ui.nodeLabel.value.trim() || "Unnamed",
            description: ui.subprojectDesc.value.trim(),
            ...readViewerVisibilityFromUi(true),
        });
    }

    const isOutput = !store.isOverview() && ui.nodeType.value === "output";

    if (isOutput) {
        return JSON.stringify({
            label: ui.nodeLabel.value.trim() || "Module exit",
            type: "output",
            notes: ui.nodeNotes.value,
            tags: tagInput.getTags(),
            targets: readOutputTargetsFromUi(),
            ...readViewerVisibilityFromUi(false),
        });
    }

    return JSON.stringify({
        label: ui.nodeLabel.value.trim() || "Unnamed",
        type: ui.nodeType.value,
        notes: ui.nodeNotes.value,
        tags: tagInput.getTags(),
        sections: serializeSections(fieldEditor.getData()),
        ...readViewerVisibilityFromUi(false),
    });
}

function serializeNodeState(nodeId) {
    const node = graph.getNode(nodeId);
    if (!node) {
        return null;
    }

    const isSubProject = store.isOverview() && resolveNodeType(node.type) === "subproject";

    if (isSubProject) {
        return JSON.stringify({
            label: graph.plainLabel(node.label),
            description: (node.description || "").trim(),
            ...readViewerVisibility(node),
        });
    }

    const isOutput = !store.isOverview() && resolveNodeType(node.type) === "output";

    if (isOutput) {
        return JSON.stringify({
            label: graph.plainLabel(node.label),
            type: "output",
            notes: node.notes || "",
            tags: node.tags || [],
            targets: node.targets || [],
            ...readViewerVisibility(node),
        });
    }

    return JSON.stringify({
        label: graph.plainLabel(node.label),
        type: resolveNodeType(node.type || "feature"),
        notes: node.notes || "",
        tags: node.tags || [],
        sections: serializeSections(normalizeSections(node)),
        ...readViewerVisibility(node),
    });
}

function nodeHasFormChanges(nodeId = formNodeId || graph.selectedNodeId) {
    if (!nodeId || formNodeId !== nodeId) {
        return false;
    }
    const form = serializeNodeForm(nodeId);
    // Compare against the form snapshot taken when the editor opened — not the
    // graph model — so open/close without edits never looks like a change.
    return form !== null && formBaseline !== null && form !== formBaseline;
}

function syncNodeTypeUi(type) {
    ui.nodeType.value = type;
    ui.typePills.querySelectorAll("button").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.type === type);
    });
}

function setNodeType(type) {
    syncNodeTypeUi(type);
    const isOutput = type === "output" && !store.isOverview();
    setSubProjectEditorMode(false, isOutput);
    if (isOutput) {
        const existing = readOutputTargetsFromUi().filter((t) => t.slug);
        renderOutputTargets(existing.length ? existing : (graph.getNode(formNodeId)?.targets || []));
    }
    scheduleApply();
}

function persistCurrentGraph() {
    if (!store.data) {
        return;
    }
    store.applyGraphExport(graph.exportGraph());
}

function getGraphPayloadForView() {
    const current = store.getCurrentGraph();
    let edges = current.edges || [];
    const nodes = current.nodes || [];
    if (store.isOverview()) {
        edges = enhanceOverviewEdges(nodes, edges);
    }
    return {
        nodes,
        edges,
        groups: current.groups || [],
        groupEdges: current.groupEdges || [],
    };
}

function refreshOverviewModuleEdges() {
    if (!store.isOverview() || !graph.network) {
        return;
    }

    const positions = graph.network.getPositions() || {};
    const nodes = graph.nodes.get().map((node) => ({
        ...node,
        x: positions[node.id]?.x ?? node.x,
        y: positions[node.id]?.y ?? node.y,
    }));

    const edges = graph.edges.get()
        .filter((edge) => !isSynthesizedEdge(edge.id))
        .map((edge) => ({
            id: edge.id,
            from: edge.from,
            to: edge.to,
            dependency: edge.dependency,
        }));

    const enhanced = enhanceOverviewEdges(nodes, edges);
    enhanced.forEach((edge) => {
        graph.edges.update(graph.decorateEdge(edge));
    });
}

function getSelectedNodeIds() {
    return getGraphSelectionSnapshot().nodes;
}

async function createGroupFromSelection() {
    const nodeIds = getSelectedNodeIds();
    if (nodeIds.length < 2) {
        toast(t("toast.selectTwoToGroup"), "warning");
        return;
    }
    const defaultTitle = graph.plainLabel(graph.getNode(nodeIds[0])?.label) || "Group";
    const result = await showGroupDialog({
        title: "Create step group",
        defaultTitle,
        defaultColor: DEFAULT_GROUP_COLOR,
        colorPresets: GROUP_COLOR_PRESETS,
        confirmLabel: "Create group",
    });
    if (!result) {
        return;
    }
    pushHistoryBeforeChange();
    const group = graph.createGroup(result.title, nodeIds, result.color);
    if (group) {
        persistCurrentGraph();
        scheduleSave();
        toast(t("toast.groupCreated", { title: group.title }), "success");
    }
}

function ungroupFromSelection() {
    const nodeIds = getSelectedNodeIds();
    if (!nodeIds.length) {
        toast(t("toast.selectGroupedSteps"), "warning");
        return;
    }
    pushHistoryBeforeChange();
    if (graph.ungroupSelection(nodeIds)) {
        persistCurrentGraph();
        scheduleSave();
    }
}

function addOutputNode() {
    if (store.isOverview()) {
        toast(t("toast.exitInModuleOnly"), "warning");
        return;
    }
    pushHistoryBeforeChange();
    const center = graph.getCanvasCenter();
    graph.addNodeAt(center.x, center.y, {
        type: "output",
        label: "Module exit",
        targets: [],
        sections: [],
    });
    persistCurrentGraph();
    scheduleSave();
}

function readOutputTargetsFromUi() {
    const rows = ui.outputTargetsList?.querySelectorAll(".output-target-row") || [];
    return Array.from(rows).map((row) => ({
        slug: row.querySelector(".output-target-module")?.value || "",
        dependency: row.querySelector(".output-target-dep")?.value || "required",
    })).filter((target) => target.slug);
}

function renderOutputTargets(targets = []) {
    if (!ui.outputTargetsList) {
        return;
    }
    const currentSlug = store.getCurrentSlug();
    const modules = getModuleOptions(store.data, { excludeSlug: currentSlug });
    const rows = (targets.length ? targets : [{ slug: "", dependency: "required" }]);

    ui.outputTargetsList.innerHTML = rows.map((target, index) => `
        <div class="output-target-row" data-index="${index}">
            <select class="output-target-module" aria-label="Target module">
                <option value="">— Select module —</option>
                ${modules.map((mod) => `
                    <option value="${mod.slug}" ${mod.slug === target.slug ? "selected" : ""}>${mod.label}</option>
                `).join("")}
            </select>
            <select class="output-target-dep" aria-label="Dependency type">
                ${buildDependencyOptionsHtml(target.dependency || "required")}
            </select>
            <button type="button" class="btn btn-icon btn-ghost output-target-remove" title="Remove link" aria-label="Remove link">
                <i class="icon-x"></i>
            </button>
        </div>
    `).join("");

    ui.outputTargetsList.querySelectorAll(".output-target-module, .output-target-dep").forEach((el) => {
        el.addEventListener("change", scheduleApply);
    });
    ui.outputTargetsList.querySelectorAll(".output-target-remove").forEach((btn) => {
        btn.addEventListener("click", () => {
            btn.closest(".output-target-row")?.remove();
            scheduleApply();
            if (!ui.outputTargetsList.querySelector(".output-target-row")) {
                renderOutputTargets([]);
            }
        });
    });
}

function snapshotGraphCoords(graphData) {
    return (graphData?.nodes || [])
        .map((node) => ({
            id: node.id,
            x: snapLayoutCoord(node.x),
            y: snapLayoutCoord(node.y),
        }))
        .sort((left, right) => String(left.id).localeCompare(String(right.id)));
}

function loadCurrentView({ opening = false } = {}) {
    graph.selectedNodeId = null;
    graph.selectedNodeIds = [];
    graph.selectedEdgeId = null;
    formNodeId = null;
    formBaseline = null;
    graph.network?.unselectAll();

    const pruned = pruneCurrentGraphIfNeeded();
    graph.loadGraph(getGraphPayloadForView());
    if (pruned && !opening) {
        markDirty();
        if (getUserSettings().autoSave) {
            scheduleSave();
        }
    }
    if (store.isOverview()) {
        requestAnimationFrame(() => refreshOverviewModuleEdges());
    }
    updateViewUi();
    hideNodePanel();
    graph.resetEdgeMode(true);
    addEdgeMode = false;
    setEdgeModeActive(false);
}

function onGraphContentChanged() {
    persistCurrentGraph();
    if (store.isOverview()) {
        refreshOverviewModuleEdges();
    }
    if (formNodeId) {
        refreshModuleStepOrderEditor(formNodeId);
    }
    // Structural edits (add/remove nodes, links, groups) always count as unsaved work.
    markDirty();
    scheduleSave();
}

function pruneCurrentGraphIfNeeded() {
    if (!store.data) {
        return false;
    }
    const graphData = store.getCurrentGraph();
    const before = JSON.stringify({
        edges: graphData.edges || [],
        groupEdges: graphData.groupEdges || [],
    });
    const sanitized = sanitizeGraphEdges({
        nodes: graphData.nodes || [],
        edges: graphData.edges || [],
        groups: graphData.groups || [],
        groupEdges: graphData.groupEdges || [],
    });
    graphData.edges = sanitized.edges || [];
    graphData.groupEdges = sanitized.groupEdges || [];
    const after = JSON.stringify({
        edges: graphData.edges,
        groupEdges: graphData.groupEdges,
    });
    return before !== after;
}

function onLayoutOnlyChanged() {
    const before = JSON.stringify(snapshotGraphCoords(store.getCurrentGraph()));
    persistCurrentGraph();
    if (store.isOverview()) {
        refreshOverviewModuleEdges();
    }
    const after = JSON.stringify(snapshotGraphCoords(store.getCurrentGraph()));
    if (before === after) {
        return;
    }
    // Canvas reorganization only — persist quietly, never treat as unsaved content.
    scheduleLayoutSave();
}

function updateViewUi() {
    if (!currentProjectName || !store.data) {
        ui.overviewEmpty.classList.add("hidden");
        return;
    }

    const inOverview = store.isOverview();
    const slug = store.getCurrentSlug();
    const simple = store.isSimpleMainOnly?.() || false;
    const hasOverviewMap = (store.data?.overview?.nodes?.length || 0) > 0;

    ui.btnAddNode.classList.toggle("hidden", inOverview);
    ui.btnAddSubproject.classList.toggle("hidden", !inOverview);
    ui.btnAddOutput?.classList.toggle("hidden", inOverview || simple);
    ui.btnOverview.classList.toggle("hidden", simple || inOverview || !hasOverviewMap);

    const showBreadcrumb = currentProjectName && !simple;
    ui.breadcrumb.classList.toggle("hidden", !showBreadcrumb);

    if (showBreadcrumb) {
        ui.breadcrumbProject.textContent = currentProjectName;
        ui.btnNavOverview.classList.toggle("hidden", inOverview);
        ui.breadcrumbSepProject.classList.toggle("hidden", inOverview);
        ui.breadcrumbSepView.classList.toggle("hidden", inOverview);

        if (inOverview) {
            ui.breadcrumbCurrent.textContent = "Overview";
        } else if (slug) {
            ui.breadcrumbCurrent.textContent = store.getSubProjectMeta(slug).label || slug;
        }
    }

    const showOverviewEmpty = inOverview
        && !simple
        && (store.data?.overview?.nodes?.length || 0) === 0;
    ui.overviewEmpty.classList.toggle("hidden", !showOverviewEmpty);

    if (ui.panelTitle) {
        ui.panelTitle.textContent = inOverview ? "Test module" : "Test step editor";
    }
    if (ui.panelSub) {
        ui.panelSub.textContent = inOverview
            ? "Name, scope, and flow between test modules"
            : "Test data, UI targets, actions, and assertions";
    }

    graph.setAllowCanvasAddNode(!inOverview);
    graph.setLinkHandlesEnabled(!showOverviewEmpty);

    const overviewLegend = document.getElementById("overview-edge-legend");
    if (inOverview && !showOverviewEmpty) {
        const payload = getGraphPayloadForView();
        const { manual } = countOverviewModuleEdges(payload.nodes, payload.edges);
        overviewLegend?.classList.toggle("hidden", manual === 0);
        if (manual) {
            setStatus(
                `Overview — ${manual} module link(s). Drag modules to reshape curves.`,
            );
        } else {
            setStatus("Test map overview — double-click a module to open its flow");
        }
    } else {
        overviewLegend?.classList.add("hidden");
    }

    if (inOverview && showOverviewEmpty) {
        setStatus("Create test modules to organize your tests on Synthetix Platform");
    } else if (!inOverview && slug) {
        const label = store.getSubProjectMeta(slug).label || slug;
        setStatus(`${label} — build steps, link dependencies, drag + to connect`);
    } else if (!inOverview) {
        setStatus("Ready — pick or create a test scope");
    }

    syncScopeMetaPanel();
}

function commitNodeEdits(nodeId) {
    flushPendingApply();
    applyNodeChanges(nodeId);
    persistCurrentGraph();
    markDirty();
    if (getUserSettings().autoSave) {
        scheduleSave();
    }
}

async function navigateToOverview() {
    await runWithUnsavedGuard(async () => {
        persistCurrentGraph();
        store.navigateOverview();
        loadCurrentView();
    });
}

async function navigateToSubProject(slug) {
    if (!slug) {
        return;
    }
    await runWithUnsavedGuard(async () => {
        persistCurrentGraph();
        store.navigateSubProject(slug);
        loadCurrentView();
    });
}

function readViewerVisibilityFromUi(isSubProject) {
    if (isSubProject) {
        return {
            viewerShowDescription: ui.viewerLockDescription?.classList.contains("viewer-lock-hidden") !== true,
            viewerShowTags: true,
            viewerShowNotes: true,
        };
    }
    return {
        viewerShowTags: ui.viewerLockTags?.classList.contains("viewer-lock-hidden") !== true,
        viewerShowNotes: ui.viewerLockNotes?.classList.contains("viewer-lock-hidden") !== true,
        viewerShowDescription: true,
    };
}

function syncViewerLockButtons(node, isSubProject) {
    const visibility = readViewerVisibility(node);
    setViewerLockButton(ui.viewerLockTags, visibility.viewerShowTags, "Tags");
    setViewerLockButton(ui.viewerLockNotes, visibility.viewerShowNotes, "Notes");
    setViewerLockButton(ui.viewerLockDescription, visibility.viewerShowDescription, "Description");
    ui.viewerLockTags?.classList.toggle("hidden", isSubProject);
    ui.viewerLockNotes?.classList.toggle("hidden", isSubProject);
    ui.viewerLockDescription?.classList.toggle("hidden", !isSubProject);
}

function setSubProjectEditorMode(isSubProject, isOutput = false) {
    ui.subprojectBlock.classList.toggle("hidden", !isSubProject);
    ui.outputTargetsSection?.classList.toggle("hidden", !isOutput);
    ui.nodeTypeWrap.classList.toggle("hidden", isSubProject);
    ui.tagsSection.classList.toggle("hidden", isSubProject);
    ui.notesSection.classList.toggle("hidden", isSubProject);
    refreshIntegrationsUploadVisibility(isOutput);
    ui.dataBoard.classList.toggle("hidden", isSubProject || isOutput);
    refreshModuleStepOrderEditor();
}

async function refreshIntegrationFlags() {
    try {
        const [jira, xray] = await Promise.all([
            fetchJiraConfig().catch(() => ({ enabled: false })),
            fetchXrayConfig().catch(() => ({ enabled: false })),
        ]);
        integrationFlags = {
            jira: Boolean(jira?.enabled),
            xray: Boolean(xray?.enabled),
        };
    } catch {
        integrationFlags = { jira: false, xray: false };
    }
    const node = formNodeId ? graph.getNode(formNodeId) : null;
    const isOutput = node && !store.isOverview() && resolveNodeType(node.type) === "output";
    refreshIntegrationsUploadVisibility(isOutput);
    if (node) {
        refreshJiraLinkPanel(node);
    }
}

function getSelectedSyncKind() {
    return selectedSyncKind === "test" || selectedSyncKind === "bug"
        ? selectedSyncKind
        : "story";
}

function setSelectedSyncKind(kind) {
    selectedSyncKind = kind === "test" || kind === "bug" ? kind : "story";
    ui.syncKindPills?.querySelectorAll("[data-sync-kind]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.syncKind === selectedSyncKind);
    });
    if (ui.syncKindHint) {
        ui.syncKindHint.textContent = SYNC_KIND_HINTS[selectedSyncKind] || SYNC_KIND_HINTS.story;
    }
    const node = formNodeId ? graph.getNode(formNodeId) : null;
    const isOutput = node && !store.isOverview() && resolveNodeType(node.type) === "output";
    refreshIntegrationsUploadVisibility(Boolean(isOutput));
}

function collectModuleStepsPayload(moduleSlug) {
    const module = store.data?.subProjects?.[moduleSlug];
    if (!module) {
        return [];
    }
    return (module.nodes || [])
        .filter((n) => {
            const t = resolveNodeType(n.type);
            return t !== "output" && t !== "subproject";
        })
        .map((n) => ({
            id: n.id,
            label: graph.plainLabel(n.label) || n.id,
            type: resolveNodeType(n.type),
            notes: n.notes || "",
            runStatus: n.runStatus || "",
            sections: n.sections || [],
        }));
}

function listBugStepChoices(moduleSlug, currentNodeId = null) {
    const steps = collectModuleStepsPayload(moduleSlug);
    if (!steps.length && currentNodeId) {
        const node = graph.getNode(currentNodeId);
        if (node && resolveNodeType(node.type) !== "output") {
            return [{
                value: currentNodeId,
                label: graph.plainLabel(node.label) || currentNodeId,
                step: {
                    id: currentNodeId,
                    label: graph.plainLabel(node.label) || currentNodeId,
                    type: resolveNodeType(node.type),
                    notes: node.notes || "",
                    runStatus: node.runStatus || "",
                    sections: node.sections || [],
                },
            }];
        }
    }
    return steps.map((step) => ({
        value: step.id,
        label: `${step.label} (${step.type}${step.runStatus ? ` · ${step.runStatus}` : ""})`,
        step,
    }));
}

function refreshIntegrationsUploadVisibility(isOutput = false) {
    const showSection = !isOutput && (integrationFlags.jira || integrationFlags.xray);
    ui.integrationsUploadSection?.classList.toggle("hidden", !showSection);
    const kind = getSelectedSyncKind();
    const showJira = integrationFlags.jira && kind !== "test";
    const showXray = integrationFlags.xray && kind === "test";
    ui.btnJiraSync?.classList.toggle("hidden", !showJira);
    ui.btnXrayUpload?.classList.toggle("hidden", !showXray);
    ui.jiraLinkExisting?.classList.toggle("hidden", !integrationFlags.jira);
    ui.xrayLinkExisting?.classList.toggle("hidden", !integrationFlags.xray);
    ui.syncKindPills?.classList.toggle("hidden", !showSection);
    // Disable kinds that cannot run with current integrations
    ui.syncKindPills?.querySelectorAll("[data-sync-kind]").forEach((btn) => {
        const k = btn.dataset.syncKind;
        const enabled = k === "test" ? integrationFlags.xray : integrationFlags.jira;
        btn.disabled = !enabled;
        btn.classList.toggle("is-disabled", !enabled);
    });
}

function refreshJiraLinkPanel(node) {
    if (!integrationFlags.jira) {
        ui.jiraLinkedRow?.classList.add("hidden");
    } else {
        const key = (node?.jiraIssueKey || "").trim();
        if (ui.jiraIssueKey && document.activeElement !== ui.jiraIssueKey) {
            ui.jiraIssueKey.value = key;
        }
        if (ui.btnJiraSyncLabel) {
            ui.btnJiraSyncLabel.textContent = key ? "Update" : "Upload";
        }
        ui.btnJiraSync?.setAttribute(
            "title",
            key ? `Update ${key} in Jira` : "Create a Jira issue from this item",
        );
        ui.jiraLinkedRow?.classList.toggle("hidden", !key);
        if (ui.jiraBrowseLink) {
            ui.jiraBrowseLink.textContent = key || "";
            ui.jiraBrowseLink.href = "#";
            ui.jiraBrowseLink.onclick = async (event) => {
                event.preventDefault();
                if (!key) {
                    return;
                }
                try {
                    const result = await lookupJiraIssue(key);
                    const url = result?.issue?.browseUrl;
                    if (url) {
                        window.open(url, "_blank", "noopener,noreferrer");
                    } else {
                        toast("Could not resolve browse URL", "warning");
                    }
                } catch (error) {
                    toast(error.message || "Jira lookup failed", "error");
                }
            };
        }
    }
    refreshXrayLinkPanel(node);
    if (ui.jiraLinkHint) {
        ui.jiraLinkHint.textContent = "";
    }
}

function resolveXrayModuleContext(node) {
    if (!node || !store.data) {
        return null;
    }
    const isSubProject = store.isOverview() && resolveNodeType(node.type) === "subproject";
    if (isSubProject && node.slug) {
        const module = store.data.subProjects?.[node.slug];
        const key = (node.xrayTestKey || module?.meta?.xrayTestKey || "").trim();
        return { slug: node.slug, xrayTestKey: key, overviewNodeId: node.id };
    }
    if (!store.isOverview() && store.view) {
        const slug = store.view;
        const overviewNode = (store.data.overview?.nodes || []).find((n) => n.slug === slug);
        const module = store.data.subProjects?.[slug];
        const key = (overviewNode?.xrayTestKey || module?.meta?.xrayTestKey || "").trim();
        return { slug, xrayTestKey: key, overviewNodeId: overviewNode?.id || null };
    }
    return null;
}

function refreshXrayLinkPanel(node) {
    if (!integrationFlags.xray) {
        ui.xrayLinkedRow?.classList.add("hidden");
        return;
    }
    const ctx = resolveXrayModuleContext(node);
    const canUpload = Boolean(ctx?.slug);
    const kind = getSelectedSyncKind();
    ui.btnXrayUpload?.classList.toggle("hidden", !(canUpload && kind === "test"));
    const key = (ctx?.xrayTestKey || "").trim();
    if (ui.btnXraySyncLabel) {
        ui.btnXraySyncLabel.textContent = key ? "Update" : "Upload";
    }
    ui.btnXrayUpload?.setAttribute(
        "title",
        key
            ? `Update Xray Test ${key} for module ${ctx.slug}`
            : `Create one Xray Test for module ${ctx?.slug || ""} (all steps inside)`,
    );
    ui.xrayLinkedRow?.classList.toggle("hidden", !key);
    if (ui.xrayLinkedKey) {
        ui.xrayLinkedKey.textContent = key || "";
        ui.xrayLinkedKey.href = "#";
        ui.xrayLinkedKey.onclick = async (event) => {
            event.preventDefault();
            if (!key) {
                return;
            }
            if (!integrationFlags.jira) {
                toast(`Xray Test ${key} (enable Jira to open browse URL)`, "info");
                return;
            }
            try {
                const result = await lookupJiraIssue(key);
                const url = result?.issue?.browseUrl;
                if (url) {
                    window.open(url, "_blank", "noopener,noreferrer");
                } else {
                    toast("Could not resolve browse URL", "warning");
                }
            } catch (error) {
                toast(error.message || "Could not open Xray Test", "error");
            }
        };
    }
    if (ui.xrayTestKey && document.activeElement !== ui.xrayTestKey) {
        ui.xrayTestKey.value = key;
    }
}

function collectRelatedJiraKeys(nodeId) {
    const keys = new Set();
    const current = graph.getNode(nodeId);
    const currentKey = (current?.jiraIssueKey || "").trim().toUpperCase();
    const data = store.data;
    if (!data) {
        return [];
    }
    const addNodeKey = (n) => {
        const k = (n?.jiraIssueKey || "").trim().toUpperCase();
        if (k && k !== currentKey) {
            keys.add(k);
        }
    };
    (data.overview?.nodes || []).forEach(addNodeKey);
    Object.values(data.subProjects || {}).forEach((mod) => {
        (mod?.nodes || []).forEach(addNodeKey);
        const mk = (mod?.meta?.jiraIssueKey || "").trim().toUpperCase();
        if (mk && mk !== currentKey) {
            keys.add(mk);
        }
    });
    return [...keys].slice(0, 20);
}

function collectNodeDependencies(nodeId) {
    if (store.isOverview()) {
        return [];
    }
    const edges = store.getCurrentGraph()?.edges || graph.edges?.get?.() || [];
    const list = Array.isArray(edges) ? edges : [];
    const deps = [];
    list.forEach((edge) => {
        if (!edge) {
            return;
        }
        if (edge.to === nodeId || edge.from === nodeId) {
            const fromNode = graph.getNode(edge.from);
            const toNode = graph.getNode(edge.to);
            deps.push({
                from: graph.plainLabel(fromNode?.label || edge.from),
                to: graph.plainLabel(toNode?.label || edge.to),
                dependency: edge.dependency || "required",
            });
        }
    });
    return deps.slice(0, 20);
}

async function persistJiraIssueKey(nodeId, key) {
    const normalized = (key || "").trim().toUpperCase();
    const existing = graph.getNode(nodeId);
    if (!existing) {
        return;
    }
    // vis DataSet.update merges fields — omitting a key keeps the old value.
    // Always set explicitly so Unlink actually clears the link.
    const merged = {
        ...existing,
        jiraIssueKey: normalized || "",
    };
    graph.nodes.update(graph.decorateNode(merged));
    refreshJiraLinkPanel(graph.getNode(nodeId));
    persistCurrentGraph();
    markDirty();
    clearTimeout(saveTimer);
    saveTimer = null;
    await flushSave({ silent: true, refreshList: false });
}

async function syncCurrentNodeToJira() {
    const nodeId = formNodeId || graph.selectedNodeId;
    if (!nodeId) {
        return;
    }
    const kind = getSelectedSyncKind();
    if (kind === "test") {
        setSelectedSyncKind("test");
        await syncCurrentModuleToXray();
        return;
    }
    if (!integrationFlags.jira) {
        toast("Enable Jira in Settings → Integrations", "warning");
        return;
    }
    flushPendingApply();
    applyNodeChanges(nodeId);
    const node = graph.getNode(nodeId);
    if (!node) {
        return;
    }
    const isSubProject = store.isOverview() && resolveNodeType(node.type) === "subproject";
    const label = graph.plainLabel(node.label) || "Untitled";
    const moduleSlug = isSubProject
        ? (node.slug || "")
        : (store.isOverview() ? "" : (store.view || ""));
    let stepCount;
    if (isSubProject && moduleSlug && store.data?.subProjects?.[moduleSlug]) {
        stepCount = (store.data.subProjects[moduleSlug].nodes || []).filter((n) => {
            const t = resolveNodeType(n.type);
            return t !== "output";
        }).length;
    }

    const issueType = kind === "bug" ? "Bug" : "Story";
    let bugStep = null;
    if (kind === "bug" && !(node.jiraIssueKey || "").trim()) {
        const choices = listBugStepChoices(moduleSlug, isSubProject ? null : nodeId);
        if (!choices.length) {
            toast("No steps found to locate the bug. Open the module and add steps first.", "warning");
            return;
        }
        const pickedId = await showSelectDialog({
            title: "Where is the bug?",
            label: "Failing step",
            hint: "Choose the step that has the problem. Its data will be included in the Bug.",
            options: choices,
            defaultValue: choices[0].value,
            confirmLabel: "Create Bug",
            icon: "icon-bug",
        });
        if (pickedId == null) {
            return;
        }
        bugStep = choices.find((c) => c.value === pickedId)?.step || null;
        if (!bugStep) {
            toast("Select a step to continue", "warning");
            return;
        }
    }

    const moduleSteps = (kind === "story" && moduleSlug)
        ? collectModuleStepsPayload(moduleSlug)
        : [];

    const payload = {
        nodeId,
        scope: currentProjectName || "",
        label: kind === "bug" && bugStep
            ? `[Bug] ${bugStep.label} — ${label}`
            : label,
        type: resolveNodeType(node.type),
        tags: node.tags || [],
        notes: isSubProject ? (node.description || "") : (node.notes || ""),
        description: node.description || "",
        jiraIssueKey: (node.jiraIssueKey || "").trim(),
        runStatus: node.runStatus || "",
        module: moduleSlug,
        sections: isSubProject ? [] : (node.sections || []),
        targets: resolveNodeType(node.type) === "output" ? (node.targets || []) : undefined,
        stepCount,
        relatedIssueKeys: collectRelatedJiraKeys(nodeId),
        dependencies: collectNodeDependencies(nodeId),
        issueType,
        moduleSteps,
        bugStep,
    };

    if (ui.btnJiraSync) {
        ui.btnJiraSync.disabled = true;
    }
    if (ui.jiraLinkHint) {
        ui.jiraLinkHint.textContent = `Uploading ${issueType}…`;
    }
    try {
        const result = await syncJiraIssue(payload);
        const key = result?.jiraIssueKey || result?.issue?.key;
        if (!key) {
            throw new Error("Jira sync returned no issue key");
        }
        await persistJiraIssueKey(nodeId, key);
        const action = result?.action === "updated" ? "updated" : "created";
        toast(`Jira ${issueType} ${key} ${action}`, "success");
        if (ui.jiraLinkHint) {
            ui.jiraLinkHint.textContent = action === "updated"
                ? `Updated ${key}`
                : `Created ${issueType} ${key}`;
        }
        setStatus(`Jira ${key} ${action}`);
    } catch (error) {
        toast(error.message || "Jira upload failed", "error");
        if (ui.jiraLinkHint) {
            ui.jiraLinkHint.textContent = error.message || "Upload failed";
        }
    } finally {
        if (ui.btnJiraSync) {
            ui.btnJiraSync.disabled = false;
        }
    }
}

async function linkExistingJiraIssue() {
    const nodeId = formNodeId || graph.selectedNodeId;
    if (!nodeId) {
        return;
    }
    const key = (ui.jiraIssueKey?.value || "").trim().toUpperCase();
    if (!key) {
        toast("Enter a Jira issue key (e.g. PROJ-12)", "warning");
        return;
    }
    if (ui.btnJiraLink) {
        ui.btnJiraLink.disabled = true;
    }
    try {
        const result = await lookupJiraIssue(key);
        const issue = result?.issue;
        if (!issue?.key) {
            throw new Error("Issue not found");
        }
        await persistJiraIssueKey(nodeId, issue.key);
        toast(`Linked to ${issue.key}`, "success");
        if (ui.jiraLinkHint) {
            ui.jiraLinkHint.textContent = issue.summary
                ? `${issue.key}: ${issue.summary}`
                : `Linked ${issue.key}`;
        }
        if (ui.jiraLinkExisting) {
            ui.jiraLinkExisting.open = false;
        }
    } catch (error) {
        toast(error.message || "Could not link issue", "error");
        if (ui.jiraLinkHint) {
            ui.jiraLinkHint.textContent = error.message || "Link failed";
        }
    } finally {
        if (ui.btnJiraLink) {
            ui.btnJiraLink.disabled = false;
        }
    }
}

async function unlinkJiraIssue() {
    const nodeId = formNodeId || graph.selectedNodeId;
    if (!nodeId) {
        return;
    }
    await persistJiraIssueKey(nodeId, "");
    if (ui.jiraIssueKey) {
        ui.jiraIssueKey.value = "";
    }
    toast("Jira link removed", "success");
}

async function unlinkXrayModule() {
    const nodeId = formNodeId || graph.selectedNodeId;
    const node = nodeId ? graph.getNode(nodeId) : null;
    const ctx = resolveXrayModuleContext(node);
    if (!ctx?.slug) {
        toast("Select a module (or a step inside it) to unlink Xray", "warning");
        return;
    }
    await persistXrayModuleKey(ctx.slug, "", ctx.overviewNodeId);
    refreshXrayLinkPanel(node);
    refreshJiraLinkPanel(node);
    toast("Xray link removed", "success");
    if (ui.jiraLinkHint) {
        ui.jiraLinkHint.textContent = "Xray link removed (local only)";
    }
}

async function persistXrayModuleKey(slug, key, overviewNodeId = null) {
    const normalized = (key || "").trim().toUpperCase();
    if (!slug || !store.data?.subProjects?.[slug]) {
        return;
    }
    const module = store.data.subProjects[slug];
    module.meta = { ...(module.meta || {}) };
    if (normalized) {
        module.meta.xrayTestKey = normalized;
    } else {
        delete module.meta.xrayTestKey;
    }
    const overviewId = overviewNodeId
        || (store.data.overview?.nodes || []).find((n) => n.slug === slug)?.id;
    if (overviewId) {
        const ov = (store.data.overview?.nodes || []).find((n) => n.id === overviewId);
        if (ov) {
            if (normalized) {
                ov.xrayTestKey = normalized;
            } else {
                delete ov.xrayTestKey;
            }
        }
        if (store.isOverview() && graph.getNode(overviewId)) {
            const existing = graph.getNode(overviewId);
            graph.nodes.update(graph.decorateNode({
                ...existing,
                xrayTestKey: normalized || "",
            }));
        }
    }
    persistCurrentGraph();
    markDirty();
    // Refresh chip immediately — do not block UI on save.
    const node = formNodeId ? graph.getNode(formNodeId) : null;
    if (node) {
        refreshXrayLinkPanel(node);
        refreshJiraLinkPanel(node);
    } else if (store.isOverview() && overviewId && graph.getNode(overviewId)) {
        refreshXrayLinkPanel(graph.getNode(overviewId));
    }
    clearTimeout(saveTimer);
    saveTimer = null;
    flushSave({ silent: true, refreshList: false }).catch(() => {});
}

async function syncCurrentModuleToXray() {
    if (!integrationFlags.xray) {
        toast("Enable Xray in Settings → Integrations", "warning");
        return;
    }
    if (!currentProjectName) {
        toast(t("toast.openScopeFirst"), "warning");
        return;
    }
    flushPendingApply();
    applyNodeChanges();
    persistCurrentGraph();

    const nodeId = formNodeId || graph.selectedNodeId;
    const node = nodeId ? graph.getNode(nodeId) : null;
    const ctx = resolveXrayModuleContext(node);
    if (!ctx?.slug) {
        toast("Select a module (or a step inside a module) to upload to Xray", "warning");
        return;
    }

    if (ui.btnXrayUpload) {
        ui.btnXrayUpload.disabled = true;
    }
    if (ui.jiraLinkHint) {
        ui.jiraLinkHint.textContent = "Creating Xray Test with steps…";
    }
    try {
        const result = await syncXrayModule(currentProjectName, ctx.slug);
        const key = result?.xrayTestKey || result?.testKeys?.[ctx.slug] || "";
        if (key) {
            await persistXrayModuleKey(ctx.slug, key, ctx.overviewNodeId);
        } else {
            const data = await fetchProject(currentProjectName);
            store.load(data, currentProjectName);
            loadCurrentView();
            if (nodeId && graph.getNode(nodeId)) {
                graph.network?.selectNodes([nodeId]);
                showNodeEditor(nodeId);
            }
        }
        const action = result?.action === "updated" ? "updated" : "created";
        toast(`Xray Test ${key || ""} ${action}`.trim(), "success");
        if (ui.jiraLinkHint) {
            ui.jiraLinkHint.textContent = key
                ? `Xray Test ${key} ${action} — open it in Jira to see Test Steps + Data`
                : `Xray module ${action}`;
        }
        setStatus(`Xray ${key || ctx.slug} ${action}`);
        // Force chip refresh even if selected node is a step inside the module
        const refreshed = nodeId ? graph.getNode(nodeId) : null;
        refreshXrayLinkPanel(refreshed || node);
    } catch (error) {
        toast(error.message || "Xray upload failed", "error");
        if (ui.jiraLinkHint) {
            ui.jiraLinkHint.textContent = error.message || "Xray upload failed";
        }
    } finally {
        if (ui.btnXrayUpload) {
            ui.btnXrayUpload.disabled = false;
        }
    }
}

async function linkExistingXrayTest() {
    const nodeId = formNodeId || graph.selectedNodeId;
    const node = nodeId ? graph.getNode(nodeId) : null;
    const ctx = resolveXrayModuleContext(node);
    if (!ctx?.slug) {
        toast("Select a module (or a step inside it) to link an Xray Test", "warning");
        return;
    }
    const key = (ui.xrayTestKey?.value || "").trim().toUpperCase();
    if (!key) {
        toast("Enter an Xray Test key (e.g. PROJ-55)", "warning");
        return;
    }
    if (ui.btnXrayLink) {
        ui.btnXrayLink.disabled = true;
    }
    try {
        if (integrationFlags.jira) {
            const result = await lookupJiraIssue(key);
            const issue = result?.issue;
            if (!issue?.key) {
                throw new Error("Issue not found");
            }
            await persistXrayModuleKey(ctx.slug, issue.key, ctx.overviewNodeId);
            toast(`Linked Xray Test ${issue.key}`, "success");
            if (ui.jiraLinkHint) {
                ui.jiraLinkHint.textContent = issue.summary
                    ? `Xray ${issue.key}: ${issue.summary}`
                    : `Linked Xray ${issue.key}`;
            }
        } else {
            await persistXrayModuleKey(ctx.slug, key, ctx.overviewNodeId);
            toast(`Linked Xray Test ${key}`, "success");
        }
        refreshXrayLinkPanel(graph.getNode(nodeId) || node);
        if (ui.xrayLinkExisting) {
            ui.xrayLinkExisting.open = false;
        }
    } catch (error) {
        toast(error.message || "Could not link Xray Test", "error");
        if (ui.jiraLinkHint) {
            ui.jiraLinkHint.textContent = error.message || "Link failed";
        }
    } finally {
        if (ui.btnXrayLink) {
            ui.btnXrayLink.disabled = false;
        }
    }
}

function bindIntegrationsUploadPanel() {
    ui.syncKindPills?.querySelectorAll("[data-sync-kind]").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (btn.disabled) {
                toast(
                    btn.dataset.syncKind === "test"
                        ? "Enable Xray in Settings → Integrations"
                        : "Enable Jira in Settings → Integrations",
                    "warning",
                );
                return;
            }
            setSelectedSyncKind(btn.dataset.syncKind);
            const node = formNodeId ? graph.getNode(formNodeId) : null;
            if (node) {
                refreshJiraLinkPanel(node);
            }
        });
    });
    setSelectedSyncKind(selectedSyncKind);

    ui.btnJiraSync?.addEventListener("click", () => syncCurrentNodeToJira());
    ui.btnJiraLink?.addEventListener("click", () => linkExistingJiraIssue());
    ui.btnJiraUnlink?.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        unlinkJiraIssue();
    });
    ui.btnXrayUpload?.addEventListener("click", () => {
        setSelectedSyncKind("test");
        syncCurrentModuleToXray();
    });
    ui.btnXrayUnlink?.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        unlinkXrayModule();
    });
    ui.btnXrayLink?.addEventListener("click", () => linkExistingXrayTest());
    ui.jiraIssueKey?.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            linkExistingJiraIssue();
        }
    });
    ui.xrayTestKey?.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            linkExistingXrayTest();
        }
    });
}

function applyNodeChanges(nodeId = formNodeId || graph.selectedNodeId) {
    if (!nodeId) {
        return;
    }

    const node = graph.getNode(nodeId);
    const isSubProject = store.isOverview() && resolveNodeType(node?.type) === "subproject";
    const isOutput = !store.isOverview() && resolveNodeType(node?.type) === "output";

    const viewerVisibility = readViewerVisibilityFromUi(isSubProject);

    if (isOutput) {
        graph.updateNode(nodeId, {
            label: ui.nodeLabel.value.trim() || "Module exit",
            type: "output",
            notes: ui.nodeNotes.value,
            tags: tagInput.getTags(),
            targets: readOutputTargetsFromUi(),
            sections: [],
            ...viewerVisibility,
        }, { quiet: true });
        refreshNodeReader(nodeId);
        return;
    }

    if (isSubProject) {
        const label = ui.nodeLabel.value.trim() || "Unnamed";
        const description = ui.subprojectDesc.value.trim();
        store.updateSubProjectNode(nodeId, { label, description });
        graph.updateNode(nodeId, {
            label,
            description,
            notes: "",
            sections: [],
            ...viewerVisibility,
        }, { quiet: true });
        refreshNodeReader(nodeId);
        return;
    }

    graph.updateNode(nodeId, {
        label: ui.nodeLabel.value.trim() || "Unnamed",
        type: ui.nodeType.value,
        tags: tagInput.getTags(),
        notes: ui.nodeNotes.value,
        sections: fieldEditor.getData(),
        ...viewerVisibility,
    }, { quiet: true });

    refreshNodeReader(nodeId);
}

function getLaunchParams() {
    const params = new URLSearchParams(window.location.search);
    return {
        project: params.get("project") || "",
        sub: params.get("sub") || "",
        node: params.get("node") || "",
        view: params.get("view") || "",
    };
}

function clearLaunchParams() {
    if (window.location.search) {
        window.history.replaceState({}, "", window.location.pathname);
    }
}

function restoreLaunchContext({ sub, node, view }) {
    if (view === "overview") {
        store.navigateOverview();
        loadCurrentView();
    } else if (sub && store.data?.subProjects?.[sub]) {
        store.navigateSubProject(sub);
        loadCurrentView();
    }

    if (node && graph.getNode(node)) {
        graph.network.selectNodes([node]);
        showNodeEditor(node);
    }

    clearLaunchParams();
}

async function persistScopeLayout(layout, scopeNames = null) {
    const names = scopeNames || (await fetchProjects()).map((project) => project.name);
    scopeLayout = normalizeScopeLayout(layout, names);
    try {
        scopeLayout = await saveScopeLayout(scopeLayout);
    } catch (error) {
        toast(error.message || t("toast.layoutSaveFailed"), "error");
    }
    return scopeLayout;
}

function renderScopeListUi(projects, activeName = currentProjectName) {
    if (!ui.projectList) {
        return;
    }

    const hasFolders = layoutHasFolders(scopeLayout);
    const hintEl = document.querySelector(".scope-list-toolbar-hint");
    if (hintEl) {
        hintEl.classList.toggle("hidden", hasFolders);
    }

    if (projects.length === 0 && !hasFolders) {
        ui.projectList.innerHTML = `
            <div class="empty-state">
                <i class="icon-inbox"></i>
                <p>${t("sidebar.noScopesYet")}</p>
                <p class="empty-state-hint">${t("sidebar.noScopesHint")}</p>
            </div>`;
        return;
    }

    scopeLayout = renderScopeListTree({
        container: ui.projectList,
        projects,
        layout: scopeLayout,
        activeName,
        renderScopeStatusBadgeHtml,
        getProjectScopeStatus,
    });

    bindScopeListInteractions({
        container: ui.projectList,
        layout: scopeLayout,
        onOpenScope: openProject,
        onLayoutChange: async (nextLayout) => {
            await persistScopeLayout(nextLayout);
            renderScopeListUi(projects, activeName);
        },
        onRenameFolder: async (folderId, currentLabel) => {
            const nextLabel = await showPromptDialog({
                title: t("folder.renameTitle"),
                label: t("folder.newLabel"),
                defaultValue: currentLabel,
                confirmLabel: t("common.save"),
            });
            if (!nextLabel?.trim()) {
                return;
            }
            await persistScopeLayout(renameFolderInLayout(scopeLayout, folderId, nextLabel));
            renderScopeListUi(projects, activeName);
        },
        onDeleteFolder: async (folderId) => {
            const confirmed = await showConfirmDialog({
                title: t("folder.deleteTitle"),
                message: t("folder.deleteMessage"),
                confirmLabel: t("folder.deleteConfirm"),
                cancelLabel: t("common.cancel"),
                danger: true,
                icon: "icon-trash-2",
            });
            if (!confirmed) {
                return;
            }
            await persistScopeLayout(deleteFolderFromLayout(scopeLayout, folderId));
            renderScopeListUi(projects, activeName);
        },
        runWithUnsavedGuard,
    });
}

async function createScopeFolder() {
    ensureSidebarExpanded();
    const label = await showPromptDialog({
        title: t("folder.newTitle"),
        label: t("folder.newLabel"),
        defaultValue: t("folder.newDefault"),
        confirmLabel: t("common.create"),
    });
    if (!label?.trim()) {
        return;
    }
    const projects = await fetchProjects();
    const folderLayout = createFolderInLayout(scopeLayout, label, 0);
    await persistScopeLayout(folderLayout, projects.map((project) => project.name));
    renderScopeListUi(projects, currentProjectName);
    const folderEl = ui.projectList?.querySelector(".scope-folder");
    folderEl?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    toast(t("folder.created"), "success");
}

async function refreshProjectList(activeName = currentProjectName) {
    const [projects, layout] = await Promise.all([
        fetchProjects(),
        fetchScopeLayout().catch(() => createEmptyLayout()),
    ]);
    scopeLayout = normalizeScopeLayout(layout, projects.map((project) => project.name));
    renderScopeListUi(projects, activeName);
}

async function openProject(name, { force = false, description = "", revive = false } = {}) {
    const outgoingName = currentProjectName;
    const switchingAway = outgoingName && outgoingName !== name;

    if (!force && switchingAway && isUnsaved()) {
        const allowed = await confirmLeaveUnsaved();
        if (!allowed) {
            return;
        }
    }

    if (outgoingName && store.data) {
        flushPendingApply();
        applyNodeChanges();
        persistCurrentGraph();
        if (switchingAway) {
            await flushSave({ silent: true, refreshList: false });
        }
    }

    cancelPendingSave();
    formNodeId = null;
    formBaseline = null;
    lastDeselectedNodeId = null;
    historyCapturedForEdit = false;
    editorDirty = false;
    popupManuallyClosed = false;
    graph.network?.unselectAll();
    hideNodePanel();

    currentProjectName = name;
    reviveNextSave = revive;
    sessionStorage.setItem("qa-active-project", name);
    ui.currentProjectTitle.textContent = name;
    setSaveState("saved");
    setGraphEmptyVisible(false);
    setToolbarEnabled(true);
    setProjectActionsVisible(true);

    const data = await fetchProject(name);
    currentProjectDescription = data.meta?.description || description || "";
    store.load(data, name);
    if (store.data?.meta) {
        const status = normalizeScopeStatus(store.data.meta);
        store.data.meta.scopeStatus = status;
        store.data.meta.verified = isScopeComplete(status);
    }
    history.clear();
    loadCurrentView({ opening: true });
    await graph.awaitLayoutSettled();
    persistCurrentGraph();
    if (pruneCurrentGraphIfNeeded()) {
        dirty = true;
        updateDirtyUi();
    }
    if (dirty) {
        const ok = await flushSave({ silent: true, refreshList: false, opening: true });
        if (ok) {
            markClean();
        }
    } else {
        markClean();
    }
    history.remember(snapshotFromStore());
    updateHistoryButtons();
    setExportModalActiveScope(name);
    syncScopeMetaPanel();
    syncScopeStatusUi();
    refreshChangelogUi();
    await refreshProjectList(name);
}

async function openExportDialog({ tab = "export" } = {}) {
    try {
        const projects = await fetchProjects();
        openExportModal({ projects, activeName: currentProjectName || "", tab });
    } catch (error) {
        toast(error.message, "error");
    }
}

async function handleExcelExport({ scopes, options }) {
    if (currentProjectName && scopes.includes(currentProjectName) && isUnsaved()) {
        await flushSave({ silent: true, refreshList: false });
    }
    await downloadExcelExport({ scopes, options });
}

async function handleTeamBundleExport({ scopes = null } = {}) {
    if (currentProjectName && store.data) {
        await flushSave({ silent: true, refreshList: false });
    }
    await downloadTeamBundleExport({ scopes });
}

async function handleTeamBundleImport(file) {
    const preview = await uploadBundleForReview(file);
    openBundleReview(preview);
}

async function handleWorkspaceMerge(preview) {
    openBundleReview(preview);
}

async function createProjectFromModal(event) {
    event.preventDefault();
    const rawName = document.getElementById("project-name-input").value;
    const description = document.getElementById("project-desc-input").value.trim();
    const templateKey = document.getElementById("project-template-input")?.value || "empty";
    const name = normalizeProjectName(rawName);

    if (!isValidProjectName(name)) {
        toast(t("toast.invalidName"), "error");
        return;
    }

    closeModal();
    try {
        const payload = buildScopeFromTemplate(templateKey, name, description);
        await saveProject(name, payload, { revive: true });
        scopeLayout = addScopeToLayout(scopeLayout, name);
        await persistScopeLayout(scopeLayout);
        currentProjectDescription = description;
        await openProject(name, { force: true, description, revive: true });
        const templateSuffix = templateKey === "empty"
            ? ""
            : t(`template.${templateKey}`);
        logScopeActivity(`Scope created${templateSuffix}.`);
        toast(t("toast.scopeCreated", { name, suffix: templateSuffix }), "success");
    } catch (error) {
        toast(error.message || t("toast.createScopeFailed"), "error");
    }
}

async function saveCurrentProject() {
    if (!currentProjectName) {
        toast(t("toast.openOrCreateScopeFirst"), "warning");
        return;
    }

    await saveChain;
    flushPendingApply();
    clearTimeout(saveTimer);
    clearTimeout(layoutSaveTimer);
    saveTimer = null;
    layoutSaveTimer = null;

    const ok = await flushSave({ silent: false, notify: true, refreshList: true });
    if (ok) {
        markClean();
        toast(t("toast.scopeSaved"), "success");
        setStatus("All changes saved");
    }
}

function toggleAddEdgeMode() {
    if (!currentProjectName) {
        toast(t("toast.openScopeFirst"), "warning");
        return;
    }

    addEdgeMode = !addEdgeMode;
    graph.setAddEdgeMode(addEdgeMode);
}

async function handleCanvasDeselect(wasNodeId) {
    await saveChain;
    await new Promise((resolve) => setTimeout(resolve, 0));

    const selection = graph.getSelection();
    if (selection.nodes.length > 0 || selection.edges.length > 0) {
        return;
    }

    if (!wasNodeId) {
        formNodeId = null;
        formBaseline = null;
        popupManuallyClosed = false;
        hideNodePanel();
        return;
    }

    // Unapplied form edits, or Edit-section changes not yet saved to disk.
    const hasUnsavedEdits = nodeHasFormChanges(wasNodeId) || (editorDirty && isUnsaved());

    if (!hasUnsavedEdits) {
        formNodeId = null;
        formBaseline = null;
        popupManuallyClosed = false;
        hideNodePanel();
        return;
    }

    if (!getUserSettings().confirmBeforeLeave) {
        if (nodeHasFormChanges(wasNodeId)) {
            applyNodeChanges(wasNodeId);
            persistCurrentGraph();
        }
        scheduleSave();
        formNodeId = null;
        formBaseline = null;
        popupManuallyClosed = false;
        hideNodePanel();
        return;
    }

    const choice = await showUnsavedDialog();
    if (choice === "cancel") {
        // Keep the Edit panel open without resetting editorDirty / form baseline.
        graph.network.selectNodes([wasNodeId]);
        formNodeId = wasNodeId;
        showNodePanel();
        return;
    }
    if (choice === "save") {
        if (nodeHasFormChanges(wasNodeId)) {
            applyNodeChanges(wasNodeId);
            persistCurrentGraph();
        }
        const ok = await flushSave({ silent: false, notify: true, refreshList: false });
        if (!ok) {
            graph.network.selectNodes([wasNodeId]);
            formNodeId = wasNodeId;
            showNodePanel();
            return;
        }
        editorDirty = false;
    }
    if (choice === "discard") {
        editorDirty = false;
        await reloadCurrentProjectFromDisk();
    }

    formNodeId = null;
    formBaseline = null;
    popupManuallyClosed = false;
    hideNodePanel();
}

function showMultiNodeEditor(nodeIds) {
    formNodeId = null;
    formBaseline = null;
    editorDirty = false;
    popupManuallyClosed = false;
    showMultiSelectPanel(nodeIds.length);
    setStatus(`${nodeIds.length} steps selected — Ctrl+click to adjust, Delete to remove`);
}

async function addSubProject() {
    if (!store.isOverview()) {
        return;
    }

    const name = await showPromptDialog({
        title: t("dialog.newModuleTitle"),
        label: t("dialog.newModuleLabel"),
        placeholder: t("dialog.newModuleLabel"),
        hint: t("dialog.newModuleHint"),
        confirmLabel: t("dialog.newModuleConfirm"),
        icon: "icon-folder-plus",
    });
    if (!name?.trim()) {
        return;
    }

    try {
        persistCurrentGraph();
        pushHistoryBeforeChange();
        const slug = store.createSubProject(name.trim());
        const node = store.data.overview.nodes.find((n) => n.slug === slug);
        if (node) {
            const center = graph.getCanvasCenter();
            node.x = center.x;
            node.y = center.y;
        }
        loadCurrentView();

        if (node) {
            graph.network.selectNodes([node.id]);
            showNodeEditor(node.id);
        }

        markDirty();
        scheduleSave();
        toast(t("toast.moduleCreated", { name: name.trim() }), "success");
    } catch (error) {
        toast(error.message, "error");
    }
}

function getModuleSlugForStepOrder(nodeId = graph.selectedNodeId) {
    if (store.isOverview()) {
        const node = graph.getNode(nodeId);
        return resolveNodeType(node?.type) === "subproject" ? (node?.slug || null) : null;
    }
    return store.getCurrentSlug() || null;
}

function getOrderedStepsForModule(slug) {
    const module = slug ? store.data?.subProjects?.[slug] : null;
    if (!module) {
        return [];
    }
    const nodeOrder = module.meta?.nodeOrder || null;
    return orderModuleSteps(module.nodes || [], module.edges || [], nodeOrder).map((step) => ({
        id: step.id,
        label: graph.plainLabel(step.label) || step.label || "Unnamed",
        type: step.type || "step",
    }));
}

function refreshModuleStepOrderEditor(nodeId = graph.selectedNodeId) {
    const slug = getModuleSlugForStepOrder(nodeId);
    const show = Boolean(slug);
    ui.moduleStepOrderBlock?.classList.toggle("hidden", !show);

    if (!show || !ui.moduleStepOrderList) {
        return;
    }

    const steps = getOrderedStepsForModule(slug);
    renderEditableStepOrderList(ui.moduleStepOrderList, steps, {
        onReorder: (order) => {
            const module = store.data?.subProjects?.[slug];
            if (!module) {
                return;
            }
            module.meta = module.meta || {};
            module.meta.nodeOrder = order;
            markDirty();
            scheduleSave();
            refreshModuleStepOrderEditor(nodeId);
            refreshNodeReader(nodeId);
            toast(t("toast.stepOrderUpdated"), "success");
        },
        onOpenStep: async (stepId) => {
            if (store.isOverview() && slug) {
                await navigateToSubProject(slug);
            }
            graph.network.selectNodes([stepId]);
            showNodeEditor(stepId);
        },
    });
}

function getOverviewModulesOrdered(data) {
    const overview = data?.overview || {};
    const modules = (overview.nodes || []).filter((node) => resolveNodeType(node.type) === "subproject");
    return orderOverviewModules(modules, overview.nodeOrder || null).map((node) => ({
        id: node.id,
        slug: node.slug,
        label: graph.plainLabel(node.label) || node.label || "Unnamed",
    }));
}

function refreshNodeReader(nodeId = graph.selectedNodeId) {
    const readerEl = document.getElementById("node-reader-inline");
    const readPageLink = document.getElementById("btn-open-read-page");
    const readable = graph.getReadableNode(nodeId);

    if (!readable) {
        readerEl.innerHTML = "";
        if (readPageLink) {
            readPageLink.href = "#";
        }
        return;
    }

    let orderedSteps = [];
    let overviewModules = [];
    let canReorderModules = false;
    let stepNumber = null;
    let totalSteps = null;

    if (readable.type === "subproject" && readable.slug) {
        orderedSteps = getOrderedStepsForModule(readable.slug);
        if (store.isOverview()) {
            overviewModules = getOverviewModulesOrdered(store.data);
            canReorderModules = overviewModules.length > 1;
        }
    } else if (!store.isOverview() && readable.type !== "output") {
        const currentSlug = store.getCurrentSlug();
        const module = currentSlug ? store.data?.subProjects?.[currentSlug] : null;
        if (module) {
            const nodeOrder = module.meta?.nodeOrder || null;
            const position = getStepPosition(nodeId, module.nodes || [], module.edges || [], nodeOrder);
            stepNumber = position.stepNumber;
            totalSteps = position.totalSteps;
        }
    }

    renderNodeReader(readerEl, readable, {
        projectName: currentProjectName || "",
        orderedSteps,
        overviewModules,
        canReorderModules,
        stepNumber,
        totalSteps,
        moduleOptions: getModuleOptions(store.data, { excludeSlug: store.getCurrentSlug() }),
        onOpenModule: (slug) => navigateToSubProject(slug),
        onOpenStep: async (stepId) => {
            if (readable.type === "subproject" && readable.slug) {
                await navigateToSubProject(readable.slug);
            }
            graph.network.selectNodes([stepId]);
            showNodeEditor(stepId);
            setPanelTab("read");
            refreshNodeReader(stepId);
        },
        onReorderModules: (order) => {
            if (!store.data?.overview) {
                return;
            }
            store.data.overview.nodeOrder = order;
            markDirty();
            scheduleSave();
            refreshNodeReader(nodeId);
            toast(t("toast.moduleOrderUpdated"), "success");
        },
        onCopied: (message, type) => toast(message, type || "success"),
    });

    if (readPageLink) {
        if (readable.type === "subproject") {
            readPageLink.classList.add("hidden");
            readPageLink.href = "#";
        } else {
            readPageLink.classList.remove("hidden");
        }
    }

    if (readPageLink && currentProjectName && readable.type !== "subproject") {
        const params = new URLSearchParams({
            project: currentProjectName,
            node: String(nodeId),
        });
        if (store.getCurrentSlug()) {
            params.set("sub", store.getCurrentSlug());
        }
        readPageLink.href = `read.html?${params.toString()}`;
    }
}

function openReadView() {
    if (!graph.selectedNodeId) {
        toast(t("toast.selectStepFirst"), "warning");
        return;
    }
    showNodePanel();
    setPanelTab("read");
    refreshNodeReader();
}

function setDependencyUi(type) {
    const dep = resolveDependency(type);
    const meta = getDependencyMeta(dep);
    document.getElementById("dep-hint").textContent = meta.hint;
    document.querySelectorAll("#dep-pills button").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.dep === dep);
    });
}

function bindDependencyPills() {
    document.querySelectorAll("#dep-pills button").forEach((btn) => {
        btn.onclick = () => {
            const groupEdgeId = graph.selectedGroupEdgeId;
            if (groupEdgeId) {
                graph.updateGroupEdgeDependency(groupEdgeId, btn.dataset.dep);
                setDependencyUi(btn.dataset.dep);
                scheduleSave();
                return;
            }
            const edgeId = graph.selectedEdgeId;
            if (!edgeId) {
                return;
            }
            graph.updateEdgeDependency(edgeId, btn.dataset.dep);
            setDependencyUi(btn.dataset.dep);
            scheduleSave();
        };
    });
}

function initDependencyUi() {
    const dep = getUserSettings().defaultDependency || "required";
    document.getElementById("default-dependency").innerHTML = buildDependencyOptionsHtml(dep);
    document.getElementById("dep-pills").innerHTML = buildDependencyPillsHtml("required");
    graph.setDefaultDependency(dep);
    bindDependencyPills();
}

function showGroupEdgeEditor(edgeId) {
    const edge = graph.getGroupEdge(edgeId);
    if (!edge) {
        return;
    }

    graph.selectedGroupEdgeId = edgeId;
    graph.syncSelectedGroupEdge?.();
    graph.selectedEdgeId = null;
    showEdgePanel();
    ui.edgeCrossModulePanel?.classList.add("hidden");
    ui.edgeNormalPanel?.classList.remove("hidden");

    document.getElementById("edge-from-label").textContent = graph.endpointLabel(edge.from);
    document.getElementById("edge-to-label").textContent = graph.endpointLabel(edge.to);
    setDependencyUi(edge.dependency || "required");
    document.getElementById("btn-delete-group-edge")?.classList.remove("hidden");
}

function showEdgeEditor(edgeId) {
    graph.selectedGroupEdgeId = null;
    document.getElementById("btn-delete-group-edge")?.classList.add("hidden");
    const edge = graph.getEdge(edgeId);
    if (!edge) {
        return;
    }

    showEdgePanel();

    if (isSynthesizedEdge(edgeId)) {
        ui.edgeCrossModulePanel?.classList.remove("hidden");
        ui.edgeNormalPanel?.classList.add("hidden");
        const fromNode = graph.getNode(edge.from);
        const toNode = graph.getNode(edge.to);
        const outputLabel = edge.outputLabel || "Module exit";
        const dep = getDependencyMeta(edge.dependency || "required").label;
        const fromName = edge.fromLabel || graph.plainLabel(fromNode?.label) || edge.fromSlug || "?";
        const toName = edge.toLabel || graph.plainLabel(toNode?.label) || edge.toSlug || "?";
        if (ui.edgeCrossModuleText) {
            ui.edgeCrossModuleText.innerHTML = `
                <strong>${outputLabel}</strong><br>
                <em>${fromName}</em> → <em>${toName}</em>
                <span class="edge-cross-module-dep">(${dep})</span>`;
        }
        return;
    }

    ui.edgeCrossModulePanel?.classList.add("hidden");
    ui.edgeNormalPanel?.classList.remove("hidden");

    const fromNode = graph.getNode(edge.from);
    const toNode = graph.getNode(edge.to);

    document.getElementById("edge-from-label").textContent =
        graph.plainLabel(fromNode?.label) || String(edge.from);
    document.getElementById("edge-to-label").textContent =
        graph.plainLabel(toNode?.label) || String(edge.to);
    setDependencyUi(edge.dependency || "required");
}

function showNodeEditor(nodeId) {
    const node = graph.getNode(nodeId);
    if (!node) {
        return;
    }

    popupManuallyClosed = false;
    formNodeId = nodeId;

    const isSubProject = store.isOverview() && resolveNodeType(node.type) === "subproject";
    const isOutput = !store.isOverview() && resolveNodeType(node.type) === "output";

    showNodePanel();
    setSubProjectEditorMode(isSubProject, isOutput);
    populateNodeForm(node, isSubProject, isOutput);
    setPanelTab(getUserSettings().defaultPanelTab === "edit" ? "edit" : "read");
    refreshNodeReader(nodeId);
    refreshModuleStepOrderEditor(nodeId);

    historyCapturedForEdit = false;
    editorDirty = false;
    formBaseline = serializeNodeForm(nodeId);
}

function populateNodeForm(node, isSubProject, isOutput = false) {
    ui.nodeLabel.value = graph.plainLabel(node.label);
    ui.subprojectDesc.value = node.description || "";
    ui.nodeNotes.value = node.notes || "";
    syncViewerLockButtons(node, isSubProject);
    refreshIntegrationsUploadVisibility(isOutput);
    refreshJiraLinkPanel(node);

    if (isSubProject) {
        tagInput.load([]);
        return;
    }

    syncNodeTypeUi(resolveNodeType(node.type || "feature"));
    if (isOutput) {
        renderOutputTargets(node.targets || []);
        tagInput.load(node.tags || []);
        return;
    }

    tagInput.load(node.tags || []);
    fieldEditor.load(node);
}

function toggleViewerLock(button, label) {
    const visible = button.classList.toggle("viewer-lock-hidden");
    setViewerLockButton(button, !visible, label);
    scheduleApply();
    if (document.getElementById("node-reader-inline")?.classList.contains("hidden") === false) {
        refreshNodeReader();
    }
}

function bindViewerLockButtons() {
    ui.viewerLockTags?.addEventListener("click", () => toggleViewerLock(ui.viewerLockTags, "Tags"));
    ui.viewerLockNotes?.addEventListener("click", () => toggleViewerLock(ui.viewerLockNotes, "Notes"));
    ui.viewerLockDescription?.addEventListener("click", () => toggleViewerLock(ui.viewerLockDescription, "Description"));
}

async function deleteCurrentProject() {
    if (!currentProjectName) {
        return;
    }

    const confirmed = await showConfirmDialog({
        title: t("dialog.deleteScopeTitle"),
        message: t("dialog.deleteScopeMessage", { name: currentProjectName }),
        confirmLabel: t("common.delete"),
        cancelLabel: t("common.cancel"),
        danger: true,
        icon: "icon-trash-2",
    });
    if (!confirmed) {
        return;
    }

    const nameToDelete = currentProjectName;
    const deleteComplete = isScopeComplete(normalizeScopeStatus(store.data?.meta || {}));
    let editVerified = wantsVerifiedEditParam();
    if (deleteComplete && !editVerified) {
        const unlock = await showConfirmDialog({
            title: t("dialog.deleteScopeUnlockTitle"),
            message: t("dialog.deleteScopeUnlockMessage", { name: nameToDelete }),
            confirmLabel: t("dialog.deleteScopeUnlockConfirm"),
            cancelLabel: t("common.cancel"),
            danger: true,
            icon: "icon-lock",
        });
        if (!unlock) {
            return;
        }
        editVerified = true;
    }

    cancelPendingSave();
    currentProjectName = null;
    currentProjectDescription = "";
    store.data = null;
    await saveChain;

    try {
        await deleteProject(nameToDelete, { editVerified });
        scopeLayout = removeScopeFromLayout(scopeLayout, nameToDelete);
        await persistScopeLayout(scopeLayout);
        store.view = "overview";
        sessionStorage.removeItem("qa-active-project");
        sessionStorage.removeItem(`qa-view-${nameToDelete}`);
        ui.currentProjectTitle.textContent = t("sidebar.none");
        graph.clear();
        markClean();
        setExportModalActiveScope("");
        await refreshProjectList();
        resetWorkspaceUi();
        toast(t("toast.scopeDeleted"), "success");
    } catch (error) {
        toast(error.message, "error");
    }
}

function removeSynthesizedEdgeTargets(edgeIds = []) {
    if (!store.data?.subProjects || !edgeIds.length) {
        return false;
    }
    let changed = false;
    edgeIds.forEach((edgeId) => {
        if (!isSynthesizedEdge(edgeId)) {
            return;
        }
        const edge = graph.getEdge(edgeId);
        const parsed = parseSynthEdgeId(edgeId);
        const outputId = edge?.outputId || parsed?.outputId;
        const toSlug = edge?.toSlug || parsed?.toSlug;
        const fromSlug = edge?.fromSlug || null;
        if (!outputId || !toSlug) {
            return;
        }
        Object.entries(store.data.subProjects).forEach(([slug, module]) => {
            if (fromSlug && slug !== fromSlug) {
                return;
            }
            if (!module || !Array.isArray(module.nodes)) {
                return;
            }
            const output = module.nodes.find((node) => node.id === outputId);
            if (!output || !Array.isArray(output.targets)) {
                return;
            }
            const before = output.targets.length;
            output.targets = output.targets.filter((target) => (target?.slug || "") !== toSlug);
            if (output.targets.length !== before) {
                changed = true;
            }
        });
    });
    return changed;
}

function getDeleteSelectionContext(selection) {
    const nodeIds = selection.nodes || [];
    const edgeIds = selection.edges || [];

    if (nodeIds.length === 0 && edgeIds.length === 0) {
        return null;
    }

    if (nodeIds.length === 0) {
        return { kind: "edge", count: edgeIds.length, edgeIds };
    }

    const nodes = nodeIds.map((id) => graph.getNode(id)).filter(Boolean);

    if (store.isOverview()) {
        const modules = nodes.filter(
            (node) => resolveNodeType(node.type) === "subproject" && node.slug,
        );
        if (modules.length > 0) {
            return {
                kind: "overview-module",
                modules,
                labels: modules.map((node) => graph.plainLabel(node.label) || node.slug || "Module"),
            };
        }
    }

    const outputs = nodes.filter((node) => resolveNodeType(node.type) === "output");
    if (outputs.length === 1 && nodes.length === 1) {
        return {
            kind: "output",
            label: graph.plainLabel(outputs[0].label) || "Module exit",
        };
    }

    return {
        kind: "step",
        count: nodes.length,
        labels: nodes.map((node) => graph.plainLabel(node.label) || "Unnamed"),
    };
}

async function confirmDeleteSelection() {
    if (graph.selectedGroupEdgeId) {
        const edge = graph.getGroupEdge(graph.selectedGroupEdgeId);
        if (!edge) {
            return;
        }
        const confirmed = await showConfirmDialog({
            title: t("dialog.deleteGroupLinkTitle"),
            message: t("dialog.deleteGroupLinkMessage", {
                from: graph.endpointLabel(edge.from),
                to: graph.endpointLabel(edge.to),
            }),
            confirmLabel: t("common.delete"),
            danger: true,
            icon: "icon-trash-2",
        });
        if (!confirmed) {
            return;
        }
        pushHistoryBeforeChange();
        graph.deleteSelection();
        markDirty();
        scheduleSave();
        toast(t("toast.groupLinkDeleted"), "success");
        return;
    }

    const selection = graph.network.getSelection();
    const context = getDeleteSelectionContext(selection);
    if (!context) {
        return;
    }

    let deleteModuleData = false;

    if (context.kind === "overview-module") {
        const count = context.modules.length;
        const names = context.labels.join(", ");
        const choice = await showDeleteChoiceDialog({
            title: count === 1
                ? t("dialog.deleteModuleTitle")
                : t("dialog.deleteModuleTitlePlural", { count }),
            message: count === 1
                ? t("dialog.deleteModuleMessage", { names })
                : t("dialog.deleteModuleMessagePlural", { count, names }),
            hint: t("dialog.deleteModuleHint"),
            nodeLabel: t("dialog.deleteModuleOverview"),
            moduleLabel: t("dialog.deleteModulePermanent"),
        });
        if (choice === "cancel") {
            return;
        }
        deleteModuleData = choice === "module";
    } else if (context.kind === "edge") {
        const hasCrossModule = (context.edgeIds || []).some((id) => isSynthesizedEdge(id));
        const confirmed = await showConfirmDialog({
            title: t("dialog.deleteDependencyTitle"),
            message: hasCrossModule
                ? (context.count === 1
                    ? "Delete this cross-module exit link? The Module exit target will be removed."
                    : `Delete ${context.count} links? Cross-module exit targets will be removed.`)
                : (context.count === 1
                    ? t("dialog.deleteDependencyMessage")
                    : t("dialog.deleteDependencyMessagePlural", { count: context.count })),
            confirmLabel: t("common.delete"),
            danger: true,
            icon: "icon-trash-2",
        });
        if (!confirmed) {
            return;
        }
    } else if (context.kind === "output") {
        const confirmed = await showConfirmDialog({
            title: t("dialog.deleteExitTitle"),
            message: t("dialog.deleteExitMessage", { label: context.label }),
            confirmLabel: t("common.delete"),
            danger: true,
            icon: "icon-trash-2",
        });
        if (!confirmed) {
            return;
        }
    } else {
        const { count, labels } = context;
        const preview = count === 1
            ? `"${labels[0]}"`
            : `${count} test steps`;
        const confirmed = await showConfirmDialog({
            title: count === 1 ? t("dialog.deleteStepTitle") : t("dialog.deleteStepTitlePlural"),
            message: count === 1
                ? t("dialog.deleteStepMessage", { preview })
                : t("dialog.deleteStepMessagePlural", { preview }),
            confirmLabel: t("common.delete"),
            danger: true,
            icon: "icon-trash-2",
        });
        if (!confirmed) {
            return;
        }
    }

    pushHistoryBeforeChange();

    if (context.kind === "edge") {
        removeSynthesizedEdgeTargets(context.edgeIds || selection.edges || []);
    }

    if (store.isOverview() && deleteModuleData && context.kind === "overview-module") {
        context.modules.forEach((node) => {
            if (node.slug && store.data?.subProjects) {
                delete store.data.subProjects[node.slug];
            }
        });
    }

    graph.deleteSelection();

    if (context.kind === "edge") {
        persistCurrentGraph();
        markDirty();
        scheduleSave();
        if (store.isOverview()) {
            refreshOverviewModuleEdges();
        }
        toast("Link deleted", "success");
        return;
    }

    if (context.kind === "overview-module") {
        const count = context.modules.length;
        if (deleteModuleData) {
            setStatus(count === 1 ? "Test module deleted" : `${count} test modules deleted`);
        } else {
            setStatus(count === 1
                ? "Module removed from overview — steps kept in project"
                : `${count} modules removed from overview — steps kept in project`);
        }
    }
}

function handleGraphDeleteKey(event) {
    if (event.key !== "Delete" || !currentProjectName) {
        return;
    }

    if (graph.selectedGroupEdgeId) {
        event.preventDefault();
        confirmDeleteSelection();
        return;
    }

    const selection = graph.getSelection();
    if (selection.nodes.length === 0 && selection.edges.length === 0) {
        return;
    }

    const active = document.activeElement;
    const inEditor = active?.closest("#node-editor-shell");
    const isTextField = active
        && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")
        && !["checkbox", "button", "file", "radio"].includes(active.type);

    // Allow Delete when a dependency/edge is selected, even if focus is in an input.
    if (isTextField && inEditor && selection.edges.length === 0 && selection.nodes.length <= 1) {
        return;
    }

    event.preventDefault();
    confirmDeleteSelection();
}

function bindEvents() {
    document.getElementById("btn-new-project").onclick = openModal;
    document.getElementById("btn-new-scope-folder")?.addEventListener("click", () => {
        createScopeFolder().catch((error) => toast(error.message, "error"));
    });
    document.getElementById("btn-new-scope-folder-collapsed")?.addEventListener("click", () => {
        createScopeFolder().catch((error) => toast(error.message, "error"));
    });
    document.getElementById("btn-export").onclick = openExportDialog;
    document.getElementById("btn-duplicate-scope").onclick = duplicateCurrentScope;
    document.getElementById("btn-add-table-field")?.addEventListener("click", () => {
        if (!currentProjectName) {
            toast(t("toast.openScopeFirst"), "warning");
            return;
        }
        if (!formNodeId) {
            toast(t("toast.selectStepFirst"), "warning");
            return;
        }
        if (ui.dataBoard?.classList.contains("hidden")) {
            toast(t("toast.tablesOnStepsOnly"), "warning");
            return;
        }
        setPanelTab("edit");
        fieldEditor.addTableField();
        toast(t("toast.tableFieldAdded"), "success");
    });

    bindExportModal({
        onExport: handleExcelExport,
        onBundleExport: handleTeamBundleExport,
        onBundleImport: handleTeamBundleImport,
        onWorkspaceMerge: handleWorkspaceMerge,
        toast,
    });
    bindBundleReview({
        onComplete: async (result) => {
            const first = result.applied?.[0];
            ensureSidebarExpanded();
            await refreshProjectList(first || currentProjectName);
            if (first) {
                await openProject(first, { force: true });
            }
            if (currentProjectName && store.data?.meta) {
                const count = result.applied?.length || 0;
                if (count > 0) {
                    const source = result.sourceProfile;
                    const label = source
                        ? `Workspace merge from "${source}" applied (${count} item${count === 1 ? "" : "s"}).`
                        : `Team bundle import applied (${count} item${count === 1 ? "" : "s"}).`;
                    logScopeActivity(label);
                }
            }
            const count = result.applied?.length || 0;
            if (count > 0 && !result.sourceProfile) {
                toast(t("toast.bundleImported", { count }), "success", 6000);
            }
        },
        toast,
    });
    bindScopeMetaEvents();
    bindViewerLockButtons();
    bindIntegrationsUploadPanel();
    document.addEventListener("qagraph:panel-change", refreshDetailsIdleState);
    document.getElementById("modal-close").onclick = closeModal;
    document.getElementById("modal-cancel").onclick = closeModal;
    document.getElementById("modal-form").onsubmit = createProjectFromModal;
    document.getElementById("modal-overlay").onclick = (event) => {
        if (event.target.id === "modal-overlay") {
            closeModal();
        }
    };

    ui.btnAddNode.onclick = async () => {
        if (!currentProjectName || store.isOverview()) {
            toast(t("toast.openModuleFirst"), "warning");
            return;
        }
        if (formNodeId) {
            flushPendingApply();
            applyNodeChanges(formNodeId);
            persistCurrentGraph();
        }
        graph.addNodeAtCenter({ type: getUserSettings().defaultNodeType || "feature" });
        scheduleSave();
    };

    ui.btnAddSubproject.onclick = addSubProject;
    ui.btnAddGroup?.addEventListener("click", createGroupFromSelection);
    ui.btnUngroup?.addEventListener("click", ungroupFromSelection);
    ui.btnAddOutput?.addEventListener("click", addOutputNode);
    ui.btnAddOutputTarget?.addEventListener("click", () => {
        const current = readOutputTargetsFromUi();
        renderOutputTargets([...current, { slug: "", dependency: "required" }]);
        scheduleApply();
    });
    ui.btnOverview.onclick = navigateToOverview;
    ui.btnNavOverview.onclick = navigateToOverview;
    document.getElementById("overview-empty-add").onclick = addSubProject;

    document.getElementById("btn-open-subproject").onclick = () => {
        const node = graph.getNode(graph.selectedNodeId);
        if (node?.slug) {
            navigateToSubProject(node.slug);
        }
    };

    document.getElementById("btn-add-edge").onclick = toggleAddEdgeMode;
    document.getElementById("default-dependency").onchange = (event) => {
        graph.setDefaultDependency(event.target.value);
    };
    document.getElementById("btn-fit").onclick = () => graph.fitView(true);
    document.getElementById("btn-read-node").onclick = openReadView;
    document.getElementById("btn-open-read-page")?.addEventListener("click", async (event) => {
        if (!isUnsaved()) {
            return;
        }
        event.preventDefault();
        const allowed = await confirmLeaveUnsaved();
        if (allowed) {
            flushPendingApply();
            applyNodeChanges();
            persistCurrentGraph();
            await flushSave({ silent: true, refreshList: false });
            window.open(event.currentTarget.href, "_blank", "noopener");
        }
    });
    document.getElementById("btn-delete").onclick = () => confirmDeleteSelection();
    document.getElementById("btn-delete-group-edge")?.addEventListener("click", () => confirmDeleteSelection());
    document.getElementById("btn-delete-cross-module-edge")?.addEventListener("click", () => confirmDeleteSelection());
    document.getElementById("btn-copy-graph")?.addEventListener("click", copyGraphSelection);
    document.getElementById("btn-paste-graph")?.addEventListener("click", () => pasteGraphSelection());
    document.getElementById("btn-duplicate").onclick = duplicateSelection;
    document.getElementById("btn-undo").onclick = performUndo;
    document.getElementById("btn-redo").onclick = performRedo;
    document.getElementById("btn-search").onclick = openSearchModal;
    document.getElementById("search-close").onclick = closeSearchModal;
    document.getElementById("search-overlay").onclick = (event) => {
        if (event.target.id === "search-overlay") {
            closeSearchModal();
        }
    };
    document.getElementById("search-input").addEventListener("input", (event) => {
        renderSearchResults(event.target.value);
    });
    document.getElementById("btn-save").onclick = saveCurrentProject;
    document.getElementById("btn-delete-project").onclick = deleteCurrentProject;

    document.querySelector(".sidebar-nav-link")?.addEventListener("click", async (event) => {
        if (!isUnsaved()) {
            return;
        }
        event.preventDefault();
        const allowed = await confirmLeaveUnsaved();
        if (allowed) {
            window.location.href = event.currentTarget.href;
        }
    });

    ui.nodeLabel.addEventListener("input", scheduleApply);
    ui.nodeNotes.addEventListener("input", scheduleApply);
    ui.subprojectDesc.addEventListener("input", scheduleApply);

    ui.typePills.querySelectorAll("button").forEach((btn) => {
        btn.onclick = () => setNodeType(btn.dataset.type);
    });

    document.querySelectorAll(".panel-tab").forEach((btn) => {
        btn.onclick = () => {
            if (!graph.selectedNodeId) {
                return;
            }
            setPanelTab(btn.dataset.tab);
            if (btn.dataset.tab === "read") {
                refreshNodeReader();
            }
        };
    });

    ui.nodeForm.addEventListener("submit", (event) => event.preventDefault());

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeModal();
            closeSearchModal();
            graph.resetEdgeMode(true);
            addEdgeMode = false;
            setEdgeModeActive(false);
        }

        if (event.key === "Delete") {
            handleGraphDeleteKey(event);
        }

        if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === "z") {
            const active = document.activeElement;
            const inEditorField = active
                && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")
                && active.closest("#node-editor-shell, #search-overlay, .modal");
            if (!inEditorField) {
                event.preventDefault();
                performUndo();
            }
        }

        if (event.ctrlKey && (event.key.toLowerCase() === "y" || (event.shiftKey && event.key.toLowerCase() === "z"))) {
            const active = document.activeElement;
            const inEditorField = active
                && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")
                && active.closest("#node-editor-shell, #search-overlay, .modal");
            if (!inEditorField) {
                event.preventDefault();
                performRedo();
            }
        }

        if (event.ctrlKey && event.key.toLowerCase() === "f") {
            const active = document.activeElement;
            if (!active?.closest("#search-overlay")) {
                event.preventDefault();
                openSearchModal();
            }
        }

        if (event.ctrlKey && event.key === "s") {
            event.preventDefault();
            saveCurrentProject();
        }

        const modKey = event.ctrlKey || event.metaKey;
        const active = document.activeElement;
        const inEditorShell = active?.closest("#node-editor-shell, #search-overlay, .modal");
        const inImageField = active?.classList?.contains("field-image") || active?.closest?.(".field-image");
        const inImageFieldRow = inImageField || (
            active?.closest?.(".field-row")?.querySelector(".field-image")
            && (active.classList?.contains("field-label") || active.classList?.contains("field-type"))
        );
        const inEditorField = active && inEditorShell && (
            active.tagName === "INPUT"
            || active.tagName === "TEXTAREA"
            || active.isContentEditable
            || inImageField
            || inImageFieldRow
        );

        const readTabActive = document.querySelector('.editor-tab[data-tab="read"].active');
        const nativeTextSelection = window.getSelection?.()?.toString?.()?.trim();

        if (modKey && !event.altKey && event.code === "KeyC" && !inEditorField) {
            if (readTabActive && nativeTextSelection) {
                return;
            }
            const snapshot = getGraphSelectionSnapshot();
            if (snapshot.nodes.length) {
                event.preventDefault();
                copyGraphSelection();
            }
        }

        if (modKey && !event.altKey && event.code === "KeyV" && !inEditorField) {
            if (readTabActive && nativeTextSelection) {
                return;
            }
            if (!graphClipboard) {
                graphClipboard = loadGraphClipboard();
            }
            if (graphClipboard) {
                event.preventDefault();
                pasteGraphSelection();
            }
        }
    });
}

async function refreshLocalizedUi() {
    applyI18nToDocument();
    applySidebarCollapsed(getUserSettings().sidebarCollapsed);
    initDependencyUi();
    const projects = await fetchProjects();
    renderScopeListUi(projects, currentProjectName);
    syncWorkspaceProfileBadge();
    const statusEl = document.getElementById("status-text");
    if (statusEl && !currentProjectName) {
        statusEl.textContent = t("status.ready");
    }
}

async function bootstrap() {
    await initI18n(getUserSettings().locale);
    applyI18nToDocument();
    window.addEventListener("localechange", () => {
        refreshLocalizedUi().catch(() => {});
    });

    initDependencyUi();

    graph.setCallbacks({
        onBeforeGraphChange: pushHistoryBeforeChange,
        onNodeDeselecting: (nodeId) => {
            lastDeselectedNodeId = nodeId;
            flushPendingApply();
        },
        onNodeSelected: showNodeEditor,
        onMultiNodeSelected: showMultiNodeEditor,
        onNodeDeselected: () => handleCanvasDeselect(lastDeselectedNodeId),
        onEdgeSelected: showEdgeEditor,
        onEdgeDeselected: hideNodePanel,
        onGroupEdgeSelected: showGroupEdgeEditor,
        onGroupEdgeDeselected: hideNodePanel,
        onGroupSelected: (group) => {
            const memberLabel = store.isOverview() ? "modules" : "steps";
            setStatus(`Group "${group.title}" selected (${(group.nodeIds || []).length} ${memberLabel}) — Ctrl+C to copy, Ctrl+V to paste elsewhere`);
        },
        onStatus: setStatus,
        onEdgeModeChange: (active) => {
            addEdgeMode = active;
            setEdgeModeActive(active);
        },
        onGraphChanged: onGraphContentChanged,
        onLayoutChanged: onLayoutOnlyChanged,
        onDragging: () => {
            if (store.isOverview()) {
                refreshOverviewModuleEdges();
            }
            graph.syncLinkHandles();
        },
        onSubProjectOpen: navigateToSubProject,
    });

    bindEvents();
    initTheme();
    bindThemeToggle();
    syncWorkspaceProfileBadge();
    refreshIntegrationFlags().catch(() => {});
    applySidebarCollapsed(getUserSettings().sidebarCollapsed);
    applyEditorPreferences();
    bindSidebarToggle();
    applyNodeEditorMode();
    bindNodeEditorPopupClose(() => {
        popupManuallyClosed = true;
        graph.network?.unselectAll();
        hideNodePanel();
    });

    graphClipboard = loadGraphClipboard();

    window.addEventListener("usersettingschange", (event) => {
        const settings = event.detail;
        graph.setDefaultDependency(settings.defaultDependency);
        const toolbarDep = document.getElementById("default-dependency");
        if (toolbarDep) {
            toolbarDep.value = settings.defaultDependency;
        }
        applyNodeEditorMode(settings.nodeEditorMode);
        applyEditorPreferences(settings);
        syncScopeMetaPanel();
    });

    window.addEventListener("beforeunload", () => {
        if (isUnsaved() || layoutSaveTimer) {
            emergencyPersistAndSave();
        }
    });

    window.addEventListener("pagehide", () => {
        if (isUnsaved() || layoutSaveTimer) {
            emergencyPersistAndSave();
        }
    });

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "hidden" || !currentProjectName) {
            return;
        }
        flushPendingApply();
        applyNodeChanges();
        persistCurrentGraph();
        if (isUnsaved() || layoutSaveTimer) {
            clearTimeout(layoutSaveTimer);
            layoutSaveTimer = null;
            emergencyPersistAndSave();
        }
    });

    window.addEventListener("themechange", () => {
        if (graph.selectedNodeId) {
            refreshNodeReader();
        }
    });

    try {
        const expectedVersion = document.querySelector('meta[name="app-version"]')?.content || "";
        if (expectedVersion && !FIELD_TYPES.table) {
            toast(t("toast.editorIncomplete"), "error");
        }
        await graph.init();
        const launch = getLaunchParams();
        const projects = await fetchProjects();
        await refreshProjectList();

        const savedProject = sessionStorage.getItem("qa-active-project") || "";
        const targetProject = launch.project || savedProject || projects[0]?.name || "";

        if (targetProject && projects.some((project) => project.name === targetProject)) {
            await openProject(targetProject, { force: true });
            restoreLaunchContext(launch);
        } else if (projects.length > 0) {
            await openProject(projects[0].name, { force: true });
        } else {
            resetWorkspaceUi();
        }
    } catch (error) {
        toast(error.message, "error");
        setStatus(error.message);
    } finally {
        hideAppLoadingSplash();
    }
}

scheduleAppLoadingSplash();
bootstrap();
