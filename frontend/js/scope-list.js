import {
    applyLayoutMove,
    matchesScopeFilters,
    normalizeScopeLayout,
    toggleFolderCollapsed,
} from "./scope-layout.js";
import { SCOPE_STATUS } from "./scope-changelog.js";

function escapeHtml(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function buildScopeActionsHtml(projectName, { pinned = false, archived = false } = {}) {
    if (archived) {
        return `
            <button type="button"
                class="scope-item-action scope-item-unarchive"
                data-scope-name="${escapeHtml(projectName)}"
                title="Restore to sidebar"
                aria-label="Restore to sidebar">
                <i class="icon-archive-restore"></i>
            </button>`;
    }
    return `
        <button type="button"
            class="scope-item-action scope-item-pin${pinned ? " is-active" : ""}"
            data-scope-name="${escapeHtml(projectName)}"
            title="${pinned ? "Unpin scope" : "Pin scope"}"
            aria-label="${pinned ? "Unpin scope" : "Pin scope"}">
            <i class="icon-pin"></i>
        </button>
        <button type="button"
            class="scope-item-action scope-item-archive"
            data-scope-name="${escapeHtml(projectName)}"
            title="Archive scope"
            aria-label="Archive scope">
            <i class="icon-archive"></i>
        </button>`;
}

function buildScopeItemHtml(project, status, options = {}) {
    const {
        nested = false,
        compact = false,
        pinned = false,
        archived = false,
    } = options;
    const nestedClass = nested ? " project-item--nested" : "";
    const compactClass = compact ? " project-item--compact" : "";
    const meta = compact
        ? ""
        : `<span class="project-meta">${project.nodeCount} steps · ${project.edgeCount} dependencies</span>`;

    return `
        <button type="button"
            class="project-item${nestedClass}${compactClass}"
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
                    <span class="scope-item-actions">${buildScopeActionsHtml(project.name, { pinned, archived })}</span>
                </div>
                ${meta}
            </div>
        </button>`;
}

function buildFolderHtml(folder, projectsByName, renderBadge, collapsed, filters, getProjectScopeStatus) {
    const scopesHtml = folder.scopes.map((name) => {
        const project = projectsByName.get(name);
        if (!project) {
            return "";
        }
        const statusValue = getProjectScopeStatus(project);
        if (!matchesScopeFilters(project, statusValue, filters)) {
            return "";
        }
        const status = renderBadge(project);
        return buildScopeItemHtml(project, status, { nested: true });
    }).join("");

    if (!scopesHtml) {
        return "";
    }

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
                    title="Drag folder"
                    aria-label="Drag folder">
                    <i class="icon-grip-vertical"></i>
                </span>
                <button type="button"
                    class="scope-folder-toggle"
                    aria-expanded="${collapsed ? "false" : "true"}"
                    title="${collapsed ? "Expand folder" : "Collapse folder"}">
                    <i class="icon-chevron-down"></i>
                </button>
                <i class="icon-folders scope-folder-icon"></i>
                <span class="scope-folder-label">${escapeHtml(folder.label)}</span>
                <span class="scope-folder-count">${folder.scopes.length}</span>
                <button type="button"
                    class="scope-folder-rename"
                    title="Rename folder"
                    aria-label="Rename folder">
                    <i class="icon-pencil"></i>
                </button>
                <button type="button"
                    class="scope-folder-delete"
                    title="Delete folder (scopes move to root)"
                    aria-label="Delete folder">
                    <i class="icon-trash-2"></i>
                </button>
            </div>
            <div class="scope-folder-body"
                data-drop-container="${escapeHtml(folder.id)}"
                data-drop-kind="folder-body">
                ${scopesHtml || '<p class="scope-folder-empty">Drop scopes here</p>'}
            </div>
        </div>`;
}

function buildSectionHtml(title, icon, bodyHtml, { hidden = false, className = "" } = {}) {
    if (!bodyHtml) {
        return "";
    }
    return `
        <section class="scope-list-section ${className}${hidden ? " hidden" : ""}">
            <header class="scope-list-section-header">
                <i class="${icon}"></i>
                <span>${title}</span>
            </header>
            <div class="scope-list-section-body">${bodyHtml}</div>
        </section>`;
}

export function renderScopeListTree({
    container,
    projects,
    layout,
    activeName,
    renderScopeStatusBadgeHtml,
    getProjectScopeStatus,
    filters = {},
}) {
    const projectsByName = new Map(projects.map((project) => [project.name, project]));
    const normalized = normalizeScopeLayout(layout, projects.map((project) => project.name));
    const collapsed = new Set(normalized.collapsedFolderIds || []);
    const pinnedSet = new Set(normalized.pinnedScopeNames || []);
    const archivedSet = new Set(normalized.archivedScopeNames || []);
    const recentNames = (normalized.recentScopeNames || []).filter((name) => !pinnedSet.has(name) && !archivedSet.has(name));

    const renderBadge = (project) => renderScopeStatusBadgeHtml(getProjectScopeStatus(project));

    const pinnedHtml = (normalized.pinnedScopeNames || []).map((name) => {
        const project = projectsByName.get(name);
        if (!project || archivedSet.has(name)) {
            return "";
        }
        const statusValue = getProjectScopeStatus(project);
        if (!matchesScopeFilters(project, statusValue, filters)) {
            return "";
        }
        return buildScopeItemHtml(project, renderBadge(project), { compact: true, pinned: true });
    }).join("");

    const recentHtml = recentNames.slice(0, 5).map((name) => {
        const project = projectsByName.get(name);
        if (!project) {
            return "";
        }
        const statusValue = getProjectScopeStatus(project);
        if (!matchesScopeFilters(project, statusValue, filters)) {
            return "";
        }
        return buildScopeItemHtml(project, renderBadge(project), { compact: true });
    }).join("");

    const treeHtml = normalized.tree.map((node) => {
        if (node.type === "folder") {
            return buildFolderHtml(
                node,
                projectsByName,
                renderBadge,
                collapsed.has(node.id),
                filters,
                getProjectScopeStatus,
            );
        }
        if (pinnedSet.has(node.name)) {
            return "";
        }
        const project = projectsByName.get(node.name);
        if (!project) {
            return "";
        }
        const statusValue = getProjectScopeStatus(project);
        if (!matchesScopeFilters(project, statusValue, filters)) {
            return "";
        }
        return `
            <div class="scope-list-root-item"
                data-drop-container="root"
                data-drop-kind="scope"
                data-drop-id="${escapeHtml(node.name)}">
                ${buildScopeItemHtml(project, renderBadge(project), { pinned: pinnedSet.has(node.name) })}
            </div>`;
    }).join("");

    const archivedHtml = (normalized.archivedScopeNames || []).map((name) => {
        const project = projectsByName.get(name);
        if (!project) {
            return "";
        }
        const statusValue = getProjectScopeStatus(project);
        if (!matchesScopeFilters(project, statusValue, filters)) {
            return "";
        }
        return buildScopeItemHtml(project, renderBadge(project), { compact: true, archived: true });
    }).join("");

    const hasFilters = Boolean((filters.query || "").trim() || (filters.status && filters.status !== "all"));
    const mainHtml = treeHtml || (hasFilters
        ? `<div class="empty-state scope-list-empty-filter"><p>No scopes match your filters.</p></div>`
        : "");

    const html = [
        buildSectionHtml("Pinned", "icon-pin", pinnedHtml, { className: "scope-list-section--pinned" }),
        buildSectionHtml("Recent", "icon-history", recentHtml, { className: "scope-list-section--recent" }),
        mainHtml
            ? `<div class="scope-list-main">${mainHtml}</div>`
            : (!pinnedHtml && !recentHtml && !archivedHtml
                ? `<div class="empty-state"><i class="icon-inbox"></i><p>No test scopes yet.</p></div>`
                : ""),
        buildSectionHtml(
            "Archived",
            "icon-archive",
            archivedHtml,
            {
                hidden: !normalized.showArchived,
                className: "scope-list-section--archived",
            },
        ),
    ].join("");

    container.innerHTML = html;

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
    onTogglePin,
    onArchiveScope,
    onUnarchiveScope,
    runWithUnsavedGuard,
}) {
    let dragPayload = null;
    let dropMarker = null;

    function ensureDropMarker() {
        if (!dropMarker) {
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
        return [...container.querySelectorAll(".scope-list-main > .scope-list-root-item, .scope-list-main > .scope-folder")];
    }

    function resolveDropTarget(element) {
        const folderBody = element.closest("[data-drop-container]");
        const mainList = container.querySelector(".scope-list-main") || container;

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
        if (!row || !mainList.contains(row)) {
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
        });

        handle.addEventListener("dragend", () => {
            dragPayload = null;
            clearDropUi();
        });
    });

    const dropZones = [
        container.querySelector(".scope-list-main"),
        container,
        ...container.querySelectorAll("[data-drop-container]"),
    ].filter(Boolean);

    dropZones.forEach((zone) => {
        zone.addEventListener("dragover", (event) => {
            if (!dragPayload) {
                return;
            }
            event.preventDefault();
            zone.classList.add("drag-over");
        });

        zone.addEventListener("dragleave", (event) => {
            if (!zone.contains(event.relatedTarget)) {
                zone.classList.remove("drag-over");
            }
        });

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
        });
    });

    container.querySelectorAll(".scope-folder-header").forEach((header) => {
        header.addEventListener("dragover", (event) => {
            if (!dragPayload || dragPayload.kind !== "scope") {
                return;
            }
            event.preventDefault();
            header.classList.add("drag-over");
        });
        header.addEventListener("dragleave", () => header.classList.remove("drag-over"));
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
        });
    });

    container.querySelectorAll(".project-item[data-scope-name]").forEach((item) => {
        item.addEventListener("click", (event) => {
            if (event.target.closest(".project-item-drag-handle, .scope-item-action")) {
                return;
            }
            const name = item.dataset.scopeName;
            runWithUnsavedGuard(async () => {
                await onOpenScope(name);
            });
        });
    });

    container.querySelectorAll(".scope-item-pin").forEach((button) => {
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            onTogglePin?.(button.dataset.scopeName);
        });
    });

    container.querySelectorAll(".scope-item-archive").forEach((button) => {
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            onArchiveScope?.(button.dataset.scopeName);
        });
    });

    container.querySelectorAll(".scope-item-unarchive").forEach((button) => {
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            onUnarchiveScope?.(button.dataset.scopeName);
        });
    });

    container.querySelectorAll(".scope-folder-toggle").forEach((button) => {
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            const folderId = button.closest("[data-folder-id]")?.dataset.folderId;
            if (!folderId) {
                return;
            }
            onLayoutChange(toggleFolderCollapsed(layout, folderId));
        });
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
        });
    });

    container.querySelectorAll(".scope-folder-delete").forEach((button) => {
        button.addEventListener("click", async (event) => {
            event.stopPropagation();
            const folderId = button.closest("[data-folder-id]")?.dataset.folderId;
            if (!folderId) {
                return;
            }
            await onDeleteFolder(folderId);
        });
    });
}

export { SCOPE_STATUS };
