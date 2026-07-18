/**
 * Stress: push concurrent writers/readers harder than load.
 * Local:  k6 run -e BASE_URL=http://127.0.0.1:5000 tests/perf-tests/stress-test.js
 * Not run by default in CI (opt-in via workflow input / manual).
 */
import { sleep } from "k6";
import {
  exportExcel,
  getProject,
  getProjects,
  getVersion,
  saveProject,
  uniqueName,
} from "./lib/helpers.js";

export const options = {
  stages: [
    { duration: "30s", target: Number(__ENV.TARGET_VUS || 40) },
    { duration: "1m", target: Number(__ENV.TARGET_VUS || 40) },
    { duration: "30s", target: Number(__ENV.PEAK_VUS || 80) },
    { duration: "1m", target: Number(__ENV.PEAK_VUS || 80) },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    // Stress is allowed to degrade; still fail on hard breakage.
    http_req_failed: ["rate<0.10"],
    http_req_duration: ["p(95)<3000"],
  },
};

export default function () {
  getVersion();
  getProjects();

  const name = uniqueName("stress");
  saveProject(name);
  getProject(name);

  if (Math.floor(Math.random() * 100) + 1 <= 30) {
    exportExcel(name);
  }

  sleep(0.5);
}
