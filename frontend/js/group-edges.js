import { computeGroupBounds } from "./graph-groups.js";
import { getDependencyMeta, resolveDependency } from "./edge-meta.js";
import { isDarkTheme } from "./theme.js";

export const GROUP_REF_PREFIX = "group:";

export function isGroupRef(ref) {
    return String(ref || "").startsWith(GROUP_REF_PREFIX);
}

export function groupRef(groupId) {
    return `${GROUP_REF_PREFIX}${groupId}`;
}

export function parseGroupRef(ref) {
    return String(ref || "").startsWith(GROUP_REF_PREFIX)
        ? ref.slice(GROUP_REF_PREFIX.length)
        : null;
}

export function edgeEndpoints(edge) {
    return { from: edge.from, to: edge.to };
}

function groupById(groups, groupId) {
    return (groups || []).find((group) => group.id === groupId) || null;
}

function nodeInGroup(groups, nodeId, groupId) {
    const group = groupById(groups, groupId);
    return Boolean(group?.nodeIds?.includes(String(nodeId)));
}

export function isInvalidGroupLink(from, to, groups = []) {
    const fromId = String(from);
    const toId = String(to);
    if (fromId === toId) {
        return true;
    }

    const fromGroupId = parseGroupRef(fromId);
    const toGroupId = parseGroupRef(toId);

    if (fromGroupId && toGroupId && fromGroupId === toGroupId) {
        return true;
    }
    if (fromGroupId && !isGroupRef(toId) && nodeInGroup(groups, toId, fromGroupId)) {
        return true;
    }
    if (toGroupId && !isGroupRef(fromId) && nodeInGroup(groups, fromId, toGroupId)) {
        return true;
    }

    return false;
}

function nearestBorderPoint(box, px, py) {
    const clampX = Math.max(box.left, Math.min(box.right, px));
    const clampY = Math.max(box.top, Math.min(box.bottom, py));
    const dLeft = px - box.left;
    const dRight = box.right - px;
    const dTop = py - box.top;
    const dBottom = box.bottom - py;
    const min = Math.min(dLeft, dRight, dTop, dBottom);

    if (min === dLeft) {
        return { x: box.left, y: clampY, side: "left" };
    }
    if (min === dRight) {
        return { x: box.right, y: clampY, side: "right" };
    }
    if (min === dTop) {
        return { x: clampX, y: box.top, side: "top" };
    }
    return { x: clampX, y: box.bottom, side: "bottom" };
}

function intersectBoxBorder(box, towardX, towardY) {
    const cx = (box.left + box.right) / 2;
    const cy = (box.top + box.bottom) / 2;
    const dx = towardX - cx;
    const dy = towardY - cy;

    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
        return { x: cx, y: box.top, side: "top" };
    }

    const towardInside = towardX >= box.left && towardX <= box.right
        && towardY >= box.top && towardY <= box.bottom;
    if (towardInside) {
        return nearestBorderPoint(box, towardX, towardY);
    }

    let bestT = Infinity;
    let best = null;

    const tryRay = (t, x, y, side) => {
        const onVertical = (side === "left" || side === "right")
            && y >= box.top - 0.5 && y <= box.bottom + 0.5;
        const onHorizontal = (side === "top" || side === "bottom")
            && x >= box.left - 0.5 && x <= box.right + 0.5;
        if (t > 0.001 && t < bestT && (onVertical || onHorizontal)) {
            bestT = t;
            best = { x, y, side };
        }
    };

    if (Math.abs(dx) > 0.001) {
        tryRay((box.left - cx) / dx, box.left, cy + ((box.left - cx) / dx) * dy, "left");
        tryRay((box.right - cx) / dx, box.right, cy + ((box.right - cx) / dx) * dy, "right");
    }
    if (Math.abs(dy) > 0.001) {
        tryRay((box.top - cy) / dy, cx + ((box.top - cy) / dy) * dx, box.top, "top");
        tryRay((box.bottom - cy) / dy, cx + ((box.bottom - cy) / dy) * dx, box.bottom, "bottom");
    }

    return best || { x: cx, y: box.top, side: "top" };
}

