import { getDependencyMeta } from "./edge-meta.js";

function plainModuleLabel(node) {
    return String(node?.label || node?.slug || "Module")
        .replace(/^\[Module\]\s*/i, "")
        .trim();
}

function pairKey(fromId, toId) {
    return fromId < toId ? `${fromId}|${toId}` : `${toId}|${fromId}`;
}

function isModuleNode(node) {
    return node?.type === "subproject";
}

function nodePosition(node) {
    return {
        x: Number(node?.x) || 0,
        y: Number(node?.y) || 0,
    };
}

function smoothForModuleEdge(from, to, edge, bidirectional, edges) {
    const fromPos = nodePosition(from);
    const toPos = nodePosition(to);
    const deltaX = toPos.x - fromPos.x;
    const deltaY = toPos.y - fromPos.y;
    const distance = Math.hypot(deltaX, deltaY) || 1;
    const roundness = Math.min(0.28, Math.max(0.1, 56 / distance));

    if (!bidirectional) {
        return { type: "continuous", roundness };
    }

    const hasReverse = edges.some((item) => item.from === to.id && item.to === from.id);
    if (!hasReverse) {
        return { type: "continuous", roundness };
    }

    const preferCcw = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY >= 0 : deltaX >= 0;
    const forward = edge.from === from.id;

    return {
        type: forward === preferCcw ? "curvedCCW" : "curvedCW",
        roundness: Math.min(0.2, Math.max(0.08, 42 / distance)),
    };
}

/** Improve overview module links: labels and position-aware curves. */
export function enhanceOverviewEdges(nodes = [], edges = []) {
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));

    const moduleEdgePairs = new Set();
    edges.forEach((edge) => {
        const from = nodeMap.get(edge.from);
        const to = nodeMap.get(edge.to);
        if (isModuleNode(from) && isModuleNode(to)) {
            moduleEdgePairs.add(pairKey(edge.from, edge.to));
        }
    });

    const bidirectionalPairs = new Set();
    moduleEdgePairs.forEach((key) => {
        const [a, b] = key.split("|");
        if (edges.some((e) => e.from === b && e.to === a)) {
            bidirectionalPairs.add(key);
        }
    });

    return edges.map((edge) => {
        const from = nodeMap.get(edge.from);
        const to = nodeMap.get(edge.to);
        if (!isModuleNode(from) || !isModuleNode(to)) {
            return edge;
        }

        const fromLabel = plainModuleLabel(from);
        const toLabel = plainModuleLabel(to);
        const bidirectional = bidirectionalPairs.has(pairKey(edge.from, edge.to));

        return {
            ...edge,
            fromLabel,
            toLabel,
            moduleLink: true,
            smooth: smoothForModuleEdge(from, to, edge, bidirectional, edges),
        };
    });
}

export function decorateModuleLinkEdge(edge, isDark = false) {
    const dep = getDependencyMeta(edge.dependency);
    const fromLabel = edge.fromLabel || "?";
    const toLabel = edge.toLabel || "?";
    let color = dep.color;
    if (isDark) {
        const darkMap = {
            required: "#f87171",
            optional: "#94a3b8",
            suggests: "#2dd4bf",
            parallel: "#60a5fa",
            conditional: "#a78bfa",
            fallback: "#fb923c",
            exclusive: "#f472b6",
        };
        color = darkMap[dep.label?.toLowerCase()] || darkMap[edge.dependency] || dep.color;
    }

    return {
        id: edge.id,
        from: edge.from,
        to: edge.to,
        dependency: edge.dependency,
        moduleLink: true,
        fromLabel: edge.fromLabel,
        toLabel: edge.toLabel,
        label: `${fromLabel} → ${toLabel} · ${dep.label}`,
        title: `${dep.label}: ${dep.hint}`,
        width: dep.width || 2,
        dashes: dep.dashes || false,
        color: { color, highlight: color, hover: color },
        font: {
            size: 12,
            align: "horizontal",
            color: isDark ? "#e2e8f0" : "#334155",
            strokeWidth: 0,
        },
        smooth: edge.smooth || { type: "continuous", roundness: 0.2 },
        arrows: { to: { enabled: true, scaleFactor: 0.6 } },
    };
}

export function countOverviewModuleEdges(nodes = [], edges = []) {
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));
    let manual = 0;
    edges.forEach((edge) => {
        const from = nodeMap.get(edge.from);
        const to = nodeMap.get(edge.to);
        if (isModuleNode(from) && isModuleNode(to)) {
            manual += 1;
        }
    });
    return { manual, exits: 0 };
}
