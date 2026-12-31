#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import {
  evaluate,
  normalizeEvidence,
  reconstructTurns,
  evaluateRuns,
} from "../../../evaluation/index.js";
export { evaluate };

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const path = process.argv[2];
  if (!path) {
    console.error(
      "Usage: node skills/cloudflare-agent-tracing/scripts/evaluate.mjs <evidence.json>",
    );
    process.exitCode = 2;
  } else {
    const evidence = JSON.parse(await readFile(path, "utf8"));
    const options = { truncated: evidence.truncated === true || evidence.events?.length === 500 };
    const result = Array.isArray(evidence.events)
      ? evaluateRuns(reconstructTurns(normalizeEvidence(evidence.events), options), options)
      : evaluate(evidence);
    console.log(JSON.stringify(result, null, 2));
  }
}
