import { emptySection, normalizeSections } from "./field-editor.js";
import { decorateCrossModuleEdge, isSynthesizedEdge } from "./cross-module-links.js";
import {
    dedupeDirectedEdges,
    directedEdgeKey,
    isRedundantLink,
    pruneSemanticEdgeDuplicates,
    sanitizeProjectGraphs,
} from "./edge-dedup.js";
import { decorateEdge, resolveDependency } from "./edge-meta.js";
import { decorateModuleLinkEdge } from "./overview-edges.js";
import { GraphGroups } from "./graph-groups.js";
import {
    isGroupRef,
    isInvalidGroupLink,
    migrateDissolvedGroupEdges,
    parseGroupRef,
} from "./group-edges.js";
import { LinkHandles } from "./link-handles.js";
import { newId } from "./clone-utils.js";
import { getGraphNodeStyle, getNodeTypeMeta, resolveNodeType } from "./node-meta.js";
import { resolveRunStatus } from "./run-status.js";
import { isDarkTheme } from "./theme.js";
import { getUserSettings } from "./user-settings.js";

export { resolveNodeType } from "./node-meta.js";

function waitForVis() {
    return new Promise((resolve, reject) => {
        if (window.vis?.Network) {
            resolve(window.vis);
            return;
        }

        let attempts = 0;
        const timer = setInterval(() => {
            attempts += 1;
            if (window.vis?.Network) {
                clearInterval(timer);
                resolve(window.vis);
            } else if (attempts > 50) {
                clearInterval(timer);
                reject(new Error("Vis.js failed to load. Check your internet connection."));
            }
        }, 100);
    });
}

const LAYOUT_COORD_GRID = 8;
const LAYOUT_SETTLE_MS = 250;

export function snapLayoutCoord(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
        return 0;
    }
    return Math.round(numeric / LAYOUT_COORD_GRID) * LAYOUT_COORD_GRID;
}

export class GraphManager {
    constructor(containerId) {
        this.containerId = containerId;
        this.container = null;
        this.network = null;
        this.nodes = null;
        this.edges = null;
        this.selectedNodeId = null;
        this.selectedNodeIds = [];
        this.selectedEdgeId = null;
        this.mode = "view";
        this.edgeSourceId = null;
        this.dragLinkFrom = null;
        this.defaultDependency = "required";
        this.allowCanvasAddNode = true;
        this.linkHandles = null;
        this.graphGroups = null;
        this.groups = [];
        this.groupEdges = [];
        this.selectedGroupEdgeId = null;
        this.selectedGroupId = null;
        this.suppressLayoutEvents = false;
        this._layoutSettledPromise = null;
        this.ready = false;
    }

