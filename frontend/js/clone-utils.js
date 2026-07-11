import { groupRef, isGroupRef } from "./group-edges.js";
import { slugify } from "./project-store.js";

export function newId() {
    return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function cloneSections(sections = []) {
    return sections.map((section) => ({
        ...section,
        id: newId(),
        fields: (section.fields || []).map((field) => ({
            ...field,
            id: newId(),
        })),
    }));
}

export function cloneNode(node, offset = { x: 48, y: 48 }) {
    return {
        ...structuredClone(node),
        id: newId(),
        x: Number(node.x || 0) + offset.x,
        y: Number(node.y || 0) + offset.y,
        sections: (node.type === "subproject" || node.type === "output") ? [] : cloneSections(node.sections),
        runStatus: node.runStatus || "not_run",
    };
}

export function remapGraph(graph, offset = { x: 48, y: 48 }) {
    const idMap = new Map();
    const nodes = (graph.nodes || []).map((node) => {
        const cloned = cloneNode(node, offset);
        idMap.set(node.id, cloned.id);
        return cloned;
    });

    const edges = (graph.edges || []).map((edge) => ({
        ...structuredClone(edge),
        id: newId(),
        from: idMap.get(edge.from) || edge.from,
        to: idMap.get(edge.to) || edge.to,
    }));

    const groupIdMap = new Map();
    const groups = (graph.groups || []).map((group) => {
        const cloned = {
            ...structuredClone(group),
            id: newId(),
            nodeIds: (group.nodeIds || []).map((id) => idMap.get(id)).filter(Boolean),
        };
        groupIdMap.set(group.id, cloned.id);
        return cloned;
    }).filter((group) => group.nodeIds.length >= 2);

    const groupEdges = (graph.groupEdges || []).map((edge) => {
        const from = String(edge.from).startsWith("group:")
            ? (groupIdMap.get(edge.from.slice(6)) ? `group:${groupIdMap.get(edge.from.slice(6))}` : null)
            : (idMap.get(edge.from) || null);
        const to = String(edge.to).startsWith("group:")
            ? (groupIdMap.get(edge.to.slice(6)) ? `group:${groupIdMap.get(edge.to.slice(6))}` : null)
            : (idMap.get(edge.to) || null);
        if (!from || !to) {
            return null;
        }
        return { ...structuredClone(edge), id: newId(), from, to };
    }).filter(Boolean);

    return { nodes, edges, groups, groupEdges };
}

export function uniqueSlug(baseLabel, existingSlugs) {
    const base = slugify(baseLabel) || "module";
    if (!existingSlugs.has(base)) {
        return base;
    }
    let index = 2;
    while (existingSlugs.has(`${base}_${index}`)) {
        index += 1;
    }
    return `${base}_${index}`;
}

export function duplicateModuleInPayload(data, sourceSlug, labelSuffix = " (copy)") {
    const sourceModule = data.subProjects?.[sourceSlug];
    const sourceNode = (data.overview?.nodes || []).find((node) => node.slug === sourceSlug);
    if (!sourceModule || !sourceNode) {
        throw new Error("Test module not found.");
    }

    const existingSlugs = new Set(Object.keys(data.subProjects || {}));
    const label = `${sourceNode.label || sourceSlug}${labelSuffix}`.trim();
    const slug = uniqueSlug(label, existingSlugs);
    const graph = remapGraph({
        nodes: sourceModule.nodes || [],
        edges: sourceModule.edges || [],
        groups: sourceModule.groups || [],
        groupEdges: sourceModule.groupEdges || [],
    });

    const moduleNode = cloneNode({
        ...sourceNode,
        label,
        slug,
        type: "subproject",
        sections: [],
    }, { x: 64, y: 64 });

    moduleNode.slug = slug;

    data.subProjects[slug] = {
        meta: { label: sourceModule.meta?.label ? `${sourceModule.meta.label}${labelSuffix}`.trim() : label },
        nodes: graph.nodes,
        edges: graph.edges,
        groups: graph.groups || [],
        groupEdges: graph.groupEdges || [],
    };
    data.overview.nodes.push(moduleNode);

    return { slug, nodeId: moduleNode.id };
}

export function duplicateNodesInGraph(graph, nodeIds, offset = { x: 48, y: 48 }) {
    const selected = nodeIds
        .map((id) => graph.nodes.find((node) => node.id === id))
        .filter(Boolean);
    if (selected.length === 0) {
        return { nodes: [], edges: [], idMap: new Map(), groups: [], groupIdMap: new Map() };
    }

    const idMap = new Map();
    const newNodes = selected.map((node) => {
        const cloned = cloneNode(node, offset);
        idMap.set(node.id, cloned.id);
        return cloned;
    });

    const selectedSet = new Set(nodeIds);
    const newEdges = (graph.edges || [])
        .filter((edge) => selectedSet.has(edge.from) && selectedSet.has(edge.to))
        .map((edge) => ({
            ...structuredClone(edge),
            id: newId(),
            from: idMap.get(edge.from),
            to: idMap.get(edge.to),
        }))
        .filter((edge) => edge.from && edge.to);

    const groupIdMap = new Map();
    const newGroups = (graph.groups || [])
        .filter((group) => (group.nodeIds || []).length >= 2
            && (group.nodeIds || []).every((id) => selectedSet.has(id)))
        .map((group) => {
            const cloned = {
                ...structuredClone(group),
                id: newId(),
                nodeIds: group.nodeIds.map((id) => idMap.get(id)).filter(Boolean),
            };
            groupIdMap.set(group.id, cloned.id);
            return cloned;
        })
        .filter((group) => group.nodeIds.length >= 1);

    return { nodes: newNodes, edges: newEdges, idMap, groups: newGroups, groupIdMap };
}

function parseGroupId(ref) {
    return String(ref || "").startsWith("group:") ? ref.slice(6) : ref;
}

function collectGroupEdgesForDuplicate(groupEdges, groups, selectedSet, groupId) {
    const seen = new Set();
    const collected = [];

    const push = (edge) => {
        if (!edge?.id || seen.has(edge.id)) {
            return;
        }
        seen.add(edge.id);
        collected.push(structuredClone(edge));
    };

    (groupEdges || []).filter((edge) => {
        const fromOk = isGroupRef(edge.from)
            ? (groups || []).some((g) => groupRef(g.id) === edge.from
                && (g.nodeIds || []).every((id) => selectedSet.has(id)))
            : selectedSet.has(edge.from);
        const toOk = isGroupRef(edge.to)
            ? (groups || []).some((g) => groupRef(g.id) === edge.to
                && (g.nodeIds || []).every((id) => selectedSet.has(id)))
            : selectedSet.has(edge.to);
        return fromOk && toOk;
    }).forEach(push);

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

function remapGroupEdgesForDuplicate(groupEdges, idMap, groupIdMap, sourceNodeIds) {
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

        return { ...structuredClone(edge), id: newId(), from, to };
    }).filter(Boolean);
}

