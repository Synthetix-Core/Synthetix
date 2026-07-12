export const LAYOUT_VERSION = 1;
export const MAX_RECENT_SCOPES = 8;

export function createEmptyLayout() {
    return {
        version: LAYOUT_VERSION,
        tree: [],
        collapsedFolderIds: [],
        pinnedScopeNames: [],
        recentScopeNames: [],
        archivedScopeNames: [],
        showArchived: false,
    };
}

export function newFolderId() {
    return `f_${crypto.randomUUID?.().slice(0, 10) || Date.now().toString(36)}`;
}

function cleanScopeList(raw, scopeNames, { limit = null } = {}) {
    const names = new Set(scopeNames);
    const seen = new Set();
    const result = [];
    (raw || []).forEach((name) => {
        if (names.has(name) && !seen.has(name)) {
            seen.add(name);
            result.push(name);
        }
    });
    return limit ? result.slice(0, limit) : result;
}

export function normalizeScopeLayout(layout, scopeNames) {
    const names = new Set(scopeNames);
    const seen = new Set();
    const archived = new Set(cleanScopeList(layout?.archivedScopeNames, scopeNames));
    const tree = [];

    function collectScopes(rawScopes) {
        const result = [];
        (rawScopes || []).forEach((name) => {
            if (names.has(name) && !seen.has(name) && !archived.has(name)) {
                seen.add(name);
                result.push(name);
            }
        });
        return result;
    }

    (layout?.tree || []).forEach((node) => {
        if (node?.type === "folder" && node.id) {
            tree.push({
                type: "folder",
                id: node.id,
                label: (node.label || "Folder").trim() || "Folder",
                scopes: collectScopes(node.scopes),
            });
            return;
        }
        if (
            node?.type === "scope"
            && node.name
            && names.has(node.name)
            && !seen.has(node.name)
            && !archived.has(node.name)
        ) {
            seen.add(node.name);
            tree.push({ type: "scope", name: node.name });
        }
    });

    [...names].filter((name) => !seen.has(name) && !archived.has(name)).sort().forEach((name) => {
        tree.push({ type: "scope", name });
    });

    const folderIds = new Set(tree.filter((node) => node.type === "folder").map((node) => node.id));
    const collapsedFolderIds = (layout?.collapsedFolderIds || []).filter((id) => folderIds.has(id));

    return {
        version: LAYOUT_VERSION,
        tree,
        collapsedFolderIds,
        pinnedScopeNames: cleanScopeList(layout?.pinnedScopeNames, scopeNames),
        recentScopeNames: cleanScopeList(layout?.recentScopeNames, scopeNames, { limit: MAX_RECENT_SCOPES }),
        archivedScopeNames: cleanScopeList(layout?.archivedScopeNames, scopeNames),
        showArchived: Boolean(layout?.showArchived),
    };
}

function cloneLayout(layout) {
    return JSON.parse(JSON.stringify(layout));
}

function removeScopeFromTree(tree, scopeName) {
    tree.forEach((node) => {
        if (node.type === "folder") {
            node.scopes = node.scopes.filter((name) => name !== scopeName);
        }
    });
    return tree.filter((node) => !(node.type === "scope" && node.name === scopeName));
}

function findScopeLocation(tree, scopeName) {
    const rootIndex = tree.findIndex((node) => node.type === "scope" && node.name === scopeName);
    if (rootIndex >= 0) {
        return { container: "root", index: rootIndex };
    }
    for (const node of tree) {
        if (node.type !== "folder") {
            continue;
        }
        const index = node.scopes.indexOf(scopeName);
        if (index >= 0) {
            return { container: node.id, index };
        }
    }
    return null;
}

export function addScopeToLayout(layout, scopeName) {
    const next = cloneLayout(layout || createEmptyLayout());
    next.tree = next.tree || [];
    if (findScopeLocation(next.tree, scopeName)) {
        return next;
    }
    next.tree = removeScopeFromTree(next.tree, scopeName);
    next.tree.push({ type: "scope", name: scopeName });
    return next;
}

export function renameScopeInLayout(layout, oldName, newName) {
    const replaceName = (name) => (name === oldName ? newName : name);
    const next = cloneLayout(layout || createEmptyLayout());
    next.tree = (next.tree || []).map((node) => {
        if (node.type === "scope") {
            return { ...node, name: replaceName(node.name) };
        }
        if (node.type === "folder") {
            return { ...node, scopes: node.scopes.map(replaceName) };
        }
        return node;
    });
    next.pinnedScopeNames = (next.pinnedScopeNames || []).map(replaceName);
    next.recentScopeNames = (next.recentScopeNames || []).map(replaceName);
    next.archivedScopeNames = (next.archivedScopeNames || []).map(replaceName);
    return next;
}

export function removeScopeFromLayout(layout, scopeName) {
    const next = cloneLayout(layout || createEmptyLayout());
    next.tree = removeScopeFromTree(next.tree || [], scopeName);
    next.pinnedScopeNames = (next.pinnedScopeNames || []).filter((name) => name !== scopeName);
    next.recentScopeNames = (next.recentScopeNames || []).filter((name) => name !== scopeName);
    next.archivedScopeNames = (next.archivedScopeNames || []).filter((name) => name !== scopeName);
    return next;
}