    async init() {
        await waitForVis();
        this.container = document.getElementById(this.containerId);

        this.nodes = new vis.DataSet([]);
        this.edges = new vis.DataSet([]);

        this.network = new vis.Network(
            this.container,
            { nodes: this.nodes, edges: this.edges },
            {
                physics: { enabled: false },
                interaction: {
                    multiselect: true,
                    hover: true,
                    dragNodes: true,
                    dragView: true,
                    zoomView: true,
                    navigationButtons: false,
                    selectConnectedEdges: false,
                },
                nodes: {
                    shape: "box",
                    margin: 10,
                    borderWidth: 1,
                    font: { size: 13, face: "Inter, Segoe UI, sans-serif" },
                    shadow: false,
                },
                edges: {
                    width: 1.5,
                    smooth: { type: "cubicBezier", roundness: 0.2 },
                },
                layout: { improvedLayout: true },
            }
        );

        this.network.on("selectNode", ({ nodes }) => {
            if (this.mode === "add-edge" || this.dragLinkFrom) {
                return;
            }

            this.selectedGroupEdgeId = null;
            this.syncSelectedGroupEdge();
            this.onGroupEdgeDeselected?.();

            const matchingGroup = this.findGroupMatchingSelection(nodes);
            if (matchingGroup) {
                this.selectedGroupId = matchingGroup.id;
                this.graphGroups?.setSelectedGroupId(matchingGroup.id);
            } else {
                this.clearGroupSelection(false);
            }

            if (nodes.length > 1) {
                if (this.selectedNodeId) {
                    this.onNodeDeselecting?.(this.selectedNodeId);
                }
                this.selectedEdgeId = null;
                this.selectedNodeId = null;
                this.selectedNodeIds = nodes;
                this.onMultiNodeSelected?.(nodes);
                return;
            }

            const previousId = this.selectedNodeId;
            const nextId = nodes[0];
            this.selectedNodeIds = [nextId];
            if (previousId && previousId !== nextId) {
                this.onNodeDeselecting?.(previousId);
            }
            this.selectedEdgeId = null;
            this.selectedNodeId = nextId;
            this.onNodeSelected?.(this.selectedNodeId);
        });

        this.network.on("deselectNode", () => {
            if (this.mode === "add-edge" || this.dragLinkFrom) {
                return;
            }
            const previousId = this.selectedNodeId;
            if (previousId) {
                this.onNodeDeselecting?.(previousId);
            }
            this.selectedNodeId = null;
            this.selectedNodeIds = [];
            this.onNodeDeselected?.();
        });

        this.network.on("selectEdge", ({ edges }) => {
            this.selectedGroupEdgeId = null;
            this.syncSelectedGroupEdge();
            this.onGroupEdgeDeselected?.();
            const previousId = this.selectedNodeId;
            if (previousId) {
                this.onNodeDeselecting?.(previousId);
            }
            this.selectedNodeId = null;
            this.selectedNodeIds = [];
            this.selectedEdgeId = edges[0];
            this.onNodeDeselected?.();
            this.onEdgeSelected?.(this.selectedEdgeId);
        });

        this.network.on("deselectEdge", () => {
            this.selectedEdgeId = null;
            this.onEdgeDeselected?.();
        });

        this.network.on("click", ({ nodes, edges, pointer }) => {
            if (this.mode === "add-edge") {
                this.handleEdgeClick(nodes[0]);
                return;
            }

            if (pointer?.DOM) {
                const groupEdgeId = this.graphGroups?.hitTestEdge(pointer.DOM, this.groupEdges);
                if (groupEdgeId) {
                    this.clearGroupSelection(false);
                    this.graphGroups?.setSelectedGroupId(null);
                    this.selectedGroupEdgeId = groupEdgeId;
                    this.syncSelectedGroupEdge();
                    this.selectedEdgeId = null;
                    this.network.unselectAll();
                    this.onGroupEdgeSelected?.(groupEdgeId);
                    return;
                }
            }

            if (!nodes?.length && !edges?.length && pointer?.DOM) {
                if (this.selectedGroupEdgeId) {
                    this.selectedGroupEdgeId = null;
                    this.syncSelectedGroupEdge();
                    this.onGroupEdgeDeselected?.();
                }

                const groupHit = this.graphGroups?.hitTestGroupArea(pointer.DOM);
                if (groupHit?.id) {
                    this.selectGroup(groupHit.id);
                    return;
                }

                if (this.selectedGroupId) {
                    this.clearGroupSelection();
                }
            }

            if (nodes.length === 0 && pointer?.canvas) {
                this.onCanvasClick?.();
            }
        });

        this.network.on("pointerDown", (params) => {
            if (!this.canStartDragLink(params)) {
                return;
            }
            this.dragLinkFrom = params.nodes[0];
            this.container.classList.add("mode-drag-link");
            this.onStatus?.("Drag to target step and release");
        });

        this.network.on("pointerUp", (params) => {
            if (this.linkHandles?.isDragging?.() || this.linkHandles?.recentlyHandledConnect?.()) {
                this.dragLinkFrom = null;
                this.container.classList.remove("mode-drag-link");
                return;
            }

            if (!this.dragLinkFrom) {
                return;
            }

            const from = this.dragLinkFrom;
            const to = params.nodes[0];
            this.dragLinkFrom = null;
            this.container.classList.remove("mode-drag-link");

            if (to && to !== from) {
                this.createEdge(from, to, this.defaultDependency);
            }

            if (this.mode === "add-edge") {
                this.resetEdgeMode(true);
            }
        });

        this.network.on("doubleClick", ({ nodes, pointer }) => {
            if (nodes.length === 1) {
                const node = this.nodes.get(nodes[0]);
                if (node?.type === "subproject" && node.slug) {
                    this.onSubProjectOpen?.(node.slug);
                    return;
                }
            }

            if (nodes.length === 0 && pointer?.canvas && this.mode === "view" && !this.dragLinkFrom) {
                if (!this.allowCanvasAddNode) {
                    return;
                }
                this.addNodeAt(pointer.canvas.x, pointer.canvas.y);
            }
        });

        this.network.on("dragging", () => {
            this.onDragging?.();
        });

        this.network.on("dragEnd", (params) => {
            if (this.suppressLayoutEvents) {
                return;
            }
            if (!params?.nodes?.length) {
                return;
            }
            this.syncNodePositions(params.nodes);
            this.onLayoutChanged?.();
        });

        this.ready = true;

        if (this.container) {
            this.linkHandles = new LinkHandles(this.network, this.container, {
                onConnect: (from, to, dep) => this.createEdge(from, to, dep || this.defaultDependency),
                getDefaultDependency: () => this.defaultDependency,
                getGroups: () => this.graphGroups?.getGroups() || this.groups || [],
            });
            this.graphGroups = new GraphGroups(this.network);
        }

        window.addEventListener("themechange", () => {
            this.nodes.get().forEach((node) => {
                this.nodes.update(this.decorateNode(node));
            });
            this.edges.get().forEach((edge) => {
                this.edges.update(this.decorateEdge(edge));
            });
        });
    }