export function resolveEndpointCenter(network, endpoint, groups) {
    if (isGroupRef(endpoint)) {
        const groupId = parseGroupRef(endpoint);
        const group = groupById(groups, groupId);
        if (!group) {
            return null;
        }
        const bounds = computeGroupBounds(network, group.nodeIds);
        if (!bounds) {
            return null;
        }
        return {
            x: (bounds.left + bounds.right) / 2,
            y: (bounds.top + bounds.bottom) / 2,
            kind: "group",
            id: groupId,
            bounds,
        };
    }

    try {
        const box = network.getBoundingBox(endpoint);
        if (box) {
            return {
                x: (box.left + box.right) / 2,
                y: (box.top + box.bottom) / 2,
                kind: "node",
                id: endpoint,
                bounds: box,
            };
        }
    } catch {
        /* fallback */
    }

    const pos = network.getPositions([endpoint])[endpoint];
    if (!pos) {
        return null;
    }
    return { x: pos.x, y: pos.y, kind: "node", id: endpoint, bounds: null };
}

export function resolveEndpointAnchor(network, endpoint, groups, towardX, towardY) {
    const center = resolveEndpointCenter(network, endpoint, groups);
    if (!center) {
        return null;
    }

    if (center.bounds) {
        const border = intersectBoxBorder(center.bounds, towardX, towardY);
        return {
            x: border.x,
            y: border.y,
            side: border.side,
            kind: center.kind,
            id: center.id,
        };
    }

    const dx = towardX - center.x;
    const dy = towardY - center.y;
    const side = Math.abs(dx) >= Math.abs(dy)
        ? (dx >= 0 ? "right" : "left")
        : (dy >= 0 ? "bottom" : "top");

    return {
        x: center.x,
        y: center.y,
        side,
        kind: center.kind,
        id: center.id,
    };
}

function dependencyColor(dep, isDark) {
    const meta = getDependencyMeta(resolveDependency(dep));
    if (!isDark) {
        return meta.color;
    }
    const darkMap = {
        required: "#f87171",
        optional: "#94a3b8",
        suggests: "#2dd4bf",
        parallel: "#60a5fa",
        conditional: "#a78bfa",
        fallback: "#fb923c",
        exclusive: "#f472b6",
    };
    return darkMap[resolveDependency(dep)] || meta.color;
}

function sideNormal(side, inward = false) {
    const dir = inward ? -1 : 1;
    switch (side) {
        case "left":
            return { x: -dir, y: 0 };
        case "right":
            return { x: dir, y: 0 };
        case "top":
            return { x: 0, y: -dir };
        case "bottom":
            return { x: 0, y: dir };
        default:
            return { x: dir, y: 0 };
    }
}

function buildCurvePoints(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const offset = Math.min(90, Math.max(24, len * 0.28));

    const exit = sideNormal(from.side);
    const entry = sideNormal(to.side, true);

    let cp1x = from.x + exit.x * offset + ux * offset * 0.45;
    let cp1y = from.y + exit.y * offset + uy * offset * 0.45;
    let cp2x = to.x + entry.x * offset - ux * offset * 0.45;
    let cp2y = to.y + entry.y * offset - uy * offset * 0.45;

    const forward1 = (cp1x - from.x) * ux + (cp1y - from.y) * uy;
    if (forward1 < 0) {
        cp1x = from.x + ux * offset;
        cp1y = from.y + uy * offset;
    }

    const forward2 = (to.x - cp2x) * ux + (to.y - cp2y) * uy;
    if (forward2 < 0) {
        cp2x = to.x - ux * offset;
        cp2y = to.y - uy * offset;
    }

    return {
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
        cp1x,
        cp1y,
        cp2x,
        cp2y,
        ux,
        uy,
    };
}

