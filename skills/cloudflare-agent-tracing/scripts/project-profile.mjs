#!/usr/bin/env node
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_CONFIG_NAMES = ["wrangler.jsonc", "wrangler.json", "wrangler.toml"];
const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  ".wrangler",
  "dist",
  "build",
  "coverage",
  "node_modules",
  ".next",
  ".output",
  "vendor",
  "test",
  "tests",
  "benchmarks",
  "__tests__",
]);
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs"]);
const MAX_CONFIG_DEPTH = 4;
const MAX_SOURCE_FILES = 1_000;
const MAX_SOURCE_BYTES = 2_000_000;

export async function profileProject(options = {}) {
  const cwd = resolve(options.cwd ?? process.cwd());
  const explicitConfig = options.config ? resolve(cwd, options.config) : undefined;
  const candidates = explicitConfig
    ? [explicitConfig]
    : await findNamedFiles(cwd, new Set(DEFAULT_CONFIG_NAMES), MAX_CONFIG_DEPTH);
  const configPath = chooseConfig(candidates, cwd);
  const configText = configPath ? await readFile(configPath, "utf8") : "";
  const configFormat = configPath ? extname(configPath).slice(1) : undefined;
  const packagePath = configPath
    ? await findUp(dirname(configPath), "package.json", cwd)
    : await findUp(cwd, "package.json", cwd);
  const packageJson = packagePath ? JSON.parse(await readFile(packagePath, "utf8")) : undefined;
  const sourceRoot = configPath ? dirname(configPath) : cwd;
  const sourceEvidence = await inspectSource(sourceRoot);
  const tracingPackage = dependencyVersion(packageJson, "pi-cloudflare-agent-tracing");
  const instrumentationReady =
    Boolean(tracingPackage) &&
    configBoolean(configText, "observability", "enabled") &&
    configBoolean(configText, "traces", "enabled") &&
    sourceEvidence.calls.length > 0 &&
    sourceEvidence.allHarnessCallsWired;

  return {
    projectRoot: relative(cwd, sourceRoot) || ".",
    project: packageJson?.name ?? null,
    wranglerConfig: configPath ? relative(cwd, configPath) || configPath : null,
    wranglerCandidates: candidates.map((path) => relative(cwd, path) || path),
    ambiguousConfiguration: !explicitConfig && candidates.length > 1,
    worker: matchConfigString(configText, "name", configFormat),
    main: matchConfigString(configText, "main", configFormat),
    compatibilityDate: matchConfigString(configText, "compatibility_date", configFormat),
    pi: {
      durable: dependencyVersion(packageJson, "@earendil-works/pi-durable"),
      ai: dependencyVersion(packageJson, "@earendil-works/pi-ai"),
      agents: dependencyVersion(packageJson, "agents"),
      tracingPackage,
    },
    observability: {
      enabled: configBoolean(configText, "observability", "enabled"),
      tracesEnabled: configBoolean(configText, "traces", "enabled"),
    },
    bindings: extractBindings(configText),
    harness: sourceEvidence,
    instrumentation: {
      ready: instrumentationReady,
      requirements: {
        tracingPackageInstalled: Boolean(tracingPackage),
        workersObservabilityEnabled: configBoolean(configText, "observability", "enabled"),
        workersTracingEnabled: configBoolean(configText, "traces", "enabled"),
        harnessTelemetryWired: sourceEvidence.allHarnessCallsWired,
      },
    },
    notes: [
      "Configuration and telemetry detection are source heuristics; confirm relevant source before concluding.",
      "Wrangler tracing does not by itself emit Pi Durable or Pi AI custom spans.",
      ...(candidates.length === 0
        ? ["No Wrangler configuration was found within the bounded project search."]
        : []),
      ...(!explicitConfig && candidates.length > 1
        ? ["Multiple Wrangler configurations were found; select one with --config."]
        : []),
    ],
  };
}

function chooseConfig(candidates, cwd) {
  if (candidates.length === 0) return undefined;
  const root = candidates.find((path) => dirname(path) === cwd);
  return root ?? (candidates.length === 1 ? candidates[0] : undefined);
}

async function inspectSource(root) {
  const files = await findSourceFiles(root);
  const harnessCalls = [];
  let telemetryWired = false;
  for (const path of files) {
    const text = await readFile(path, "utf8").catch(() => "");
    if (!text.includes("Harness.open")) continue;
    const positions = [...text.matchAll(/Harness\.open\s*\(/gu)].map((match) => match.index ?? 0);
    for (const position of positions) {
      const call = extractCall(text, position, 4_000);
      const hasTelemetry = /\btelemetry\s*(?::|[,}])/u.test(call);
      telemetryWired ||= hasTelemetry;
      harnessCalls.push({ path: relative(root, path), telemetryOptionDetected: hasTelemetry });
    }
  }
  return {
    filesScanned: files.length,
    calls: harnessCalls.slice(0, 20),
    telemetryWired,
    allHarnessCallsWired:
      harnessCalls.length > 0 && harnessCalls.every((call) => call.telemetryOptionDetected),
    truncated: files.length >= MAX_SOURCE_FILES,
  };
}