    canStartDragLink(params) {
        if (!params.nodes?.length) {
            return false;
        }
        const shiftDrag = params.event?.srcEvent?.shiftKey;
        return this.mode === "add-edge" || shiftDrag;
    }

    setAllowCanvasAddNode(allowed) {
        this.allowCanvasAddNode = allowed;
    }

    setLinkHandlesEnabled(enabled) {
        this.linkHandles?.setEnabled(enabled);
    }

    syncNodePositions(movedIds) {
        if (!this.network) {
            return;
        }
        const ids = movedIds?.length ? movedIds : this.nodes.getIds();
        const positions = this.network.getPositions(ids);
        ids.forEach((id) => {
            const pos = positions[id];
            if (!pos) {
                return;
            }
            const existing = this.nodes.get(id);
            if (!existing) {
                return;
            }
            this.nodes.update({
                id,
                x: pos.x,
                y: pos.y,
            });
        });
        this.syncLinkHandles();
    }

    syncLinkHandles() {
        this.linkHandles?.refreshNodeHandles?.();
    }

    restoreNodePositions(nodes = []) {
        nodes.forEach((node) => {
            if (Number.isFinite(node.x) && Number.isFinite(node.y)) {
                this.network.moveNode(node.id, node.x, node.y);
            }
        });
    }

    needsAutoLayout(nodes = []) {
        return nodes.length > 0 && nodes.some((n) => !Number.isFinite(n.x) || !Number.isFinite(n.y));
    }

    setCallbacks(callbacks) {
        Object.assign(this, callbacks);
    }

    clear() {
        if (!this.ready) {
            return;
        }
        this.nodes.clear();
        this.edges.clear();
        this.selectedNodeId = null;
        this.selectedNodeIds = [];
        this.selectedEdgeId = null;
        this.dragLinkFrom = null;
        this.resetEdgeMode(false);
        this.network?.unselectAll();
        this.groups = [];
        this.groupEdges = [];
        this.selectedGroupEdgeId = null;
        this.selectedGroupId = null;
        this.graphGroups?.setGroups([]);
        this.graphGroups?.setGroupEdges([]);
        this.graphGroups?.setSelectedGroupId(null);
    }

    awaitLayoutSettled() {
        return this._layoutSettledPromise || Promise.resolve();
    }