function sampleBezier(curve, t) {
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    const a = mt2 * mt;
    const b = 3 * mt2 * t;
    const c = 3 * mt * t2;
    const d = t2 * t;
    return {
        x: a * curve.x1 + b * curve.cp1x + c * curve.cp2x + d * curve.x2,
        y: a * curve.y1 + b * curve.cp1y + c * curve.cp2y + d * curve.y2,
    };
}

function resolveEdgeAnchors(network, edge, groups) {
    const fromCenter = resolveEndpointCenter(network, edge.from, groups);
    const toCenter = resolveEndpointCenter(network, edge.to, groups);
    if (!fromCenter || !toCenter) {
        return null;
    }

    const from = resolveEndpointAnchor(
        network,
        edge.from,
        groups,
        toCenter.x,
        toCenter.y,
    );
    const to = resolveEndpointAnchor(
        network,
        edge.to,
        groups,
        fromCenter.x,
        fromCenter.y,
    );
    if (!from || !to) {
        return null;
    }

    return { from, to, curve: buildCurvePoints(from, to) };
}

export function pickRepresentativeNode(group, network, towardEndpoint, groups) {
    const toward = resolveEndpointCenter(network, towardEndpoint, groups);
    if (!toward || !group?.nodeIds?.length) {
        return group?.nodeIds?.[0] || null;
    }

    let bestId = group.nodeIds[0];
    let bestDist = Infinity;

    group.nodeIds.forEach((nodeId) => {
        const center = resolveEndpointCenter(network, nodeId, groups);
        if (!center) {
            return;
        }
        const dist = Math.hypot(center.x - toward.x, center.y - toward.y);
        if (dist < bestDist) {
            bestDist = dist;
            bestId = nodeId;
        }
    });

    return bestId;
}

export function migrateDissolvedGroupEdges(groupEdges, dissolvedGroup, groups, network) {
    const ref = groupRef(dissolvedGroup.id);
    const remaining = [];
    const promoted = [];

    (groupEdges || []).forEach((edge) => {
        const touches = edge.from === ref || edge.to === ref;
        if (!touches) {
            remaining.push(edge);
            return;
        }

        let from = edge.from;
        let to = edge.to;

        if (from === ref) {
            const nodeId = pickRepresentativeNode(dissolvedGroup, network, to, groups);
            from = nodeId || from;
        }
        if (to === ref) {
            const nodeId = pickRepresentativeNode(dissolvedGroup, network, from, groups);
            to = nodeId || to;
        }

        if (isGroupRef(from) || isGroupRef(to)) {
            remaining.push({
                ...edge,
                from,
                to,
                id: `${from}__${to}`,
            });
            return;
        }

        promoted.push({
            id: `${from}__${to}`,
            from,
            to,
            dependency: edge.dependency || "required",
        });
    });

    return { groupEdges: remaining, promotedEdges: promoted };
}

