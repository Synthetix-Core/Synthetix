/** Titled rectangle groups drawn behind nodes on the vis-network canvas. */

import { drawGroupEdges, hitTestGroupEdge } from "./group-edges.js";

const GROUP_PADDING = 28;
const GROUP_TITLE_HEIGHT = 22;

export const GROUP_COLOR_PRESETS = [
    { value: "#0d9488", label: "Teal" },
    { value: "#2563eb", label: "Blue" },
    { value: "#7c3aed", label: "Violet" },
    { value: "#db2777", label: "Rose" },
    { value: "#d97706", label: "Amber" },
    { value: "#16a34a", label: "Green" },
    { value: "#64748b", label: "Slate" },
    { value: "#ea580c", label: "Orange" },
];

export const DEFAULT_GROUP_COLOR = GROUP_COLOR_PRESETS[0].value;

function hexToRgba(hex, alpha) {
    const normalized = String(hex || DEFAULT_GROUP_COLOR).replace("#", "");
    if (normalized.length !== 6) {
        return `rgba(13, 148, 136, ${alpha})`;
    }
    const r = parseInt(normalized.slice(0, 2), 16);
    const g = parseInt(normalized.slice(2, 4), 16);
    const b = parseInt(normalized.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function resolveGroupColor(color) {
    return GROUP_COLOR_PRESETS.some((preset) => preset.value === color) ? color : DEFAULT_GROUP_COLOR;
}

export function hitTestGroupArea(domPoint, network, groups = []) {
    if (!groups?.length || !domPoint) {
        return null;
    }

    const canvas = network.DOMtoCanvas(domPoint);
    let hit = null;

    groups.forEach((group) => {
        const bounds = computeGroupBounds(network, group.nodeIds);
        if (!bounds) {
            return;
        }
        if (canvas.x >= bounds.left
            && canvas.x <= bounds.right
            && canvas.y >= bounds.top
            && canvas.y <= bounds.bottom) {
            hit = group;
        }
    });

    return hit;
}

export function computeGroupBounds(network, nodeIds = []) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    let found = 0;

    nodeIds.forEach((nodeId) => {
        try {
            const box = network.getBoundingBox(nodeId);
            if (!box) {
                return;
            }
            found += 1;
            left = Math.min(left, box.left);
            right = Math.max(right, box.right);
            top = Math.min(top, box.top);
            bottom = Math.max(bottom, box.bottom);
        } catch {
            /* node may have been removed */
        }
    });

    if (!found) {
        return null;
    }

    return {
        left: left - GROUP_PADDING,
        right: right + GROUP_PADDING,
        top: top - GROUP_PADDING - GROUP_TITLE_HEIGHT,
        bottom: bottom + GROUP_PADDING,
    };
}

export class GraphGroups {
    constructor(network) {
        this.network = network;
        this.groups = [];
        this.groupEdges = [];
        this.selectedGroupEdgeId = null;
        this.selectedGroupId = null;
        this._onDraw = this._onDraw.bind(this);
        this._onDrawEdges = this._onDrawEdges.bind(this);
        network.on("beforeDrawing", this._onDraw);
        network.on("afterDrawing", this._onDrawEdges);
        network.on("dragging", () => network.redraw());
        network.on("dragEnd", () => network.redraw());
        network.on("zoom", () => network.redraw());
        network.on("viewChanged", () => network.redraw());
    }

    setGroupEdges(groupEdges = []) {
        this.groupEdges = Array.isArray(groupEdges) ? groupEdges.map((edge) => ({
            id: edge.id,
            from: edge.from,
            to: edge.to,
            dependency: edge.dependency || "required",
        })) : [];
        this.network.redraw();
    }

    setSelectedGroupEdgeId(edgeId = null) {
        this.selectedGroupEdgeId = edgeId || null;
        this.network.redraw();
    }

    setSelectedGroupId(groupId = null) {
        this.selectedGroupId = groupId || null;
        this.network.redraw();
    }

    hitTestGroupArea(domPoint) {
        return hitTestGroupArea(domPoint, this.network, this.groups);
    }

    getGroupEdges() {
        return this.groupEdges.map((edge) => ({ ...edge }));
    }

    hitTestEdge(domPoint, groupEdges = this.groupEdges) {
        return hitTestGroupEdge(domPoint, this.network, this.groups, groupEdges);
    }

    setGroups(groups = []) {
        this.groups = Array.isArray(groups) ? groups.map((group) => ({
            id: group.id,
            title: group.title || "Group",
            color: resolveGroupColor(group.color),
            nodeIds: Array.isArray(group.nodeIds) ? [...group.nodeIds] : [],
        })) : [];
        this.network.redraw();
    }

    getGroups() {
        return this.groups.map((group) => ({
            id: group.id,
            title: group.title,
            color: group.color,
            nodeIds: [...group.nodeIds],
        }));
    }

    createGroup(title, nodeIds = [], color = DEFAULT_GROUP_COLOR) {
        const members = [...new Set(nodeIds)].filter((id) => {
            try {
                return Boolean(this.network.body?.nodes?.[id]);
            } catch {
                return false;
            }
        });
        if (members.length < 2) {
            return null;
        }

        this._removeNodesFromGroups(members);

        const group = {
            id: crypto.randomUUID?.() || String(Date.now()),
            title: (title || "Group").trim() || "Group",
            color: resolveGroupColor(color),
            nodeIds: members,
        };
        this.groups.push(group);
        this.network.redraw();
        return group;
    }

    removeGroupsTouching(nodeIds = []) {
        const ids = new Set(nodeIds);
        this.groups = this.groups.filter((group) => !group.nodeIds.some((id) => ids.has(id)));
        this.network.redraw();
    }

    removeNodeFromAll(nodeId) {
        this.groups = this.groups
            .map((group) => ({
                ...group,
                nodeIds: group.nodeIds.filter((id) => id !== nodeId),
            }))
            .filter((group) => group.nodeIds.length >= 2);
        this.network.redraw();
    }

    _removeNodesFromGroups(nodeIds) {
        const ids = new Set(nodeIds);
        this.groups = this.groups
            .map((group) => ({
                ...group,
                nodeIds: group.nodeIds.filter((id) => !ids.has(id)),
            }))
            .filter((group) => group.nodeIds.length >= 2);
    }

    pruneMissingNodes(validIds) {
        const valid = new Set(validIds);
        this.groups = this.groups
            .map((group) => ({
                ...group,
                nodeIds: group.nodeIds.filter((id) => valid.has(id)),
            }))
            .filter((group) => group.nodeIds.length >= 2);
    }

    _onDrawEdges(ctx) {
        drawGroupEdges(ctx, this.network, this.groups, this.groupEdges, this.selectedGroupEdgeId);
    }

    _onDraw(ctx) {
        if (!this.groups.length) {
            return;
        }

        this.groups.forEach((group) => {
            const bounds = computeGroupBounds(this.network, group.nodeIds);
            if (!bounds) {
                return;
            }

            const width = bounds.right - bounds.left;
            const height = bounds.bottom - bounds.top;
            const color = resolveGroupColor(group.color);
            const selected = this.selectedGroupId && group.id === this.selectedGroupId;

            ctx.save();
            ctx.fillStyle = hexToRgba(color, selected ? 0.18 : 0.1);
            ctx.strokeStyle = hexToRgba(color, selected ? 1 : 0.72);
            ctx.lineWidth = selected ? 3 : 2;
            if (selected) {
                ctx.setLineDash([6, 4]);
            }
            ctx.beginPath();
            if (typeof ctx.roundRect === "function") {
                ctx.roundRect(bounds.left, bounds.top, width, height, 10);
            } else {
                ctx.rect(bounds.left, bounds.top, width, height);
            }
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = color;
            ctx.font = "600 12px Inter, Segoe UI, sans-serif";
            ctx.textBaseline = "top";
            ctx.fillText(group.title, bounds.left + 10, bounds.top + 6);
            ctx.restore();
        });
    }

    destroy() {
        this.network.off("beforeDrawing", this._onDraw);
        this.network.off("afterDrawing", this._onDrawEdges);
        this.groups = [];
        this.groupEdges = [];
    }
}