    loadGraph({ nodes = [], edges = [], groups = [], groupEdges = [] }) {
        this.clear();
        this.suppressLayoutEvents = true;
        const normalizedGroups = Array.isArray(groups) ? groups.map((group) => ({
            id: group.id,
            title: group.title || "Group",
            color: group.color,
            nodeIds: Array.isArray(group.nodeIds) ? [...group.nodeIds] : [],
        })) : [];
        const pruned = pruneSemanticEdgeDuplicates({
            edges,
            groupEdges,
            groups: normalizedGroups,
        }, normalizedGroups);
        const dedupedEdges = pruned.edges || [];
        const dedupedGroupEdges = pruned.groupEdges || [];
        const normalized = nodes.map((node) => this.decorateNode(this.normalizeNode(node)));
        this.nodes.add(normalized);
        this.edges.add(dedupedEdges.map((edge) => this.decorateEdge({
            ...edge,
            id: directedEdgeKey(edge.from, edge.to),
        })));
        this.groups = normalizedGroups;
        this.groupEdges = Array.isArray(groupEdges) ? dedupedGroupEdges.map((edge) => ({
            id: edge.id || newId(),
            from: edge.from,
            to: edge.to,
            dependency: resolveDependency(edge.dependency),
        })) : [];
        this.graphGroups?.setGroups(this.groups);
        this.graphGroups?.pruneMissingNodes(normalized.map((node) => node.id));
        this.groups = this.graphGroups?.getGroups() || this.groups;
        this.groupEdges = this.sanitizeGroupEdges(this.groupEdges);
        this.graphGroups?.setGroupEdges(this.groupEdges);

        this._layoutSettledPromise = new Promise((resolve) => {
            requestAnimationFrame(() => {
                this.restoreNodePositions(normalized);
                if (this.needsAutoLayout(normalized)) {
                    this.fitView(true);
                } else {
                    this.network.redraw();
                }
                this.syncLinkHandles();
                setTimeout(() => {
                    this.suppressLayoutEvents = false;
                    this._layoutSettledPromise = null;
                    resolve();
                }, LAYOUT_SETTLE_MS);
            });
        });
    }

    decorateEdge(edge) {
        const payload = {
            id: edge.id || `${edge.from}__${edge.to}`,
            from: edge.from,
            to: edge.to,
            dependency: resolveDependency(edge.dependency),
        };
        let decorated;
        if (edge.crossModule || isSynthesizedEdge(payload.id)) {
            decorated = decorateCrossModuleEdge({ ...payload, ...edge }, isDarkTheme());
        } else if (edge.moduleLink) {
            decorated = decorateModuleLinkEdge({ ...payload, ...edge }, isDarkTheme());
        } else {
            decorated = decorateEdge(payload, isDarkTheme());
        }
        return decorated;
    }

    fitView(animate = null) {
        if (!this.network || this.nodes.length === 0) {
            return;
        }

        const useAnimation = animate ?? getUserSettings().graphAnimations !== false;
        this.network.fit({
            animation: useAnimation ? { duration: 350, easingFunction: "easeInOutQuad" } : false,
        });
    }

    getCanvasCenter() {
        const rect = this.container.getBoundingClientRect();
        return this.network.DOMtoCanvas({
            x: rect.width / 2,
            y: rect.height / 2,
        });
    }

    addNodeAtCenter(defaults = {}) {
        const center = this.getCanvasCenter();
        this.addNodeAt(center.x, center.y, defaults);
    }

    addNodeAt(x, y, defaults = {}) {
        const id = crypto.randomUUID?.() || String(Date.now());
        const type = resolveNodeType(defaults.type || "feature");
        const node = this.decorateNode({
            id,
            label: defaults.label || (type === "subproject" ? "New_test_module" : "New_feature"),
            x,
            y,
            type,
            slug: defaults.slug || "",
            description: defaults.description || "",
            tags: defaults.tags || [],
            notes: defaults.notes || "",
            runStatus: defaults.runStatus || "not_run",
            sections: defaults.sections || (
                (type === "subproject" || type === "output") ? [] : [emptySection("Input fields")]
            ),
            targets: type === "output" ? (defaults.targets || []) : undefined,
        });

        const previousId = this.selectedNodeId;
        if (previousId && previousId !== id) {
            this.onNodeDeselecting?.(previousId);
        }

        this.onBeforeGraphChange?.();
        this.nodes.add(node);
        this.network.selectNodes([id]);
        this.onGraphChanged?.();
        this.syncLinkHandles();
        this.onStatus?.("Test step added — save when ready");
    }

    decorateNode(node) {
        const type = resolveNodeType(node.type);
        const style = getGraphNodeStyle(type, isDarkTheme());
        let label = this.plainLabel(node.label) || "Unnamed";
        if (type === "subproject") {
            label = `[Module] ${label}`;
        } else if (type === "output") {
            label = `[Exit] ${label}`;
        }

        const borderColor = style.border;

        return {
            ...node,
            type,
            label,
            color: {
                background: style.bg,
                border: borderColor,
                highlight: { background: style.highlightBg, border: borderColor },
                hover: { background: style.highlightBg, border: borderColor },
            },
            font: { color: style.font, size: 13 },
            shape: type === "output" ? "diamond" : "box",
            borderWidth: type === "subproject" || type === "output" ? 2 : 1,
        };
    }

