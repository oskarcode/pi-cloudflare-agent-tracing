import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { profileProject } from "./project-profile.mjs";

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), "pi-agent-tracing-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("profiles a JSONC Pi Durable Worker without project-specific paths", async () => {
  await fixture(async (root) => {
    await mkdir(join(root, "app", "runtime"), { recursive: true });
    await writeFile(
      join(root, "app", "package.json"),
      JSON.stringify({
        name: "portable-agent",
        dependencies: {
          "@earendil-works/pi-durable": "1.5.2",
          "@earendil-works/pi-ai": "1.5.2",
        },
      }),
    );
    await writeFile(
      join(root, "app", "wrangler.jsonc"),
      `{
        "name": "portable-worker",
        "main": "runtime/session.ts",
        "compatibility_date": "2026-01-01",
        "observability": { "enabled": true, "traces": { "enabled": true } },
        "durable_objects": { "bindings": [{ "name": "SESSIONS", "class_name": "Session" }] }
      }`,
    );
    await writeFile(
      join(root, "app", "runtime", "session.ts"),
      `await Harness.open(storage, { ...options, telemetry: tracing }, context);`,
    );

    const profile = await profileProject({ cwd: join(root, "app") });
    assert.equal(profile.worker, "portable-worker");
    assert.equal(profile.pi.durable, "1.5.2");
    assert.equal(profile.harness.telemetryWired, true);
    assert.deepEqual(profile.bindings, ["SESSIONS"]);
    assert.equal(profile.ambiguousConfiguration, false);
  });
});

test("supports an explicit TOML configuration in a monorepo", async () => {
  await fixture(async (root) => {
    await mkdir(join(root, "apps", "first"), { recursive: true });
    await mkdir(join(root, "apps", "second"), { recursive: true });
    await writeFile(join(root, "package.json"), JSON.stringify({ name: "monorepo" }));
    await writeFile(join(root, "apps", "first", "wrangler.jsonc"), '{ "name": "first" }');
    await writeFile(
      join(root, "apps", "second", "wrangler.toml"),
      `name = "second"
main = "src/index.ts"
compatibility_date = "2026-02-02"
[observability]
enabled = true
[observability.traces]
enabled = true
[[durable_objects.bindings]]
name = "AGENT"
class_name = "Agent"
`,
    );

    const ambiguous = await profileProject({ cwd: root });
    assert.equal(ambiguous.ambiguousConfiguration, true);
    assert.equal(ambiguous.worker, null);

    const selected = await profileProject({
      cwd: root,
      config: "apps/second/wrangler.toml",
    });
    assert.equal(selected.worker, "second");
    assert.equal(selected.main, "src/index.ts");
    assert.equal(selected.observability.enabled, true);
    assert.deepEqual(selected.bindings, ["AGENT"]);
  });
});
