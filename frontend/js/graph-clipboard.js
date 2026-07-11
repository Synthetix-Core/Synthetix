import {
    cloneNode,
    duplicateModuleInPayload,
    duplicateNodesInGraph,
    newId,
    remapGraph,
    uniqueSlug,
} from "./clone-utils.js";
import { groupRef, isGroupRef } from "./group-edges.js";
import { resolveNodeType } from "./graph.js";

function parseGroupId(ref) {
    return String(ref || "").startsWith("group:") ? ref.slice(6) : ref;
}

function resolveClipboardNodeIds(graph, selection) {
    const groupId = selection.groupId || graph.selectedGroupId || null;
    if (groupId) {
        const group = graph.getGroup?.(groupId);
        if (group?.nodeIds?.length) {
            return { nodeIds: [...group.nodeIds], groupId };
        }
    }

    const nodeIds = selection.nodes?.length
        ? [...selection.nodes]
        : (graph.selectedNodeIds?.length
            ? [...graph.selectedNodeIds]
            : (graph.selectedNodeId ? [graph.selectedNodeId] : []));

    return { nodeIds, groupId: null };
}

function graphPayloadFromStore(store, graph) {
    const exported = graph.exportGraph?.();
    if (exported?.nodes) {
        return {
            nodes: exported.nodes,
            edges: exported.edges || [],
            groups: exported.groups || graph.graphGroups?.getGroups?.() || graph.groups || [],
            groupEdges: exported.groupEdges || graph.groupEdges || [],
        };
    }
    return store.getCurrentGraph();
}

function filterInternalGroupEdges(groupEdges, groups, selectedSet) {
    return (groupEdges || []).filter((edge) => {
        const fromOk = isGroupRef(edge.from)
            ? (groups || []).some((g) => groupRef(g.id) === edge.from
                && (g.nodeIds || []).every((id) => selectedSet.has(id)))
            : selectedSet.has(edge.from);
        const toOk = isGroupRef(edge.to)
            ? (groups || []).some((g) => groupRef(g.id) === edge.to
                && (g.nodeIds || []).every((id) => selectedSet.has(id)))
            : selectedSet.has(edge.to);
        return fromOk && toOk;
    });
}

function collectGroupEdgesForCopy(groupEdges, groups, selectedSet, groupId) {
    const seen = new Set();
    const collected = [];

    const push = (edge) => {
        if (!edge?.id || seen.has(edge.id)) {
            return;
        }
        seen.add(edge.id);
        collected.push(structuredClone(edge));
    };

    filterInternalGroupEdges(groupEdges, groups, selectedSet).forEach(push);

    if (groupId) {
        const ref = groupRef(groupId);
        (groupEdges || []).forEach((edge) => {
            if (edge.from === ref || edge.to === ref) {
                push(edge);
            }
        });
    }

    return collected;
}

function collectEdgesForCopy(edges, selectedSet) {
    return (edges || []).filter((edge) => {
        const fromSelected = selectedSet.has(edge.from);
        const toSelected = selectedSet.has(edge.to);
        return (fromSelected && toSelected) || (fromSelected && !toSelected) || (!fromSelected && toSelected);
    }).map((edge) => structuredClone(edge));
}

function remapGroupEdgesForPaste(groupEdges, idMap, groupIdMap, sourceNodeIds) {
    const sourceSet = new Set(sourceNodeIds);
    return (groupEdges || []).map((edge) => {
        let from = edge.from;
        let to = edge.to;

        if (isGroupRef(from)) {
            const mapped = groupIdMap.get(parseGroupId(from));
            from = mapped ? groupRef(mapped) : from;
        } else if (sourceSet.has(from)) {
            from = idMap.get(from) || null;
        }

        if (isGroupRef(to)) {
            const mapped = groupIdMap.get(parseGroupId(to));
            to = mapped ? groupRef(mapped) : to;
        } else if (sourceSet.has(to)) {
            to = idMap.get(to) || null;
        }

        if (!from || !to) {
            return null;
        }

        return {
            ...structuredClone(edge),
            id: newId(),
            from,
            to,
        };
    }).filter(Boolean);
}

function duplicateExternalEdges(allEdges, sourceIds, idMap) {
    const sourceSet = new Set(sourceIds);
    return (allEdges || []).filter((edge) => {
        const fromSelected = sourceSet.has(edge.from);
        const toSelected = sourceSet.has(edge.to);
        return (fromSelected && !toSelected) || (!fromSelected && toSelected);
    }).map((edge) => ({
        ...structuredClone(edge),
        id: newId(),
        from: sourceSet.has(edge.from) ? idMap.get(edge.from) : edge.from,
        to: sourceSet.has(edge.to) ? idMap.get(edge.to) : edge.to,
    })).filter((edge) => edge.from && edge.to);
}

