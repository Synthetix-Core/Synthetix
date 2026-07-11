import { sanitizeGraphEdges, sanitizeProjectGraphs } from "./edge-dedup.js";
import { snapLayoutCoord } from "./graph.js";

export function slugify(name) {
    return name.trim().toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_-]/g, "");
}

export function normalizeProject(raw = {}) {
    const meta = raw.meta || {};

    if (raw.overview !== undefined && raw.subProjects !== undefined) {
        const subProjects = {};
        Object.entries(raw.subProjects || {}).forEach(([slug, module]) => {
            subProjects[slug] = sanitizeGraphEdges({
                ...module,
                nodes: module?.nodes || [],
                edges: module?.edges || [],
                groups: module?.groups || [],
                groupEdges: module?.groupEdges || [],
            });
        });
        return {
            meta,
            overview: sanitizeGraphEdges({
                nodes: raw.overview?.nodes || [],
                edges: raw.overview?.edges || [],
                groups: raw.overview?.groups || [],
                groupEdges: raw.overview?.groupEdges || [],
                ...(raw.overview?.nodeOrder?.length ? { nodeOrder: [...raw.overview.nodeOrder] } : {}),
            }),
            subProjects,
        };
    }

    const nodes = raw.nodes || [];
    const edges = raw.edges || [];

    if (nodes.length === 0 && edges.length === 0) {
        return {
            meta,
            overview: { nodes: [], edges: [] },
            subProjects: {},
        };
    }

    return {
        meta,
        overview: { nodes: [], edges: [] },
        subProjects: {
            main: {
                meta: { label: "Main" },
                nodes,
                edges,
            },
        },
    };
}

function snapProjectLayoutCoords(data) {
    if (!data) {
        return;
    }

    const snapNode = (node) => {
        if (!node || typeof node !== "object") {
            return;
        }
        node.x = snapLayoutCoord(node.x);
        node.y = snapLayoutCoord(node.y);
    };

    (data.overview?.nodes || []).forEach(snapNode);
    Object.values(data.subProjects || {}).forEach((module) => {
        (module?.nodes || []).forEach(snapNode);
    });
    (data.nodes || []).forEach(snapNode);
}

export class ProjectStore {
    constructor() {
        this.data = null;
        this.view = "overview";
    }

    load(raw, projectName = "") {
        this.data = normalizeProject(raw);
        sanitizeProjectGraphs(this.data);
        snapProjectLayoutCoords(this.data);
        this.projectName = projectName;

        if (this.isSimpleMainOnly()) {
            this.view = "main";
            return;
        }

        const savedView = projectName
            ? sessionStorage.getItem(`qa-view-${projectName}`)
            : null;

        if (savedView === "overview") {
            this.view = "overview";
        } else if (savedView && this.data.subProjects[savedView]) {
            this.view = savedView;
        } else if (this.data.overview.nodes.length > 0) {
            this.view = "overview";
        } else {
            const firstSlug = Object.keys(this.data.subProjects)[0];
            this.view = firstSlug || "overview";
        }
    }

    isSimpleMainOnly() {
        return Object.keys(this.data.subProjects).length === 1
            && !!this.data.subProjects.main
            && this.data.overview.nodes.length === 0;
    }

    rememberView() {
        if (this.projectName) {
            sessionStorage.setItem(`qa-view-${this.projectName}`, this.view);
        }
    }

    isOverview() {
        return this.view === "overview";
    }

    getCurrentSlug() {
        return this.isOverview() ? null : this.view;
    }

    getCurrentGraph() {
        if (this.isOverview()) {
            if (!Array.isArray(this.data.overview.groups)) {
                this.data.overview.groups = [];
            }
            if (!Array.isArray(this.data.overview.groupEdges)) {
                this.data.overview.groupEdges = [];
            }
            return this.data.overview;
        }
        if (!this.data.subProjects[this.view]) {
            this.data.subProjects[this.view] = {
                meta: { label: this.view }, nodes: [], edges: [], groups: [], groupEdges: [],
            };
        }
        if (!Array.isArray(this.data.subProjects[this.view].groups)) {
            this.data.subProjects[this.view].groups = [];
        }
        if (!Array.isArray(this.data.subProjects[this.view].groupEdges)) {
            this.data.subProjects[this.view].groupEdges = [];
        }
        return this.data.subProjects[this.view];
    }

    applyGraphExport(exported) {
        const graph = this.getCurrentGraph();
        const sanitized = sanitizeGraphEdges({
            nodes: exported.nodes,
            edges: exported.edges,
            groups: exported.groups || [],
            groupEdges: exported.groupEdges,
        });
        graph.nodes = sanitized.nodes ?? exported.nodes;
        graph.edges = sanitized.edges;
        graph.groups = sanitized.groups || exported.groups || [];
        graph.groupEdges = sanitized.groupEdges;
    }

    listModuleSlugs() {
        return Object.keys(this.data?.subProjects || {});
    }

    navigateOverview() {
        this.view = "overview";
        this.rememberView();
    }

    navigateSubProject(slug) {
        if (!slug) {
            return;
        }
        if (!this.data.subProjects[slug]) {
            this.data.subProjects[slug] = {
                meta: { label: slug },
                nodes: [],
                edges: [],
                groups: [],
                groupEdges: [],
            };
        }
        this.view = slug;
        this.rememberView();
    }

    createSubProject(label) {
        const slug = slugify(label);
        if (!slug) {
            throw new Error("Invalid test module name");
        }
        if (this.data.subProjects[slug]) {
            throw new Error("Test module already exists");
        }

        const id = crypto.randomUUID?.() || String(Date.now());
        this.data.subProjects[slug] = {
            meta: { label },
            nodes: [],
            edges: [],
            groups: [],
            groupEdges: [],
        };

        this.data.overview.nodes.push({
            id,
            label,
            type: "subproject",
            slug,
            description: "",
            tags: [],
            notes: "",
            sections: [],
        });

        return slug;
    }

    getSubProjectMeta(slug) {
        return this.data.subProjects[slug]?.meta || { label: slug };
    }

    updateSubProjectNode(nodeId, { label, description }) {
        const node = this.data.overview.nodes.find((n) => n.id === nodeId);
        if (!node || node.type !== "subproject") {
            return;
        }
        const oldSlug = node.slug;
        node.label = label;
        node.description = description || "";

        if (oldSlug && this.data.subProjects[oldSlug]) {
            this.data.subProjects[oldSlug].meta.label = label;
        }
    }

    exportPayload(description = "") {
        return {
            meta: {
                ...this.data.meta,
                description,
            },
            overview: this.data.overview,
            subProjects: this.data.subProjects,
        };
    }

    countNodes() {
        let total = this.data.overview.nodes.length;
        Object.values(this.data.subProjects).forEach((sp) => {
            total += (sp.nodes || []).length;
        });
        return total;
    }

    countEdges() {
        let total = this.data.overview.edges.length;
        Object.values(this.data.subProjects).forEach((sp) => {
            total += (sp.edges || []).length;
        });
        return total;
    }
}
