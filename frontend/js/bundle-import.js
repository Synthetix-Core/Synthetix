import { applyTeamBundle, previewTeamBundle } from "./api.js";

let reviewState = null;
let onCompleteCallback = null;

function getOverlay() {
    return document.getElementById("bundle-review-overlay");
}

function statusLabel(status) {
    const labels = {
        new: "New",
        modified: "Modified",
        unchanged: "Unchanged",
        deleted: "Removed",
    };
    return labels[status] || status;
}

function statusIcon(status) {
    const icons = {
        new: "icon-plus",
        modified: "icon-pencil",
        unchanged: "icon-check-circle",
        deleted: "icon-minus-circle",
    };
    return icons[status] || "icon-circle";
}

function collectCheckedIds(root) {
    const ids = [];

    function walk(node) {
        if (!node) {
            return;
        }
        if (node.checked) {
            ids.push(node.id);
        }
        (node.children || []).forEach(walk);
    }

    (root.scopes || []).forEach(walk);
    return ids;
}

function setNodeChecked(node, checked) {
    node.checked = checked;
    (node.children || []).forEach((child) => setNodeChecked(child, checked));
}

function findNodeById(scopes, id) {
    let found = null;

    function walk(node) {
        if (found || !node) {
            return;
        }
        if (node.id === id) {
            found = node;
            return;
        }
        (node.children || []).forEach(walk);
    }

    scopes.forEach(walk);
    return found;
}

function renderTreeNode(node, depth = 0) {
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;
    const row = document.createElement("div");
    row.className = `bundle-tree-row depth-${depth}`;
    row.dataset.nodeId = node.id;

    row.innerHTML = `
        <label class="bundle-tree-label">
            <input type="checkbox" class="bundle-tree-check" data-node-id="${node.id}" ${node.checked ? "checked" : ""}>
            <span class="bundle-tree-status bundle-status-${node.status}">
                <i class="${statusIcon(node.status)}"></i>
                ${statusLabel(node.status)}
            </span>
            <span class="bundle-tree-text">
                <strong>${node.label || node.name || node.id}</strong>
                ${node.detail ? `<span class="bundle-tree-detail">${node.detail}</span>` : ""}
            </span>
        </label>
        ${hasChildren ? `<button type="button" class="bundle-tree-toggle" data-toggle-id="${node.id}" aria-expanded="false" aria-label="Show details"><i class="icon-chevron-right"></i></button>` : ""}
    `;

    const container = document.createElement("div");
    container.className = "bundle-tree-node";
    container.appendChild(row);

    if (hasChildren) {
        const childrenEl = document.createElement("div");
        childrenEl.className = "bundle-tree-children hidden";
        childrenEl.dataset.parentId = node.id;
        node.children.forEach((child) => childrenEl.appendChild(renderTreeNode(child, depth + 1)));
        container.appendChild(childrenEl);
    }

    return container;
}

function renderReview(preview) {
    const summaryEl = document.getElementById("bundle-review-summary");
    const treeEl = document.getElementById("bundle-review-tree");
    if (!summaryEl || !treeEl) {
        return;
    }

    const { summary, scopeCount, attachmentCount, folderCount = 0, sourceProfile } = preview;
    const folderSummary = folderCount > 0
        ? `<span><strong>${folderCount}</strong> folder(s)</span>`
        : "";
    const mergeHint = sourceProfile
        ? `<p class="bundle-review-hint">Sidebar folders from <strong>${sourceProfile}</strong> are applied automatically on merge.</p>`
        : "";
    summaryEl.innerHTML = `
        <span><strong>${scopeCount}</strong> scope(s)</span>
        <span><strong>${attachmentCount}</strong> screenshot(s)</span>
        ${folderSummary}
        <span class="bundle-summary-new">${summary.new} new</span>
        <span class="bundle-summary-modified">${summary.modified} modified</span>
        <span class="bundle-summary-unchanged">${summary.unchanged} unchanged</span>
        ${mergeHint}
    `;

    treeEl.innerHTML = "";
    (preview.scopes || []).forEach((scope) => {
        treeEl.appendChild(renderTreeNode(scope, 0));
    });

    treeEl.querySelectorAll(".bundle-tree-check").forEach((input) => {
        input.addEventListener("change", (event) => {
            const nodeId = event.target.dataset.nodeId;
            const node = findNodeById(reviewState.scopes, nodeId);
            if (!node) {
                return;
            }
            setNodeChecked(node, event.target.checked);
            treeEl.querySelectorAll(`.bundle-tree-check[data-node-id="${CSS.escape(nodeId)}"]`)
                .forEach((el) => { el.checked = event.target.checked; });
        });
    });

    treeEl.querySelectorAll(".bundle-tree-toggle").forEach((button) => {
        button.addEventListener("click", () => {
            const parentId = button.dataset.toggleId;
            const children = treeEl.querySelector(`.bundle-tree-children[data-parent-id="${CSS.escape(parentId)}"]`);
            if (!children) {
                return;
            }
            const hidden = children.classList.toggle("hidden");
            const expanded = !hidden;
            button.setAttribute("aria-expanded", expanded ? "true" : "false");
            button.setAttribute("aria-label", expanded ? "Hide details" : "Show details");
            button.innerHTML = expanded
                ? '<i class="icon-chevron-down"></i>'
                : '<i class="icon-chevron-right"></i>';
        });
    });
}