function buildSelectionPayload(store, graph, selection) {
    const { nodeIds, groupId } = resolveClipboardNodeIds(graph, selection);
    if (!nodeIds.length) {
        return null;
    }

    const current = graphPayloadFromStore(store, graph);
    const selectedSet = new Set(nodeIds);
    const nodes = current.nodes.filter((n) => selectedSet.has(n.id)).map((n) => structuredClone(n));
    if (!nodes.length) {
        return null;
    }

    const edges = collectEdgesForCopy(current.edges, selectedSet);
    const groups = (current.groups || []).filter((g) => (
        (groupId && g.id === groupId)
        || (g.nodeIds || []).every((id) => selectedSet.has(id))
    )).map((g) => structuredClone(g));
    const groupEdges = collectGroupEdgesForCopy(
        current.groupEdges,
        current.groups,
        selectedSet,
        groupId,
    );

    return { nodeIds, groupId, nodes, edges, groups, groupEdges };
}

export function buildGraphClipboard(store, graph, selection) {
    const payload = buildSelectionPayload(store, graph, selection);
    if (!payload) {
        return null;
    }

    const { nodeIds, groupId, nodes, edges, groups, groupEdges } = payload;

    if (store.isOverview()) {
        if (groupId || nodeIds.length > 1) {
            return {
                kind: "overview-group",
                groupId,
                nodes,
                edges,
                groups,
                groupEdges,
                sourceProject: store.projectName,
                sourceView: "overview",
            };
        }

        const node = graph.getNode(nodeIds[0]);
        if (resolveNodeType(node?.type) !== "subproject" || !node?.slug) {
            return null;
        }
        return {
            kind: "module",
            slug: node.slug,
            overviewNode: structuredClone({
                ...node,
                label: graph.plainLabel(node.label),
            }),
            module: structuredClone(store.data.subProjects[node.slug]),
            sourceProject: store.projectName,
            sourceView: "overview",
        };
    }

    return {
        kind: "steps",
        groupId,
        nodes,
        edges,
        groups,
        groupEdges,
        sourceProject: store.projectName,
        sourceView: store.view,
    };
}

function pasteSelectionPayload(store, clipboard, offset) {
    const current = store.getCurrentGraph();
    const sourceIds = clipboard.nodes.map((n) => n.id);
    const sourceSet = new Set(sourceIds);
    const internalEdges = (clipboard.edges || []).filter((edge) => (
        sourceSet.has(edge.from) && sourceSet.has(edge.to)
    ));
    const { nodes, edges, groups, idMap, groupIdMap } = duplicateNodesInGraph(
        {
            nodes: clipboard.nodes,
            edges: internalEdges,
            groups: clipboard.groups,
        },
        sourceIds,
        offset,
    );
    const externalEdges = duplicateExternalEdges(clipboard.edges, sourceIds, idMap);
    const groupEdges = remapGroupEdgesForPaste(clipboard.groupEdges, idMap, groupIdMap, sourceIds);

    current.nodes.push(...nodes);
    current.edges.push(...edges, ...externalEdges);
    current.groups = [...(current.groups || []), ...groups];
    current.groupEdges = [...(current.groupEdges || []), ...groupEdges];

    return { count: nodes.length, kind: clipboard.kind, nodeIds: nodes.map((n) => n.id) };
}

export function pasteGraphClipboard(store, graph, clipboard, offset = { x: 48, y: 48 }) {
    if (!clipboard) {
        return { count: 0 };
    }

    if (clipboard.kind === "module") {
        if (!store.isOverview()) {
            throw new Error("Open the overview to paste a test module.");
        }
        if (clipboard.sourceProject === store.projectName && store.data.subProjects[clipboard.slug]) {
            const { slug, nodeId } = duplicateModuleInPayload(store.data, clipboard.slug);
            return { count: 1, kind: "module", slug, nodeId, nodeIds: [nodeId] };
        }
        if (!clipboard.module || !clipboard.overviewNode) {
            throw new Error("Copied module data is incomplete.");
        }
        const existingSlugs = new Set(Object.keys(store.data.subProjects || {}));
        const label = clipboard.overviewNode.label || clipboard.slug || "Module";
        const slug = uniqueSlug(label, existingSlugs);
        const remapped = remapGraph({
            nodes: clipboard.module.nodes || [],
            edges: clipboard.module.edges || [],
            groups: clipboard.module.groups || [],
            groupEdges: clipboard.module.groupEdges || [],
        }, { x: 64, y: 64 });
        const moduleNode = cloneNode({
            ...clipboard.overviewNode,
            label,
            slug,
            type: "subproject",
            sections: [],
        }, { x: 64, y: 64 });
        moduleNode.slug = slug;
        store.data.subProjects[slug] = {
            meta: { label: clipboard.module.meta?.label || label },
            nodes: remapped.nodes,
            edges: remapped.edges,
            groups: remapped.groups,
            groupEdges: remapped.groupEdges || [],
        };
        store.data.overview.nodes.push(moduleNode);
        return { count: 1, kind: "module", slug, nodeId: moduleNode.id, nodeIds: [moduleNode.id] };
    }

    if (clipboard.kind === "overview-group") {
        if (!store.isOverview()) {
            throw new Error("Open the overview to paste a module group.");
        }
        return pasteSelectionPayload(store, clipboard, offset);
    }

    if (clipboard.kind === "steps") {
        if (store.isOverview()) {
            throw new Error("Open a module flow to paste test steps.");
        }
        return pasteSelectionPayload(store, clipboard, offset);
    }

    return { count: 0 };
}
