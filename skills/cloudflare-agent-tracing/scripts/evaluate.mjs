#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const path = process.argv[2];
  if (!path) {
    console.error("Usage: node .pi/agent-tracing/scripts/evaluate.mjs <evidence.json>");
    process.exitCode = 2;
  } else {
    const evidence = JSON.parse(await readFile(path, "utf8"));
    console.log(JSON.stringify(evaluate(evidence), null, 2));
  }
}

export function evaluate(evidence) {
  const checks = [];
  checks.push(check("submission settled", evidence.submissionStatus === "done", 30));
  checks.push(check("final answer committed", evidence.finalAnswerPresent === true, 20));

  for (const tool of evidence.requiredTools ?? []) {
    if (tool.required !== true) continue;
    checks.push(check(`tool:${safeName(tool.name)}`, tool.status === "succeeded", 10));
  }
  for (const effect of evidence.requiredEffects ?? []) {
    if (effect.required !== true) continue;
    checks.push(check(`effect:${safeName(effect.name)}`, effect.status === "verified", 15));
  }
  for (const constraint of evidence.constraints ?? []) {
    checks.push(check(`constraint:${safeName(constraint.name)}`, constraint.status === "met", 10));
  }

  const failures = Array.isArray(evidence.terminalFailures) ? evidence.terminalFailures : [];
  checks.push(check("no terminal failure", failures.length === 0, 25));

  const possible = checks.reduce((sum, item) => sum + item.weight, 0);
  const earned = checks.reduce((sum, item) => sum + (item.passed ? item.weight : 0), 0);
  const deterministicScore = possible === 0 ? 0 : Math.round((earned / possible) * 100);
  const semantic = evidence.semanticJudge;
  const semanticAvailable =
    semantic &&
    ["fulfilled", "partial", "not_fulfilled"].includes(semantic.verdict) &&
    typeof semantic.score === "number";
  const score = semanticAvailable
    ? Math.round(deterministicScore * 0.7 + clamp(semantic.score, 0, 100) * 0.3)
    : deterministicScore;

  let verdict;
  if (!semanticAvailable && checks.every((item) => item.passed)) verdict = "indeterminate";
  else if (score >= 85 && failures.length === 0) verdict = "fulfilled";
  else if (score >= 45) verdict = "partial";
  else verdict = "not_fulfilled";

  return {
    verdict,
    score,
    deterministicScore,
    semanticEvidence: semanticAvailable ? "available" : "unavailable",
    checks: checks.map(({ weight, ...item }) => item),
    limitations: semanticAvailable
      ? []
      : [
          "Semantic fulfillment was not established from authorized request and answer content.",
          "A deterministic pass without semantic evidence remains indeterminate.",
        ],
  };
}

function check(name, passed, weight) {
  return { name, passed, weight };
}

function safeName(value) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 100) : "unnamed";
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
