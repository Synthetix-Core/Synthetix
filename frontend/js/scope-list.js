import {
    applyLayoutMove,
    normalizeScopeLayout,
    toggleFolderCollapsed,
} from "./scope-layout.js";
import { t } from "./i18n.js";

function escapeHtml(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function buildScopeItemHtml(project, status, { nested = false } = {}) {
    const nestedClass = nested ? " project-item--nested" : "";
    return `
        <button type="button"
            class="project-item${nestedClass}"
            data-drag-kind="scope"
            data-drag-id="${escapeHtml(project.name)}"
            data-scope-name="${escapeHtml(project.name)}">
            <span class="project-item-drag-handle"
                draggable="true"
                title="Drag to reorder"
                aria-label="Drag to reorder">
                <i class="icon-grip-vertical"></i>
            </span>
            <div class="project-item-body">
                <div class="project-item-top">
                    <i class="icon-file-chart-column"></i>
                    <span class="project-name-row">
                        <span class="project-name">${escapeHtml(project.name)}</span>
                        ${status}
                    </span>
                </div>
                <span class="project-meta">
                    ${project.nodeCount} steps · ${project.edgeCount} dependencies
                </span>
            </div>
        </button>`;
}

function buildFolderHtml(folder, projectsByName, renderBadge, collapsed) {
    const scopesHtml = folder.scopes.map((name) => {
        const project = projectsByName.get(name);
        if (!project) {
            return "";
        }
        const status = renderBadge(project);
        return buildScopeItemHtml(project, status, { nested: true });
    }).join("");

    return `
        <div class="scope-folder${collapsed ? " is-collapsed" : ""}"
            data-drag-kind="folder"
            data-drag-id="${escapeHtml(folder.id)}"
            data-folder-id="${escapeHtml(folder.id)}">
            <div class="scope-folder-header"
                data-drop-container="root"
                data-drop-kind="folder-header"
                data-drop-id="${escapeHtml(folder.id)}">
                <span class="project-item-drag-handle scope-folder-drag-handle"
                    draggable="true"
                    title="${t("sidebar.dragFolder")}"
                    aria-label="${t("sidebar.dragFolder")}">
                    <i class="icon-grip-vertical"></i>
                </span>
                <button type="button"
                    class="scope-folder-toggle"
                    aria-expanded="${collapsed ? "false" : "true"}"
                    title="${collapsed ? t("sidebar.expandFolder") : t("sidebar.collapseFolder")}">
                    <i class="icon-chevron-down"></i>
                </button>
                <i class="icon-folders scope-folder-icon"></i>
                <span class="scope-folder-label">${escapeHtml(folder.label)}</span>
                <span class="scope-folder-count">${folder.scopes.length}</span>
                <button type="button"
                    class="scope-folder-rename"
                    title="${t("sidebar.renameFolder")}"
                    aria-label="${t("sidebar.renameFolder")}">
                    <i class="icon-pencil"></i>
                </button>
                <button type="button"
                    class="scope-folder-delete"
                    title="${t("sidebar.deleteFolder")}"
                    aria-label="${t("sidebar.deleteFolder")}">
                    <i class="icon-trash-2"></i>
                </button>
            </div>
            <div class="scope-folder-body"
                data-drop-container="${escapeHtml(folder.id)}"
                data-drop-kind="folder-body">
                ${scopesHtml || `<p class="scope-folder-empty">${t("sidebar.emptyFolder")}</p>`}
            </div>
        </div>`;
}

export function renderScopeListTree({
    container,
    projects,
    layout,
    activeName,
    renderScopeStatusBadgeHtml,
    getProjectScopeStatus,
}) {
    const projectsByName = new Map(projects.map((project) => [project.name, project]));
    const normalized = normalizeScopeLayout(layout, projects.map((project) => project.name));
    const collapsed = new Set(normalized.collapsedFolderIds || []);

    const renderBadge = (project) => renderScopeStatusBadgeHtml(getProjectScopeStatus(project));

    const html = normalized.tree.map((node) => {
        if (node.type === "folder") {
            return buildFolderHtml(node, projectsByName, renderBadge, collapsed.has(node.id));
        }
        const project = projectsByName.get(node.name);
        if (!project) {
            return "";
        }
        return `
            <div class="scope-list-root-item"
                data-drop-container="root"
                data-drop-kind="scope"
                data-drop-id="${escapeHtml(node.name)}">
                ${buildScopeItemHtml(project, renderBadge(project))}
            </div>`;
    }).join("");

    container.innerHTML = html || `
        <div class="empty-state">
            <i class="icon-inbox"></i>
            <p>${t("sidebar.noScopesYet")}</p>
        </div>`;

    container.querySelectorAll(".project-item").forEach((item) => {
        if (item.dataset.scopeName === activeName) {
            item.classList.add("active");
        }
    });

    return normalized;
}

export function bindScopeListInteractions({
    container,
    layout,
    onOpenScope,
    onLayoutChange,
    onRenameFolder,
    onDeleteFolder,
    runWithUnsavedGuard,
}) {
    if (container._scopeListAbort) {
        container._scopeListAbort.abort();
    }
    const abort = new AbortController();
    container._scopeListAbort = abort;
    const { signal } = abort;

    let dragPayload = null;
    let dropMarker = null;

    function ensureDropMarker() {
        if (!dropMarker || !dropMarker.isConnected) {
            dropMarker = document.createElement("div");
            dropMarker.className = "scope-drop-marker";
        }
        return dropMarker;
    }

    function clearDropUi() {
        container.querySelectorAll(".drag-over, .is-dragging").forEach((el) => {
            el.classList.remove("drag-over", "is-dragging");
        });
        dropMarker?.remove();
    }

    function getRootItems() {
        return [...container.querySelectorAll(":scope > .scope-list-root-item, :scope > .scope-folder")];
    }

    function resolveDropTarget(element) {
        const folderBody = element.closest("[data-drop-container]");
        const projectList = container;

        if (folderBody?.dataset.dropContainer && folderBody.dataset.dropContainer !== "root") {
            const containerId = folderBody.dataset.dropContainer;
            const items = [...folderBody.querySelectorAll(".project-item")];
            if (folderBody.classList.contains("scope-folder-body")) {
                const row = element.closest(".project-item");
                if (!row) {
                    return { container: containerId, index: items.length, mode: "inside" };
                }
                const rect = row.getBoundingClientRect();
                const before = element.clientY < rect.top + rect.height / 2;
                let index = items.indexOf(row);
                if (index < 0) {
                    index = items.length;
                } else if (!before) {
                    index += 1;
                }
                return { container: containerId, index, mode: "before" };
            }
        }

        const items = getRootItems();
        const row = element.closest(".scope-list-root-item, .scope-folder");
        if (!row || row.parentElement !== projectList) {
            return { container: "root", index: items.length, mode: "before" };
        }

        const rect = row.getBoundingClientRect();
        const before = element.clientY < rect.top + rect.height / 2;
        let index = items.indexOf(row);
        if (index < 0) {
            index = items.length;
        } else if (!before) {
            index += 1;
        }
        return { container: "root", index, mode: "before" };
    }

    container.querySelectorAll(".project-item-drag-handle, .scope-folder-drag-handle").forEach((handle) => {
        handle.addEventListener("dragstart", (event) => {
            const host = handle.closest("[data-drag-kind]");
            if (!host) {
                return;
            }
            dragPayload = {
                kind: host.dataset.dragKind,
                id: host.dataset.dragId,
            };
            host.classList.add("is-dragging");
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", JSON.stringify(dragPayload));
        }, { signal });

        handle.addEventListener("dragend", () => {
            dragPayload = null;
            clearDropUi();
        }, { signal });
    });

    const dropZones = [
        container,
        ...container.querySelectorAll("[data-drop-container]"),
    ];

    dropZones.forEach((zone) => {
        zone.addEventListener("dragover", (event) => {
            if (!dragPayload) {
                return;
            }
            event.preventDefault();
            zone.classList.add("drag-over");
            const target = resolveDropTarget(event.target);
            if (!target) {
                return;
            }
            const marker = ensureDropMarker();
            const row = event.target.closest(".scope-list-root-item, .scope-folder, .project-item");
            if (row && row.parentElement) {
                if (target.mode === "inside" && row.classList.contains("scope-folder-body")) {
                    row.appendChild(marker);
                } else if (target.index >= row.parentElement.children.length) {
                    row.parentElement.appendChild(marker);
                } else {
                    row.parentElement.insertBefore(marker, row.parentElement.children[target.index] || null);
                }
            }
        }, { signal });

        zone.addEventListener("dragleave", (event) => {
            if (!zone.contains(event.relatedTarget)) {
                zone.classList.remove("drag-over");
            }
        }, { signal });

        zone.addEventListener("drop", (event) => {
            event.preventDefault();
            if (!dragPayload) {
                return;
            }
            const target = resolveDropTarget(event.target);
            clearDropUi();
            if (!target) {
                return;
            }

            if (dragPayload.kind === "folder" && target.container !== "root") {
                return;
            }
            if (dragPayload.kind === "scope" && target.container === dragPayload.id) {
                return;
            }

            const next = applyLayoutMove(layout, dragPayload, target);
            onLayoutChange(next);
        }, { signal });
    });

    container.querySelectorAll(".scope-folder-header").forEach((header) => {
        header.addEventListener("dragover", (event) => {
            if (!dragPayload || dragPayload.kind !== "scope") {
                return;
            }
            event.preventDefault();
            header.classList.add("drag-over");
        }, { signal });
        header.addEventListener("dragleave", () => header.classList.remove("drag-over"), { signal });
        header.addEventListener("drop", (event) => {
            if (!dragPayload || dragPayload.kind !== "scope") {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            header.classList.remove("drag-over");
            const folderId = header.closest("[data-folder-id]")?.dataset.folderId;
            if (!folderId) {
                return;
            }
            const folder = (layout.tree || []).find((node) => node.type === "folder" && node.id === folderId);
            const next = applyLayoutMove(layout, dragPayload, {
                container: folderId,
                index: folder?.scopes?.length || 0,
                mode: "inside",
            });
            onLayoutChange(next);
        }, { signal });
    });

    container.querySelectorAll(".project-item[data-scope-name]").forEach((item) => {
        item.addEventListener("click", (event) => {
            if (event.target.closest(".project-item-drag-handle")) {
                return;
            }
            const name = item.dataset.scopeName;
            runWithUnsavedGuard(async () => {
                await onOpenScope(name);
            });
        }, { signal });
    });

    container.querySelectorAll(".scope-folder-toggle").forEach((button) => {
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            const folderId = button.closest("[data-folder-id]")?.dataset.folderId;
            if (!folderId) {
                return;
            }
            onLayoutChange(toggleFolderCollapsed(layout, folderId));
        }, { signal });
    });

    container.querySelectorAll(".scope-folder-header").forEach((header) => {
        header.addEventListener("click", (event) => {
            if (event.target.closest(".scope-folder-toggle, .scope-folder-rename, .scope-folder-delete, .scope-folder-drag-handle")) {
                return;
            }
            const folderId = header.closest("[data-folder-id]")?.dataset.folderId;
            const folderEl = header.closest(".scope-folder");
            if (!folderId || !folderEl) {
                return;
            }
            if (folderEl.classList.contains("is-collapsed")) {
                onLayoutChange(toggleFolderCollapsed(layout, folderId));
            }
        }, { signal });
    });

    container.querySelectorAll(".scope-folder-rename").forEach((button) => {
        button.addEventListener("click", async (event) => {
            event.stopPropagation();
            const folderId = button.closest("[data-folder-id]")?.dataset.folderId;
            const folder = (layout.tree || []).find((node) => node.type === "folder" && node.id === folderId);
            if (!folderId || !folder) {
                return;
            }
            await onRenameFolder(folderId, folder.label);
        }, { signal });
    });

    container.querySelectorAll(".scope-folder-delete").forEach((button) => {
        button.addEventListener("click", async (event) => {
            event.stopPropagation();
            const folderId = button.closest("[data-folder-id]")?.dataset.folderId;
            if (!folderId) {
                return;
            }
            await onDeleteFolder(folderId);
        }, { signal });
    });
}