function extractCall(source, start, maxLength) {
  const endLimit = Math.min(source.length, start + maxLength);
  const open = source.indexOf("(", start);
  if (open < 0 || open >= endLimit) return source.slice(start, endLimit);

  let depth = 0;
  let quote;
  let escaped = false;
  for (let index = open; index < endLimit; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = undefined;
      continue;
    }
    if (character === '"' || character === "'" || character === "`") {
      quote = character;
      continue;
    }
    if (character === "(") depth += 1;
    if (character === ")" && --depth === 0) return source.slice(start, index + 1);
  }
  return source.slice(start, endLimit);
}

async function findSourceFiles(root) {
  const results = [];
  const queue = [root];
  while (queue.length > 0 && results.length < MAX_SOURCE_FILES) {
    const directory = queue.shift();
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (results.length >= MAX_SOURCE_FILES) break;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRECTORIES.has(entry.name) && !entry.name.startsWith(".")) queue.push(path);
        continue;
      }
      if (!entry.isFile() || !SOURCE_EXTENSIONS.has(extname(entry.name))) continue;
      const info = await stat(path).catch(() => undefined);
      if (info && info.size <= MAX_SOURCE_BYTES) results.push(path);
    }
  }
  return results;
}

async function findNamedFiles(root, names, maxDepth) {
  const results = [];
  const queue = [{ directory: root, depth: 0 }];
  while (queue.length > 0) {
    const { directory, depth } = queue.shift();
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isFile() && names.has(entry.name)) results.push(path);
      if (
        entry.isDirectory() &&
        depth < maxDepth &&
        !EXCLUDED_DIRECTORIES.has(entry.name) &&
        !entry.name.startsWith(".")
      ) {
        queue.push({ directory: path, depth: depth + 1 });
      }
    }
  }
  return results.sort();
}

async function findUp(start, name, boundary) {
  let directory = resolve(start);
  const stop = resolve(boundary);
  while (directory.startsWith(stop)) {
    const candidate = join(directory, name);
    if (
      await stat(candidate)
        .then((value) => value.isFile())
        .catch(() => false)
    )
      return candidate;
    if (directory === stop) break;
    directory = dirname(directory);
  }
  return undefined;
}

function dependencyVersion(packageJson, name) {
  return (
    packageJson?.dependencies?.[name] ??
    packageJson?.devDependencies?.[name] ??
    packageJson?.peerDependencies?.[name] ??
    null
  );
}

function matchConfigString(text, key, format) {
  const pattern =
    format === "toml"
      ? new RegExp(`^\\s*${escapeRegExp(key)}\\s*=\\s*["']([^"']+)["']`, "mu")
      : new RegExp(`["']${escapeRegExp(key)}["']\\s*:\\s*["']([^"']+)["']`, "u");
  return text.match(pattern)?.[1] ?? null;
}

function configBoolean(text, section, key) {
  const jsonSection = text.match(
    new RegExp(`["']${escapeRegExp(section)}["']\\s*:\\s*\\{([\\s\\S]*?)\\n\\s*\\}`, "u"),
  )?.[1];
  if (
    jsonSection &&
    new RegExp(`["']${escapeRegExp(key)}["']\\s*:\\s*true`, "u").test(jsonSection)
  ) {
    return true;
  }
  for (const block of tomlSections(text)) {
    if (block.name !== section && !block.name.endsWith(`.${section}`)) continue;
    if (new RegExp(`^\\s*${escapeRegExp(key)}\\s*=\\s*true`, "mu").test(block.body)) return true;
  }
  return false;
}

function extractBindings(text) {
  const names = new Set();
  for (const match of text.matchAll(/"binding"\s*:\s*"([^"\n]+)"/gu)) {
    if (match[1]) names.add(match[1]);
  }
  for (const match of text.matchAll(/\{[^{}]*"name"\s*:\s*"([^"\n]+)"[^{}]*"class_name"\s*:/gu)) {
    if (match[1]) names.add(match[1]);
  }
  for (const block of tomlSections(text)) {
    if (!block.name.endsWith("bindings")) continue;
    const name = block.body.match(/^\s*(?:name|binding)\s*=\s*"([^"\n]+)"/mu)?.[1];
    if (name) names.add(name);
  }
  return [...names].sort();
}

function tomlSections(text) {
  const headers = [...text.matchAll(/^\s*\[\[?([^\]]+)\]\]?\s*$/gmu)];
  return headers.map((header, index) => ({
    name: header[1]?.trim() ?? "",
    body: text.slice(
      (header.index ?? 0) + header[0].length,
      headers[index + 1]?.index ?? text.length,
    ),
  }));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function parseArguments(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--cwd") options.cwd = argv[++index];
    else if (value === "--config") options.config = argv[++index];
    else throw new Error(`Unknown argument: ${value}`);
  }
  return options;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const options = parseArguments(process.argv.slice(2));
  console.log(JSON.stringify(await profileProject(options), null, 2));
}
