/**
 * Load: ramping VUs with a read-heavy mix + occasional saves.
 * Local:  k6 run -e BASE_URL=http://127.0.0.1:5000 tests/perf-tests/load-test.js
 */
import { sleep } from "k6";
import {
  getFrontend,
  getProject,
  getProjects,
  getVersion,
  getWorkspaceProfiles,
  saveProject,
  uniqueName,
} from "./lib/helpers.js";

function roll100() {
  return Math.floor(Math.random() * 100) + 1;
}

export const options = {
  stages: [
    { duration: __ENV.RAMP_UP || "20s", target: Number(__ENV.TARGET_VUS || 20) },
    { duration: __ENV.HOLD || "40s", target: Number(__ENV.TARGET_VUS || 20) },
    { duration: __ENV.RAMP_DOWN || "20s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<1500"],
    checks: ["rate>0.97"],
  },
};

export default function () {
  const roll = roll100();

  if (roll <= 25) {
    getVersion();
  } else if (roll <= 50) {
    getProjects();
  } else if (roll <= 70) {
    getWorkspaceProfiles();
  } else if (roll <= 85) {
    getFrontend();
  } else {
    const name = uniqueName("load");
    saveProject(name);
    getProject(name);
  }

  sleep(1 + Math.random());
}
