import http from "k6/http";
import { check } from "k6";

export const BASE_URL = (__ENV.BASE_URL || "http://127.0.0.1:5000").replace(/\/$/, "");

export const jsonHeaders = {
  "Content-Type": "application/json",
  Accept: "application/json",
};

export function url(path) {
  return `${BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

export function uniqueName(prefix = "perf") {
  return `${prefix}_${__VU}_${__ITER}_${Date.now()}`;
}

/** Minimal valid regression scope for POST /api/projects/<name>. */
export function sampleScope(name) {
  const slug = "module_a";
  return {
    meta: {
      name,
      description: "k6 performance fixture",
      release: "perf_release",
      ciPipelineUrl: "",
      changelog: [],
    },
    overview: {
      nodes: [
        {
          id: "m1",
          label: "Module_A",
          type: "subproject",
          slug,
          x: 40,
          y: 40,
        },
      ],
      edges: [],
    },
    subProjects: {
      [slug]: {
        meta: { label: "Module_A" },
        nodes: [
          {
            id: "s1",
            label: "Step_1",
            type: "action",
            runStatus: "todo",
            sections: [],
          },
        ],
        edges: [],
      },
    },
  };
}

export function checkOk(res, name) {
  return check(res, {
    [`${name} status 2xx`]: (r) => r.status >= 200 && r.status < 300,
  });
}

export function getVersion() {
  const res = http.get(url("/api/version"), { tags: { endpoint: "version" } });
  checkOk(res, "version");
  check(res, {
    "version has version field": (r) => {
      try {
        const body = r.json();
        return Boolean(body && body.version);
      } catch (_) {
        return false;
      }
    },
  });
  return res;
}

export function getProjects() {
  const res = http.get(url("/api/projects"), { tags: { endpoint: "projects_list" } });
  checkOk(res, "projects list");
  return res;
}

export function getWorkspaceProfiles() {
  const res = http.get(url("/api/workspace/profiles"), {
    tags: { endpoint: "workspace_profiles" },
  });
  checkOk(res, "workspace profiles");
  return res;
}

export function getFrontend() {
  const res = http.get(url("/"), { tags: { endpoint: "frontend" } });
  check(res, {
    "frontend status 200": (r) => r.status === 200,
    "frontend is html": (r) => String(r.headers["Content-Type"] || "").includes("text/html"),
  });
  return res;
}

export function saveProject(name, scope) {
  const body = JSON.stringify(scope || sampleScope(name));
  const res = http.post(url(`/api/projects/${encodeURIComponent(name)}`), body, {
    headers: jsonHeaders,
    tags: { endpoint: "projects_save" },
  });
  checkOk(res, "project save");
  return res;
}

export function getProject(name) {
  const res = http.get(url(`/api/projects/${encodeURIComponent(name)}`), {
    tags: { endpoint: "projects_get" },
  });
  checkOk(res, "project get");
  return res;
}

export function exportExcel(name) {
  const body = JSON.stringify({ scopes: [name], options: {} });
  const res = http.post(url("/api/export/excel"), body, {
    headers: jsonHeaders,
    tags: { endpoint: "export_excel" },
  });
  check(res, {
    "export excel status 200": (r) => r.status === 200,
  });
  return res;
}
