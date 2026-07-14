export const LAYOUT_VERSION = 1;

export function createEmptyLayout() {
    return { version: LAYOUT_VERSION, tree: [], collapsedFolderIds: [] };
}

export function newFolderId() {
    return `f_${crypto.randomUUID?.().slice(0, 10) || Date.now().toString(36)}`;
}

export function layoutHasFolders(layout) {
    return (layout?.tree || []).some((node) => node?.type === "folder");
}

export function normalizeScopeLayout(layout, scopeNames) {
    const names = new Set(scopeNames);
    const seen = new Set();
    const tree = [];

    function collectScopes(rawScopes) {
        const result = [];
        (rawScopes || []).forEach((name) => {
            if (names.has(name) && !seen.has(name)) {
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
        if (node?.type === "scope" && node.name && names.has(node.name) && !seen.has(node.name)) {
            seen.add(node.name);
            tree.push({ type: "scope", name: node.name });
        }
    });

    [...names].filter((name) => !seen.has(name)).sort().forEach((name) => {
        tree.push({ type: "scope", name });
    });

    const folderIds = new Set(tree.filter((node) => node.type === "folder").map((node) => node.id));
    const collapsedFolderIds = (layout?.collapsedFolderIds || []).filter((id) => folderIds.has(id));

    return { version: LAYOUT_VERSION, tree, collapsedFolderIds };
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
    const scopeNames = [];
    const walk = (tree) => {
        tree.forEach((node) => {
            if (node.type === "scope") {
                scopeNames.push(node.name === oldName ? newName : node.name);
            } else if (node.type === "folder") {
                node.scopes.forEach((name) => {
                    scopeNames.push(name === oldName ? newName : name);
                });
            }
        });
    };
    walk(layout?.tree || []);
    if (!scopeNames.includes(newName)) {
        scopeNames.push(newName);
    }
    const replaced = cloneLayout(layout);
    replaced.tree = (replaced.tree || []).map((node) => {
        if (node.type === "scope") {
            return { ...node, name: node.name === oldName ? newName : node.name };
        }
        if (node.type === "folder") {
            return {
                ...node,
                scopes: node.scopes.map((name) => (name === oldName ? newName : name)),
            };
        }
        return node;
    });
    return normalizeScopeLayout(replaced, scopeNames);
}

export function removeScopeFromLayout(layout, scopeName) {
    const next = cloneLayout(layout);
    next.tree = removeScopeFromTree(next.tree || [], scopeName);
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
    const next = cloneLayout(layout);
    next.tree = (next.tree || []).map((node) => (
        node.type === "folder" && node.id === folderId
            ? { ...node, label: label.trim() || node.label }
            : node
    ));
    return next;
}

export function deleteFolderFromLayout(layout, folderId) {
    const next = cloneLayout(layout);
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
    const next = cloneLayout(layout);
    const collapsed = new Set(next.collapsedFolderIds || []);
    if (collapsed.has(folderId)) {
        collapsed.delete(folderId);
    } else {
        collapsed.add(folderId);
    }
    next.collapsedFolderIds = [...collapsed];
    return next;
}

/**
 * Move a scope or root folder within the sidebar layout.
 * @param {object} layout
 * @param {{ kind: "scope"|"folder", id: string }} drag
 * @param {{ container: "root"|string, index: number, mode?: "before"|"inside" }} drop
 */
export function applyLayoutMove(layout, drag, drop) {
    const next = cloneLayout(layout);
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
    return names;
}
