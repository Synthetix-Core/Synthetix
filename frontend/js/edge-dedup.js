import { groupRef, isGroupRef, parseGroupRef } from "./group-edges.js";

export function directedEdgeKey(from, to) {
    return `${String(from)}__${String(to)}`;
}

export function dedupeDirectedEdges(edges = []) {
    const seen = new Set();
    const result = [];

    (edges || []).forEach((edge) => {
        if (!edge?.from || !edge?.to || edge.from === edge.to) {
            return;
        }
        const key = directedEdgeKey(edge.from, edge.to);
        if (seen.has(key)) {
            return;
        }
        seen.add(key);
        result.push({
            ...edge,
            id: key,
        });
    });

    return result;
}

function groupsContainingNode(nodeId, groups = []) {
    return (groups || []).filter((group) => (group.nodeIds || []).includes(nodeId));
}

export function hasDirectedEdge(from, to, visEdges = [], groupEdges = [], ignoreKeys = null) {
    const key = directedEdgeKey(from, to);
    if (ignoreKeys?.has(key)) {
        return false;
    }
    return (visEdges || []).some((edge) => directedEdgeKey(edge.from, edge.to) === key)
        || (groupEdges || []).some((edge) => directedEdgeKey(edge.from, edge.to) === key);
}

export function isRedundantLink(from, to, groups = [], visEdges = [], groupEdges = [], ignoreKey = null) {
    const fromId = String(from);
    const toId = String(to);
    const selfKey = directedEdgeKey(fromId, toId);
    const ignore = ignoreKey ? new Set([ignoreKey]) : null;

    const exists = (left, right) => hasDirectedEdge(left, right, visEdges, groupEdges, ignore);

    if (!ignore && exists(fromId, toId)) {
        return true;
    }

    const fromGroupId = parseGroupRef(fromId);
    const toGroupId = parseGroupRef(toId);

    if (!fromGroupId && !toGroupId) {
        for (const group of groupsContainingNode(fromId, groups)) {
            if (exists(groupRef(group.id), toId)) {
                return true;
            }
        }
        for (const group of groupsContainingNode(toId, groups)) {
            if (exists(fromId, groupRef(group.id))) {
                return true;
            }
        }
    }

    if (fromGroupId) {
        const group = (groups || []).find((item) => item.id === fromGroupId);
        for (const nodeId of group?.nodeIds || []) {
            if (exists(nodeId, toId)) {
                return true;
            }
        }
    }

    if (toGroupId) {
        const group = (groups || []).find((item) => item.id === toGroupId);
        for (const nodeId of group?.nodeIds || []) {
            if (exists(fromId, nodeId)) {
                return true;
            }
        }
    }

    return false;
}

export function pruneSemanticEdgeDuplicates(graph = {}, groups = []) {
    const visEdges = dedupeDirectedEdges(graph.edges);
    const groupEdges = dedupeDirectedEdges(graph.groupEdges);

    const prunedVis = visEdges.filter((edge) => !isRedundantLink(
        edge.from,
        edge.to,
        groups,
        visEdges,
        groupEdges,
        directedEdgeKey(edge.from, edge.to),
    ));

    const prunedGroup = groupEdges.filter((edge) => !isRedundantLink(
        edge.from,
        edge.to,
        groups,
        prunedVis,
        groupEdges,
        directedEdgeKey(edge.from, edge.to),
    ));

    return {
        ...graph,
        edges: prunedVis,
        groupEdges: prunedGroup,
    };
}

export function sanitizeGraphEdges(graph = {}) {
    const deduped = {
        ...graph,
        edges: dedupeDirectedEdges(graph.edges),
        groupEdges: dedupeDirectedEdges(graph.groupEdges),
    };
    return pruneSemanticEdgeDuplicates(deduped, graph.groups || []);
}

export function sanitizeProjectGraphs(data) {
    if (!data) {
        return data;
    }

    if (data.overview) {
        data.overview = sanitizeGraphEdges(data.overview);
    }

    Object.entries(data.subProjects || {}).forEach(([slug, module]) => {
        data.subProjects[slug] = sanitizeGraphEdges(module);
    });

    return data;
}