export function duplicateNodesInGraphWithLinks(graph, nodeIds, groupId = null, offset = { x: 48, y: 48 }) {
    const selectedSet = new Set(nodeIds);
    const result = duplicateNodesInGraph(graph, nodeIds, offset);
    const collected = collectGroupEdgesForDuplicate(
        graph.groupEdges,
        graph.groups,
        selectedSet,
        groupId,
    );
    const groupEdges = remapGroupEdgesForDuplicate(
        collected,
        result.idMap,
        result.groupIdMap,
        nodeIds,
    );
    return { ...result, groupEdges };
}

export function cloneScopePayload(payload, newName) {
    const cloned = structuredClone(payload);
    cloned.meta = {
        ...(cloned.meta || {}),
        name: newName,
    };

    cloned.subProjects = cloned.subProjects || {};
    const origOverview = payload.overview || { nodes: [], edges: [] };
    const overviewGraph = remapGraph({
        nodes: origOverview.nodes || [],
        edges: origOverview.edges || [],
        groups: origOverview.groups || [],
        groupEdges: origOverview.groupEdges || [],
    }, { x: 0, y: 0 });

    (origOverview.nodes || []).forEach((orig, index) => {
        const next = overviewGraph.nodes[index];
        if (orig.type === "subproject" && orig.slug && next) {
            next.slug = orig.slug;
        }
    });
    cloned.overview = overviewGraph;

    const nextSubProjects = {};
    Object.entries(cloned.subProjects).forEach(([slug, module]) => {
        const graph = remapGraph({
            nodes: module.nodes || [],
            edges: module.edges || [],
            groups: module.groups || [],
            groupEdges: module.groupEdges || [],
        }, { x: 0, y: 0 });
        nextSubProjects[slug] = {
            meta: structuredClone(module.meta || { label: slug }),
            nodes: graph.nodes,
            edges: graph.edges,
            groups: graph.groups || [],
            groupEdges: graph.groupEdges || [],
        };
    });
    cloned.subProjects = nextSubProjects;

    return cloned;
}
