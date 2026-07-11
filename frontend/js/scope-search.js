function normalizeText(value) {
    return String(value ?? "").trim().toLowerCase();
}

function pushMatch(results, seen, entry) {
    const key = `${entry.view}:${entry.nodeId}:${entry.fieldLabel || ""}:${entry.match}`;
    if (seen.has(key)) {
        return;
    }
    seen.add(key);
    results.push(entry);
}

function searchNodeFields(node, query, context, view, results, seen) {
    (node.sections || []).forEach((section) => {
        const sectionTitle = normalizeText(section.title);
        if (sectionTitle.includes(query)) {
            pushMatch(results, seen, {
                view,
                nodeId: node.id,
                label: node.label || "Unnamed",
                context,
                match: section.title || "Section",
                kind: "section",
            });
        }

        (section.fields || []).forEach((field) => {
            const label = normalizeText(field.label);
            const value = normalizeText(field.value);
            if (label.includes(query)) {
                pushMatch(results, seen, {
                    view,
                    nodeId: node.id,
                    label: node.label || "Unnamed",
                    context,
                    fieldLabel: field.label || "",
                    match: field.label || "Field",
                    kind: "field-label",
                });
            }
            if (value.includes(query)) {
                pushMatch(results, seen, {
                    view,
                    nodeId: node.id,
                    label: node.label || "Unnamed",
                    context,
                    fieldLabel: field.label || "",
                    match: field.value || "",
                    kind: "field-value",
                });
            }
        });
    });
}

function searchNode(node, query, context, view, results, seen) {
    const label = normalizeText(node.label);
    const notes = normalizeText(node.notes);
    const description = normalizeText(node.description);
    const tags = (node.tags || []).map(normalizeText).join(" ");

    if (label.includes(query)) {
        pushMatch(results, seen, {
            view,
            nodeId: node.id,
            label: node.label || "Unnamed",
            context,
            match: node.label || "Unnamed",
            kind: "label",
        });
    }
    if (notes.includes(query)) {
        pushMatch(results, seen, {
            view,
            nodeId: node.id,
            label: node.label || "Unnamed",
            context,
            match: node.notes || "",
            kind: "notes",
        });
    }
    if (description.includes(query)) {
        pushMatch(results, seen, {
            view,
            nodeId: node.id,
            label: node.label || "Unnamed",
            context,
            match: node.description || "",
            kind: "description",
        });
    }
    if (tags.includes(query)) {
        pushMatch(results, seen, {
            view,
            nodeId: node.id,
            label: node.label || "Unnamed",
            context,
            match: (node.tags || []).join(", "),
            kind: "tags",
        });
    }

    searchNodeFields(node, query, context, view, results, seen);
}

export function searchScope(data, query, { limit = 80 } = {}) {
    const normalizedQuery = normalizeText(query);
    if (!normalizedQuery || !data) {
        return [];
    }

    const results = [];
    const seen = new Set();

    (data.overview?.nodes || []).forEach((node) => {
        searchNode(node, normalizedQuery, "Overview", "overview", results, seen);
    });

    Object.entries(data.subProjects || {}).forEach(([slug, module]) => {
        const moduleLabel = module.meta?.label || slug;
        const context = `Module · ${moduleLabel}`;
        (module.nodes || []).forEach((node) => {
            searchNode(node, normalizedQuery, context, slug, results, seen);
        });
    });

    return results.slice(0, limit);
}

export function formatSearchResult(result) {
    const kindLabels = {
        label: "Step name",
        notes: "Notes",
        description: "Description",
        tags: "Tags",
        section: "Section",
        "field-label": "Field",
        "field-value": "Value",
    };
    const kind = kindLabels[result.kind] || "Match";
    const detail = result.fieldLabel ? `${kind}: ${result.fieldLabel}` : kind;
    return {
        title: result.label,
        subtitle: `${result.context} · ${detail}`,
        snippet: result.match,
    };
}