    exportGraph() {
        this.syncNodePositions();
        const positions = this.network?.getPositions() || {};

        return {
            nodes: this.nodes.get().map((node) => {
                const pos = positions[node.id] || {};
                const type = resolveNodeType(node.type);
                const base = {
                    id: node.id,
                    label: this.plainLabel(node.label),
                    x: snapLayoutCoord(pos.x ?? node.x ?? 0),
                    y: snapLayoutCoord(pos.y ?? node.y ?? 0),
                    type,
                    tags: node.tags || [],
                    notes: node.notes || "",
                    runStatus: (type === "subproject" || type === "output")
                        ? undefined
                        : resolveRunStatus(node.runStatus),
                    sections: (type === "subproject" || type === "output") ? [] : (node.sections || []),
                };
                if (node.viewerShowTags === false) {
                    base.viewerShowTags = false;
                }
                if (node.viewerShowNotes === false) {
                    base.viewerShowNotes = false;
                }
                if (node.viewerShowDescription === false) {
                    base.viewerShowDescription = false;
                }
                if (node.type === "subproject") {
                    base.slug = node.slug || "";
                    base.description = node.description || "";
                }
                if (type === "output") {
                    base.targets = Array.isArray(node.targets) ? node.targets.map((target) => ({
                        slug: target.slug || "",
                        dependency: resolveDependency(target.dependency),
                        label: target.label || "",
                    })) : [];
                }
                const jiraKey = (node.jiraIssueKey || "").trim();
                if (jiraKey) {
                    base.jiraIssueKey = jiraKey;
                }
                const xrayKey = (node.xrayTestKey || "").trim();
                if (xrayKey) {
                    base.xrayTestKey = xrayKey;
                }
                return base;
            }),
            edges: dedupeDirectedEdges(
                this.edges.get()
                    .filter(({ id }) => !isSynthesizedEdge(id))
                    .map(({ id, from, to, dependency }) => ({
                        id: directedEdgeKey(from, to),
                        from,
                        to,
                        dependency: resolveDependency(dependency),
                    })),
            ),
            groups: this.graphGroups?.getGroups() || this.groups || [],
            groupEdges: dedupeDirectedEdges(this.graphGroups?.getGroupEdges() || this.groupEdges || []),
        };
    }

    plainLabel(label = "") {
        return String(label)
            .replace(/^\[Module\]\s*/i, "")
            .replace(/^\[Sub-project\]\s*/i, "")
            .replace(/^\[Test module\]\s*/i, "")
            .replace(/^\[Exit\]\s*/i, "")
            .replace(/^\[[✓✗!]\]\s*/, "")
            .replace(/^[^\w]*\s*/, "")
            .trim();
    }

    normalizeNode(node) {
        const type = resolveNodeType(node.type);
        const sections = (type === "subproject" || type === "output")
            ? []
            : (node.sections?.length ? node.sections : normalizeSections(node));

        return {
            ...node,
            type,
            runStatus: type === "output" ? "not_run" : resolveRunStatus(node.runStatus),
            sections,
            targets: type === "output" ? (node.targets || []) : undefined,
        };
    }

    setAddEdgeMode(enabled) {
        this.mode = enabled ? "add-edge" : "view";
        this.edgeSourceId = null;
        this.dragLinkFrom = null;
        this.container.classList.toggle("mode-link", enabled);
        this.network.setOptions({
            interaction: { dragNodes: !enabled },
        });
        this.onEdgeModeChange?.(enabled);
        this.onStatus?.(
            enabled
                ? "Dependency mode: drag between steps or click source then target (Shift+drag anytime)"
                : "Navigation mode"
        );
    }

    setDefaultDependency(type) {
        this.defaultDependency = resolveDependency(type);
    }

    getStoredVisEdges() {
        return this.edges.get().map(({ id, from, to, dependency }) => ({
            id,
            from,
            to,
            dependency,
        }));
    }

    linkExists(from, to) {
        const groups = this.graphGroups?.getGroups() || this.groups || [];
        return isRedundantLink(
            from,
            to,
            groups,
            this.getStoredVisEdges(),
            this.groupEdges,
        );
    }