export function createFolderInLayout(layout, label, insertIndex = null) {
    const next = cloneLayout(layout || createEmptyLayout());
    next.tree = next.tree || [];
    const folder = { type: "folder", id: newFolderId(), label: label.trim() || "Folder", scopes: [] };
    if (insertIndex === null || insertIndex < 0 || insertIndex > next.tree.length) {
        next.tree.push(folder);
    } else {
        next.tree.splice(insertIndex, 0, folder);
    }
    return next;
}

export function renameFolderInLayout(layout, folderId, label) {
    const next = cloneLayout(layout || createEmptyLayout());
    next.tree = (next.tree || []).map((node) => (
        node.type === "folder" && node.id === folderId
            ? { ...node, label: label.trim() || node.label }
            : node
    ));
    return next;
}

export function deleteFolderFromLayout(layout, folderId) {
    const next = cloneLayout(layout || createEmptyLayout());
    const tree = [];
    (next.tree || []).forEach((node) => {
        if (node.type === "folder" && node.id === folderId) {
            node.scopes.forEach((name) => tree.push({ type: "scope", name }));
            return;
        }
        tree.push(node);
    });
    next.tree = tree;
    next.collapsedFolderIds = (next.collapsedFolderIds || []).filter((id) => id !== folderId);
    return next;
}

export function toggleFolderCollapsed(layout, folderId) {
    const next = cloneLayout(layout || createEmptyLayout());
    const collapsed = new Set(next.collapsedFolderIds || []);
    if (collapsed.has(folderId)) {
        collapsed.delete(folderId);
    } else {
        collapsed.add(folderId);
    }
    next.collapsedFolderIds = [...collapsed];
    return next;
}

export function togglePinnedScope(layout, scopeName) {
    const next = cloneLayout(layout || createEmptyLayout());
    const pinned = new Set(next.pinnedScopeNames || []);
    if (pinned.has(scopeName)) {
        pinned.delete(scopeName);
    } else {
        pinned.add(scopeName);
    }
    next.pinnedScopeNames = [...pinned];
    return next;
}

export function touchRecentScope(layout, scopeName) {
    const next = cloneLayout(layout || createEmptyLayout());
    const recent = (next.recentScopeNames || []).filter((name) => name !== scopeName);
    recent.unshift(scopeName);
    next.recentScopeNames = recent.slice(0, MAX_RECENT_SCOPES);
    return next;
}

export function archiveScopeInLayout(layout, scopeName) {
    const next = cloneLayout(layout || createEmptyLayout());
    next.tree = removeScopeFromTree(next.tree || [], scopeName);
    const archived = new Set(next.archivedScopeNames || []);
    archived.add(scopeName);
    next.archivedScopeNames = [...archived];
    next.pinnedScopeNames = (next.pinnedScopeNames || []).filter((name) => name !== scopeName);
    next.recentScopeNames = (next.recentScopeNames || []).filter((name) => name !== scopeName);
    return next;
}

export function unarchiveScopeInLayout(layout, scopeName) {
    const next = cloneLayout(layout || createEmptyLayout());
    next.archivedScopeNames = (next.archivedScopeNames || []).filter((name) => name !== scopeName);
    if (!findScopeLocation(next.tree || [], scopeName)) {
        next.tree = next.tree || [];
        next.tree.push({ type: "scope", name: scopeName });
    }
    return next;
}

export function setShowArchived(layout, showArchived) {
    const next = cloneLayout(layout || createEmptyLayout());
    next.showArchived = Boolean(showArchived);
    return next;
}

export function applyLayoutMove(layout, drag, drop) {
    const next = cloneLayout(layout || createEmptyLayout());
    let tree = next.tree || [];

    if (drag.kind === "scope") {
        tree = removeScopeFromTree(tree, drag.id);
        const scopeName = drag.id;

        if (drop.container !== "root") {
            const folder = tree.find((node) => node.type === "folder" && node.id === drop.container);
            if (!folder) {
                return layout;
            }
            const index = Math.max(0, Math.min(drop.index, folder.scopes.length));
            folder.scopes.splice(index, 0, scopeName);
            next.tree = tree;
            return next;
        }

        const index = Math.max(0, Math.min(drop.index, tree.length));
        tree.splice(index, 0, { type: "scope", name: scopeName });
        next.tree = tree;
        return next;
    }

    if (drag.kind === "folder") {
        const fromIndex = tree.findIndex((node) => node.type === "folder" && node.id === drag.id);
        if (fromIndex < 0 || drop.container !== "root") {
            return layout;
        }
        const [folder] = tree.splice(fromIndex, 1);
        let targetIndex = drop.index;
        if (fromIndex < targetIndex) {
            targetIndex -= 1;
        }
        targetIndex = Math.max(0, Math.min(targetIndex, tree.length));
        tree.splice(targetIndex, 0, folder);
        next.tree = tree;
        return next;
    }

    return layout;
}

export function matchesScopeFilters(project, status, filters = {}) {
    const query = (filters.query || "").trim().toLowerCase();
    if (query && !project.name.toLowerCase().includes(query)) {
        return false;
    }
    if (filters.status && filters.status !== "all" && status !== filters.status) {
        return false;
    }
    return true;
}

export function getLayoutScopeNames(layout) {
    const names = [];
    (layout?.tree || []).forEach((node) => {
        if (node.type === "scope") {
            names.push(node.name);
            return;
        }
        if (node.type === "folder") {
            node.scopes.forEach((name) => names.push(name));
        }
    });
    (layout?.archivedScopeNames || []).forEach((name) => names.push(name));
    return names;
}
