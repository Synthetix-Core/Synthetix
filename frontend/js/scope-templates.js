function newId() {
    return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function step(label, type, sections = [], runStatus = "not_run") {
    return {
        id: newId(),
        label,
        type,
        x: 0,
        y: 0,
        tags: [],
        notes: "",
        runStatus,
        sections,
    };
}

function moduleNode(label, slug, x, y) {
    return {
        id: newId(),
        label,
        type: "subproject",
        slug,
        x,
        y,
        description: "",
        tags: [],
        notes: "",
        sections: [],
    };
}

function fieldSection(title, fields) {
    return {
        id: newId(),
        title,
        fields: fields.map((field) => ({ id: newId(), ...field })),
    };
}

export const SCOPE_TEMPLATE_OPTIONS = [
    { key: "empty", label: "Empty scope", hint: "Blank canvas — build from scratch" },
    { key: "regression", label: "Standard regression", hint: "Two modules with linked steps and empty test data fields" },
    { key: "smoke", label: "Smoke test", hint: "Minimal 3-step path for quick validation" },
];

function buildRegression(name, description) {
    const moduleASlug = "module_a";
    const moduleBSlug = "module_b";
    const moduleA = moduleNode("Module_A", moduleASlug, 0, 0);
    const moduleB = moduleNode("Module_B", moduleBSlug, 260, 0);

    const moduleASteps = [
        step("Step_1", "action", [
            fieldSection("Navigation", [
                { label: "URL", type: "url", value: "" },
            ]),
        ]),
        step("Step_2", "input", [
            fieldSection("Input", [
                { label: "Field", type: "text", value: "" },
                { label: "Value", type: "text", value: "" },
            ]),
        ]),
        step("Step_3", "check", [
            fieldSection("Expected", [
                { label: "Result", type: "text", value: "" },
                { label: "Must pass", type: "yesno", value: "yes" },
            ]),
        ]),
    ];

    const moduleBSteps = [
        step("Step_1", "action", [
            fieldSection("Action", [
                { label: "Target", type: "text", value: "" },
            ]),
        ]),
        step("Step_2", "step", [
            fieldSection("Data", [
                { label: "Field", type: "text", value: "" },
            ]),
        ]),
        step("Step_3", "check", [
            fieldSection("Expected", [
                { label: "Result", type: "text", value: "" },
            ]),
        ]),
    ];

    moduleASteps.forEach((node, index) => {
        node.x = index * 180;
        node.y = 0;
    });
    moduleBSteps.forEach((node, index) => {
        node.x = index * 180;
        node.y = 0;
    });

    const moduleAEdges = moduleASteps.slice(1).map((node, index) => ({
        id: newId(),
        from: moduleASteps[index].id,
        to: node.id,
        dependency: "required",
    }));

    const moduleBEdges = moduleBSteps.slice(1).map((node, index) => ({
        id: newId(),
        from: moduleBSteps[index].id,
        to: node.id,
        dependency: "required",
    }));

    return {
        meta: {
            name,
            description: description || "Standard regression template",
            release: "",
            ciPipelineUrl: "",
            changelog: [{
                id: newId(),
                at: new Date().toISOString(),
                author: "system",
                release: "template",
                text: "Scope created from Standard regression template.",
                kind: "activity",
            }],
        },
        overview: {
            nodes: [moduleA, moduleB],
            edges: [{
                id: newId(),
                from: moduleA.id,
                to: moduleB.id,
                dependency: "required",
            }],
        },
        subProjects: {
            [moduleASlug]: { meta: { label: "Module_A" }, nodes: moduleASteps, edges: moduleAEdges },
            [moduleBSlug]: { meta: { label: "Module_B" }, nodes: moduleBSteps, edges: moduleBEdges },
        },
    };
}

function buildSmoke(name, description) {
    const slug = "smoke";
    const steps = [
        step("Step_1", "action", [
            fieldSection("Launch", [{ label: "URL", type: "url", value: "" }]),
        ]),
        step("Step_2", "step", [
            fieldSection("Action", [{ label: "Selector", type: "selector", value: "" }]),
        ]),
        step("Step_3", "check", [
            fieldSection("Expected", [{ label: "Result", type: "text", value: "" }]),
        ]),
    ];

    steps.forEach((node, index) => {
        node.x = index * 180;
        node.y = 0;
    });

    const edges = steps.slice(1).map((node, index) => ({
        id: newId(),
        from: steps[index].id,
        to: node.id,
        dependency: "required",
    }));

    return {
        meta: {
            name,
            description: description || "Smoke test template",
            release: "",
            ciPipelineUrl: "",
            changelog: [{
                id: newId(),
                at: new Date().toISOString(),
                author: "system",
                release: "template",
                text: "Scope created from Smoke test template.",
                kind: "activity",
            }],
        },
        overview: {
            nodes: [moduleNode("Smoke_flow", slug, 0, 0)],
            edges: [],
        },
        subProjects: {
            [slug]: { meta: { label: "Smoke_flow" }, nodes: steps, edges },
        },
    };
}

function buildEmpty(name, description) {
    return {
        meta: {
            name,
            description,
            release: "",
            ciPipelineUrl: "",
            changelog: [],
        },
        overview: { nodes: [], edges: [] },
        subProjects: {},
    };
}

export function buildScopeFromTemplate(templateKey, name, description = "") {
    switch (templateKey) {
        case "regression":
            return buildRegression(name, description);
        case "smoke":
            return buildSmoke(name, description);
        default:
            return buildEmpty(name, description);
    }
}