    createEdge(from, to, dependency = "required") {
        const fromId = String(from);
        const toId = String(to);

        if (fromId === toId) {
            this.onStatus?.("Cannot link an item to itself");
            return false;
        }

        if (isGroupRef(fromId) || isGroupRef(toId)) {
            return this.createGroupEdge(fromId, toId, dependency);
        }

        const edgeId = directedEdgeKey(fromId, toId);

        if (this.linkExists(fromId, toId)) {
            this.onStatus?.("A link already exists between these two items");
            return false;
        }

        const now = Date.now();
        if (this._edgeCreateGuard?.key === edgeId && now - this._edgeCreateGuard.at < 500) {
            return false;
        }

        if (this.onBeforeCreateEdge?.(fromId, toId) === false) {
            return false;
        }

        this.onBeforeGraphChange?.();
        this.edges.add(this.decorateEdge({ id: edgeId, from: fromId, to: toId, dependency }));
        this._edgeCreateGuard = { key: edgeId, at: now };
        this.onGraphChanged?.();
        this.syncLinkHandles();
        this.onStatus?.("Dependency created — select it to change dependency type");
        return true;
    }

    sanitizeGroupEdges(groupEdges = []) {
        const groups = this.graphGroups?.getGroups() || this.groups || [];
        const groupIds = new Set(groups.map((group) => group.id));

        return (groupEdges || []).filter((edge) => {
            const fromGroupId = parseGroupRef(edge.from);
            const toGroupId = parseGroupRef(edge.to);
            if (fromGroupId && !groupIds.has(fromGroupId)) {
                return false;
            }
            if (toGroupId && !groupIds.has(toGroupId)) {
                return false;
            }
            return !isInvalidGroupLink(edge.from, edge.to, groups);
        });
    }

    pruneInvalidGroupEdges() {
        const cleaned = this.sanitizeGroupEdges(this.groupEdges);
        if (cleaned.length === this.groupEdges.length) {
            return false;
        }
        this.groupEdges = cleaned;
        this.graphGroups?.setGroupEdges(this.groupEdges);
        return true;
    }

    syncSelectedGroupEdge() {
        this.graphGroups?.setSelectedGroupEdgeId(this.selectedGroupEdgeId);
    }

    findGroupMatchingSelection(nodeIds = []) {
        const ids = [...new Set(nodeIds)].filter(Boolean);
        if (!ids.length) {
            return null;
        }
        const selected = new Set(ids);
        return (this.graphGroups?.getGroups() || this.groups || []).find((group) => (
            (group.nodeIds || []).length === selected.size
            && (group.nodeIds || []).every((id) => selected.has(id))
        )) || null;
    }

    getGroup(groupId) {
        return (this.graphGroups?.getGroups() || this.groups || []).find((g) => g.id === groupId) || null;
    }

    clearGroupSelection(redraw = true) {
        this.selectedGroupId = null;
        if (redraw) {
            this.graphGroups?.setSelectedGroupId(null);
        } else {
            this.graphGroups.selectedGroupId = null;
        }
    }

    selectGroup(groupId) {
        const group = this.getGroup(groupId);
        if (!group) {
            return false;
        }

        this.selectedGroupId = group.id;
        this.selectedGroupEdgeId = null;
        this.syncSelectedGroupEdge();
        this.graphGroups?.setSelectedGroupId(group.id);

        const memberIds = [...(group.nodeIds || [])];
        this.selectedEdgeId = null;
        if (memberIds.length > 1) {
            if (this.selectedNodeId) {
                this.onNodeDeselecting?.(this.selectedNodeId);
            }
            this.selectedNodeId = null;
            this.selectedNodeIds = memberIds;
            this.network.selectNodes(memberIds);
            this.onMultiNodeSelected?.(memberIds);
        } else if (memberIds.length === 1) {
            const previousId = this.selectedNodeId;
            if (previousId && previousId !== memberIds[0]) {
                this.onNodeDeselecting?.(previousId);
            }
            this.selectedNodeIds = memberIds;
            this.selectedNodeId = memberIds[0];
            this.network.selectNodes(memberIds);
            this.onNodeSelected?.(memberIds[0]);
        }

        this.onGroupSelected?.(group);
        return true;
    }

