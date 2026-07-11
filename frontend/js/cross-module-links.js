import { getDependencyMeta, resolveDependency } from "./edge-meta.js";

export const SYNTH_EDGE_PREFIX = "xmod:";

export function buildSynthEdgeId(outputId, toSlug) {
    return `${SYNTH_EDGE_PREFIX}${outputId}:${toSlug}`;
}

export function isSynthesizedEdge(edgeId) {
    return String(edgeId || "").startsWith(SYNTH_EDGE_PREFIX);
}

export function parseSynthEdgeId(edgeId) {
    if (!isSynthesizedEdge(edgeId)) {
        return null;
    }
    const body = String(edgeId).slice(SYNTH_EDGE_PREFIX.length);
    if (body.length < 38 || body[36] !== ":") {
        return null;
    }
    return {
        outputId: body.slice(0, 36),
        toSlug: body.slice(37),
    };
}

/** Collect output nodes and their module targets across all subProjects. */
export function collectModuleOutputLinks(data, { sourceSlug = null } = {}) {
    if (!data?.subProjects) {
        return [];
    }

    const links = [];

    Object.entries(data.subProjects).forEach(([slug, module]) => {
        if (sourceSlug && slug !== sourceSlug) {
            return;
        }
        (module.nodes || []).forEach((node) => {
            if (node.type !== "output") {
                return;
            }
            (node.targets || []).forEach((target) => {
                if (!target?.slug) {
                    return;
                }
                links.push({
                    outputId: node.id,
                    outputLabel: node.label || "Module exit",
                    fromSlug: slug,
                    toSlug: target.slug,
                    dependency: resolveDependency(target.dependency),
                });
            });
        });
    });

    return links;
}

export function decorateCrossModuleEdge(edge, isDark = false) {
    const dep = getDependencyMeta(edge.dependency);
    const fromLabel = edge.fromLabel || edge.fromSlug || "?";
    const toLabel = edge.toLabel || edge.toSlug || "?";
    const outputLabel = (edge.outputLabel || "Module exit").trim();
    const lineColor = isDark ? "#818cf8" : "#6366f1";

    return {
        id: edge.id,
        from: edge.from,
        to: edge.to,
        dependency: edge.dependency,
        crossModule: true,
        outputLabel: edge.outputLabel,
        fromSlug: edge.fromSlug,
        toSlug: edge.toSlug,
        fromLabel: edge.fromLabel,
        toLabel: edge.toLabel,
        outputId: edge.outputId,
        label: `${fromLabel} → ${toLabel} · ${dep.label}`,
        title: [
            `Exit point: ${outputLabel}`,
            `${fromLabel} → ${toLabel}`,
            `${dep.label} — ${dep.hint}`,
        ].join("\n"),
        width: 2.5,
        dashes: [12, 8],
        color: {
            color: lineColor,
            highlight: isDark ? "#a5b4fc" : "#4f46e5",
            hover: isDark ? "#a5b4fc" : "#4f46e5",
        },
        font: {
            size: 12,
            align: "horizontal",
            color: isDark ? "#c7d2fe" : "#4338ca",
            strokeWidth: 0,
        },
        smooth: edge.smooth || { type: "continuous", roundness: 0.2 },
        arrows: { to: { enabled: true, scaleFactor: 0.6 } },
    };
}

export function getModuleOptions(data, { excludeSlug = null } = {}) {
    if (!data?.subProjects) {
        return [];
    }
    return Object.entries(data.subProjects)
        .filter(([slug]) => slug !== excludeSlug)
        .map(([slug, module]) => ({
            slug,
            label: module.meta?.label || slug,
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
}
