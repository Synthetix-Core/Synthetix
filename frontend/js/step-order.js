function nodeLabel(node) {
    const label = node?.label || "Unnamed";
    return String(label).replace(/\n/g, " ").trim();
}

export function applyNodeOrder(nodes = [], nodeOrder = []) {
    if (!nodes?.length) {
        return [];
    }

    const lookup = new Map(nodes.filter((n) => n.id).map((n) => [n.id, n]));
    const ordered = [];
    const seen = new Set();

    (nodeOrder || []).forEach((id) => {
        if (lookup.has(id) && !seen.has(id)) {
            ordered.push(lookup.get(id));
            seen.add(id);
        }
    });

    nodes.forEach((node) => {
        if (node?.id && !seen.has(node.id)) {
            ordered.push(node);
        }
    });

    return ordered;
}

export function orderNodesByDependencies(nodes = [], edges = []) {
    if (!nodes?.length) {
        return [];
    }

    const lookup = new Map(nodes.filter((n) => n.id).map((n) => [n.id, n]));
    const incoming = new Map([...lookup.keys()].map((id) => [id, 0]));
    const adjacency = new Map([...lookup.keys()].map((id) => [id, []]));

    (edges || []).forEach((edge) => {
        const source = edge?.from;
        const target = edge?.to;
        if (!lookup.has(source) || !lookup.has(target) || source === target) {
            return;
        }
        adjacency.get(source).push(target);
        incoming.set(target, (incoming.get(target) || 0) + 1);
    });

    const queue = [...incoming.entries()]
        .filter(([, count]) => count === 0)
        .map(([id]) => id)
        .sort((a, b) => nodeLabel(lookup.get(a)).toLowerCase().localeCompare(nodeLabel(lookup.get(b)).toLowerCase()));

    const orderedIds = [];
    while (queue.length) {
        const current = queue.shift();
        orderedIds.push(current);
        const targets = [...(adjacency.get(current) || [])]
            .sort((a, b) => nodeLabel(lookup.get(a)).toLowerCase().localeCompare(nodeLabel(lookup.get(b)).toLowerCase()));
        targets.forEach((target) => {
            incoming.set(target, incoming.get(target) - 1);
            if (incoming.get(target) === 0) {
                queue.push(target);
                queue.sort((a, b) => nodeLabel(lookup.get(a)).toLowerCase().localeCompare(nodeLabel(lookup.get(b)).toLowerCase()));
            }
        });
    }

    const remaining = [...lookup.keys()].filter((id) => !orderedIds.includes(id));
    remaining.sort((a, b) => nodeLabel(lookup.get(a)).toLowerCase().localeCompare(nodeLabel(lookup.get(b)).toLowerCase()));
    orderedIds.push(...remaining);

    return orderedIds.map((id) => lookup.get(id)).filter(Boolean);
}

export function orderModuleSteps(nodes = [], edges = [], nodeOrder = null) {
    if (nodeOrder?.length) {
        return applyNodeOrder(nodes, nodeOrder);
    }
    return orderNodesByDependencies(nodes, edges);
}

export function getStepPosition(nodeId, nodes = [], edges = [], nodeOrder = null) {
    const ordered = orderModuleSteps(nodes, edges, nodeOrder);
    const index = ordered.findIndex((node) => node.id === nodeId);
    if (index < 0) {
        return { stepNumber: null, totalSteps: ordered.length, ordered };
    }
    return { stepNumber: index + 1, totalSteps: ordered.length, ordered };
}

export function buildNodeOrderFromNodes(nodes = []) {
    return (nodes || []).map((node) => node.id).filter(Boolean);
}

export function orderOverviewModules(nodes = [], nodeOrder = null) {
    if (nodeOrder?.length) {
        return applyNodeOrder(nodes, nodeOrder);
    }
    return [...(nodes || [])];
}
