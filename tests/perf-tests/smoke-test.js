/**
 * Smoke: light traffic on critical read/write paths.
 * Local:  k6 run -e BASE_URL=http://127.0.0.1:5000 tests/perf-tests/smoke-test.js
 * CI:     short duration, fails on high error rate / slow p95.
 */
import { sleep } from "k6";
import {
  exportExcel,
  getFrontend,
  getProject,
  getProjects,
  getVersion,
  getWorkspaceProfiles,
  saveProject,
  uniqueName,
} from "./lib/helpers.js";

export const options = {
  vus: Number(__ENV.VUS || 5),
  duration: __ENV.DURATION || "30s",
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<800"],
    checks: ["rate>0.99"],
  },
};

export default function () {
  getVersion();
  getFrontend();
  getProjects();
  getWorkspaceProfiles();

  const name = uniqueName("smoke");
  saveProject(name);
  getProject(name);
  exportExcel(name);

  sleep(1);
}