    createGroupEdge(from, to, dependency = "required") {
        const groups = this.graphGroups?.getGroups() || this.groups || [];

        if (isInvalidGroupLink(from, to, groups)) {
            this.onStatus?.("Cannot link a group to its own steps");
            return false;
        }

        const edgeId = directedEdgeKey(from, to);
        if (this.linkExists(from, to)) {
            this.onStatus?.("A link already exists between these two items");
            return false;
        }

        const now = Date.now();
        if (this._edgeCreateGuard?.key === edgeId && now - this._edgeCreateGuard.at < 500) {
            return false;
        }

        this.onBeforeGraphChange?.();
        const edge = { id: edgeId, from, to, dependency: resolveDependency(dependency) };
        this.groupEdges = [...this.groupEdges, edge];
        this._edgeCreateGuard = { key: edgeId, at: now };
        this.graphGroups?.setGroupEdges(this.groupEdges);
        this.onGraphChanged?.();
        this.network.redraw();
        this.onStatus?.("Group link created — click the arrow to edit");
        return true;
    }

    promoteEdgeToVis(edge) {
        const edgeId = directedEdgeKey(edge.from, edge.to);
        if (this.linkExists(edge.from, edge.to)) {
            return false;
        }
        this.edges.add(this.decorateEdge({
            id: edgeId,
            from: edge.from,
            to: edge.to,
            dependency: edge.dependency || "required",
        }));
        return true;
    }

    handleEdgeClick(nodeId) {
        if (!nodeId) {
            this.resetEdgeMode(true);
            return;
        }

        if (!this.edgeSourceId) {
            this.edgeSourceId = nodeId;
            this.network.selectNodes([nodeId]);
            this.onStatus?.("Source selected — click or drag to target step");
            return;
        }

        if (this.createEdge(this.edgeSourceId, nodeId, this.defaultDependency)) {
            this.resetEdgeMode(true);
        }
    }

    resetEdgeMode(notify = true) {
        this.mode = "view";
        this.edgeSourceId = null;
        this.dragLinkFrom = null;
        this.container.classList.remove("mode-link", "mode-drag-link");
        this.network.setOptions({ interaction: { dragNodes: true } });
        if (notify) {
            this.onEdgeModeChange?.(false);
        }
    }

    getSelection() {
        return this.network?.getSelection() || { nodes: [], edges: [] };
    }

    deleteSelection() {
        if (this.selectedGroupEdgeId) {
            const edgeId = this.selectedGroupEdgeId;
            this.groupEdges = this.groupEdges.filter((edge) => edge.id !== edgeId);
            this.graphGroups?.setGroupEdges(this.groupEdges);
            this.selectedGroupEdgeId = null;
            this.syncSelectedGroupEdge();
            this.onGroupEdgeDeselected?.();
            this.onGraphChanged?.();
            this.network.redraw();
            this.onStatus?.("Group link deleted");
            return;
        }

        const selection = this.network.getSelection();

        if (selection.nodes.length > 0) {
            selection.nodes.forEach((nodeId) => this.graphGroups?.removeNodeFromAll(nodeId));
            this.graphGroups?.removeGroupsTouching(selection.nodes);
            const removedIds = new Set(selection.nodes);
            this.groupEdges = this.groupEdges.filter((edge) => {
                const fromNode = !isGroupRef(edge.from) && removedIds.has(edge.from);
                const toNode = !isGroupRef(edge.to) && removedIds.has(edge.to);
                return !fromNode && !toNode;
            });
            this.graphGroups?.setGroupEdges(this.groupEdges);
            this.nodes.remove(selection.nodes);
            this.selectedNodeId = null;
            this.selectedNodeIds = [];
            this.onNodeDeselected?.();
            this.onGraphChanged?.();
            const count = selection.nodes.length;
            this.onStatus?.(count === 1 ? "Test step deleted" : `${count} test steps deleted`);
            return;
        }

        if (selection.edges.length > 0) {
            this.edges.remove(selection.edges);
            this.selectedEdgeId = null;
            this.onEdgeDeselected?.();
            this.onGraphChanged?.();
            this.onStatus?.("Dependency deleted");
        }
    }

    getNode(nodeId) {
        return this.nodes.get(nodeId);
    }

    getEdge(edgeId) {
        return this.edges.get(edgeId);
    }

    getGroupEdge(edgeId) {
        return this.groupEdges.find((edge) => edge.id === edgeId) || null;
    }