export function drawGroupEdges(ctx, network, groups, groupEdges = [], selectedEdgeId = null) {
    if (!groupEdges.length) {
        return;
    }

    const isDark = isDarkTheme();

    groupEdges.forEach((edge) => {
        if (isInvalidGroupLink(edge.from, edge.to, groups)) {
            return;
        }

        const anchors = resolveEdgeAnchors(network, edge, groups);
        if (!anchors) {
            return;
        }

        const { curve } = anchors;
        const meta = getDependencyMeta(edge.dependency);
        const color = dependencyColor(edge.dependency, isDark);
        const selected = selectedEdgeId && edge.id === selectedEdgeId;

        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = selected ? (meta.width || 1.5) + 1.5 : (meta.width || 1.5);
        if (selected) {
            ctx.shadowColor = color;
            ctx.shadowBlur = 8;
        }
        if (meta.dashes) {
            ctx.setLineDash(meta.dashes);
        }

        ctx.beginPath();
        ctx.moveTo(curve.x1, curve.y1);
        ctx.bezierCurveTo(
            curve.cp1x, curve.cp1y,
            curve.cp2x, curve.cp2y,
            curve.x2, curve.y2,
        );
        ctx.stroke();

        const head = 9;
        const endT = 0.98;
        const endPoint = sampleBezier(curve, endT);
        const nearEnd = sampleBezier(curve, 0.9);
        const angle = Math.atan2(endPoint.y - nearEnd.y, endPoint.x - nearEnd.x);
        ctx.beginPath();
        ctx.moveTo(curve.x2, curve.y2);
        ctx.lineTo(curve.x2 - head * Math.cos(angle - 0.4), curve.y2 - head * Math.sin(angle - 0.4));
        ctx.lineTo(curve.x2 - head * Math.cos(angle + 0.4), curve.y2 - head * Math.sin(angle + 0.4));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    });
}

export function hitTestGroupEdge(domPoint, network, groups, groupEdges = [], thresholdDom = 24) {
    if (!groupEdges.length || !domPoint) {
        return null;
    }

    const canvas = network.DOMtoCanvas(domPoint);
    const scale = network.getScale() || 1;
    const threshold = thresholdDom / scale;
    let closestId = null;
    let closestDist = threshold;

    groupEdges.forEach((edge) => {
        const anchors = resolveEdgeAnchors(network, edge, groups);
        if (!anchors) {
            return;
        }

        const samples = 32;
        for (let index = 0; index <= samples; index += 1) {
            const point = sampleBezier(anchors.curve, index / samples);
            const dist = Math.hypot(canvas.x - point.x, canvas.y - point.y);
            if (dist < closestDist) {
                closestDist = dist;
                closestId = edge.id;
            }
        }
    });

    return closestId;
}

export function findGroupBorderHover(domPoint, network, groups, thresholdDom = 16) {
    if (!groups?.length || !domPoint) {
        return null;
    }

    let best = null;
    let bestDist = thresholdDom;

    groups.forEach((group) => {
        const bounds = computeGroupBounds(network, group.nodeIds);
        if (!bounds) {
            return;
        }

        const topLeft = network.canvasToDOM({ x: bounds.left, y: bounds.top });
        const bottomRight = network.canvasToDOM({ x: bounds.right, y: bounds.bottom });
        const domBox = {
            left: topLeft.x,
            top: topLeft.y,
            right: bottomRight.x,
            bottom: bottomRight.y,
        };

        const distances = [
            { side: "left", dist: Math.abs(domPoint.x - domBox.left), x: domBox.left, y: (domBox.top + domBox.bottom) / 2 },
            { side: "right", dist: Math.abs(domPoint.x - domBox.right), x: domBox.right, y: (domBox.top + domBox.bottom) / 2 },
            { side: "top", dist: Math.abs(domPoint.y - domBox.top), x: (domBox.left + domBox.right) / 2, y: domBox.top },
            { side: "bottom", dist: Math.abs(domPoint.y - domBox.bottom), x: (domBox.left + domBox.right) / 2, y: domBox.bottom },
        ];

        distances.forEach((entry) => {
            const onSpan = entry.side === "left" || entry.side === "right"
                ? (domPoint.y >= domBox.top - thresholdDom && domPoint.y <= domBox.bottom + thresholdDom)
                : (domPoint.x >= domBox.left - thresholdDom && domPoint.x <= domBox.right + thresholdDom);
            if (!onSpan || entry.dist >= bestDist) {
                return;
            }
            bestDist = entry.dist;
            best = {
                kind: "group",
                id: group.id,
                ref: groupRef(group.id),
                side: entry.side,
                canvas: network.DOMtoCanvas({ x: entry.x, y: entry.y }),
            };
        });
    });

    return best;
}