export function openBundleReview(preview, { onComplete } = {}) {
    reviewState = preview;
    if (onComplete) {
        onCompleteCallback = onComplete;
    }
    const overlay = getOverlay();
    if (!overlay) {
        return;
    }
    renderReview(preview);
    overlay.classList.remove("hidden");
}

export function closeBundleReview() {
    getOverlay()?.classList.add("hidden");
    reviewState = null;
}

export async function uploadBundleForReview(file) {
    return previewTeamBundle(file);
}

export function bindBundleReview({ toast, onComplete } = {}) {
    onCompleteCallback = onComplete || null;
    const overlay = getOverlay();
    if (!overlay) {
        return;
    }

    document.getElementById("bundle-review-close")?.addEventListener("click", closeBundleReview);
    document.getElementById("bundle-review-cancel")?.addEventListener("click", closeBundleReview);
    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) {
            closeBundleReview();
        }
    });

    document.getElementById("bundle-review-select-all")?.addEventListener("click", () => {
        if (!reviewState) {
            return;
        }
        reviewState.scopes.forEach((scope) => setNodeChecked(scope, true));
        renderReview(reviewState);
    });

    document.getElementById("bundle-review-select-changes")?.addEventListener("click", () => {
        if (!reviewState) {
            return;
        }
        reviewState.scopes.forEach((scope) => {
            setNodeChecked(scope, scope.status !== "unchanged");
        });
        renderReview(reviewState);
    });

    document.getElementById("bundle-review-apply")?.addEventListener("click", async () => {
        if (!reviewState?.bundleId) {
            return;
        }
        const selectedIds = collectCheckedIds(reviewState);
        const isWorkspaceMerge = Boolean(reviewState.sourceProfile);
        const hasFolders = (reviewState.folderCount || 0) > 0;
        if (!selectedIds.length && !(isWorkspaceMerge && hasFolders)) {
            toast?.("Select at least one item to import.", "warning");
            return;
        }

        const applyBtn = document.getElementById("bundle-review-apply");
        if (applyBtn) {
            applyBtn.disabled = true;
            applyBtn.innerHTML = '<i class="icon-loader"></i><span>Applying…</span>';
        }

        try {
            const result = await applyTeamBundle(reviewState.bundleId, selectedIds);
            const { sourceProfile, targetProfile } = reviewState;
            let mergeLabel;
            if (sourceProfile) {
                const folderBit = result.layoutApplied
                    ? ` Folders updated${result.folderCount ? ` (${result.folderCount})` : ""}.`
                    : "";
                mergeLabel = `Merged ${result.count} test scope(s) from workspace "${sourceProfile}".${folderBit}`;
            } else {
                mergeLabel = `Imported ${result.count} test scope(s) from team bundle.`;
            }
            closeBundleReview();
            await onCompleteCallback?.({
                ...result,
                sourceProfile,
                targetProfile,
            });
            toast?.(mergeLabel, "success");
        } catch (error) {
            toast?.(error.message, "error");
        } finally {
            if (applyBtn) {
                applyBtn.disabled = false;
                applyBtn.innerHTML = '<i class="icon-check"></i><span>Apply selected changes</span>';
            }
        }
    });
}