    updateGroupEdgeDependency(edgeId, dependency) {
        const edge = this.getGroupEdge(edgeId);
        if (!edge) {
            return;
        }
        this.onBeforeGraphChange?.();
        this.groupEdges = this.groupEdges.map((item) => (
            item.id === edgeId
                ? { ...item, dependency: resolveDependency(dependency) }
                : item
        ));
        this.graphGroups?.setGroupEdges(this.groupEdges);
        this.onGraphChanged?.();
        this.network.redraw();
        this.onStatus?.("Group link updated — save to persist");
    }

    endpointLabel(ref) {
        if (isGroupRef(ref)) {
            const groupId = ref.slice(6);
            const group = (this.graphGroups?.getGroups() || this.groups || []).find((g) => g.id === groupId);
            return group ? `Group: ${group.title}` : "Group";
        }
        const node = this.getNode(ref);
        return this.plainLabel(node?.label) || String(ref);
    }

    getReadableNode(nodeId) {
        const node = this.getNode(nodeId);
        if (!node) {
            return null;
        }
        return {
            id: node.id,
            label: this.plainLabel(node.label),
            type: resolveNodeType(node.type),
            tags: node.tags || [],
            notes: node.notes || "",
            description: node.description || "",
            slug: node.slug || "",
            runStatus: resolveRunStatus(node.runStatus),
            sections: node.sections || [],
            viewerShowTags: node.viewerShowTags,
            viewerShowNotes: node.viewerShowNotes,
            viewerShowDescription: node.viewerShowDescription,
            targets: node.targets || [],
        };
    }

    createGroup(title, nodeIds = [], color = null) {
        const group = this.graphGroups?.createGroup(title, nodeIds, color);
        if (!group) {
            this.onStatus?.("Select at least 2 steps to create a group");
            return null;
        }
        this.groups = this.graphGroups.getGroups();
        const prunedLinks = this.pruneInvalidGroupEdges();
        this.onBeforeGraphChange?.();
        this.onGraphChanged?.();
        this.onStatus?.(prunedLinks
            ? `Group "${group.title}" created — internal group links removed`
            : `Group "${group.title}" created`);
        return group;
    }

    ungroupSelection(nodeIds = []) {
        const ids = nodeIds.length
            ? nodeIds
            : (this.selectedNodeIds.length ? this.selectedNodeIds : (this.selectedNodeId ? [this.selectedNodeId] : []));
        if (!ids.length) {
            this.onStatus?.("Select grouped steps to ungroup");
            return false;
        }

        const idSet = new Set(ids);
        const groupsToDissolve = (this.graphGroups?.getGroups() || this.groups)
            .filter((group) => group.nodeIds.some((nodeId) => idSet.has(nodeId)));

        if (!groupsToDissolve.length) {
            this.onStatus?.("Select steps inside a group to ungroup");
            return false;
        }

        this.onBeforeGraphChange?.();

        let nextGroupEdges = [...this.groupEdges];
        groupsToDissolve.forEach((group) => {
            const migrated = migrateDissolvedGroupEdges(
                nextGroupEdges,
                group,
                this.graphGroups?.getGroups() || this.groups,
                this.network,
            );
            nextGroupEdges = migrated.groupEdges;
            migrated.promotedEdges.forEach((edge) => this.promoteEdgeToVis(edge));
        });

        this.groupEdges = nextGroupEdges;
        this.graphGroups?.setGroupEdges(this.groupEdges);

        this.graphGroups?.removeGroupsTouching(ids);
        this.groups = this.graphGroups?.getGroups() || [];
        this.onGraphChanged?.();
        this.network.redraw();
        this.onStatus?.("Group removed — external links kept");
        return true;
    }

    updateEdgeDependency(edgeId, dependency) {
        const edge = this.edges.get(edgeId);
        if (!edge) {
            return;
        }
        this.onBeforeGraphChange?.();
        this.edges.update(this.decorateEdge({ ...edge, dependency }));
        this.onGraphChanged?.();
        this.onStatus?.("Dependency updated — save to persist");
    }

    updateNode(nodeId, payload, { quiet = false } = {}) {
        const existing = this.nodes.get(nodeId);
        if (!existing) {
            return;
        }

        const merged = {
            ...existing,
            ...payload,
            id: nodeId,
            type: resolveNodeType(payload.type ?? existing.type),
            label: payload.label ?? this.plainLabel(existing.label),
            x: existing.x,
            y: existing.y,
        };

        this.nodes.update(this.decorateNode(merged));
        if (!quiet) {
            this.onGraphChanged?.();
            this.onStatus?.("Test step updated — save to persist");
        }
    }
}
