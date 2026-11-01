/**
 * Tests de scripts/smoke-lib.js (Bloque 2, Fase O — D7).
 * parseArgs/normalizeBaseUrl/evaluateCheck (marker + sha anti deploy-viejo)/
 * summarize/exitCodeFor/buildReport — todo puro, sin red.
 */
import {
  SMOKE_CHECKS,
  parseArgs,
  normalizeBaseUrl,
  evaluateCheck,
  summarize,
  exitCodeFor,
  buildReport,
} from "../../scripts/smoke-lib";

describe("SMOKE_CHECKS", () => {
  it("health con kind json-sha + home con marker <html", () => {
    expect(SMOKE_CHECKS).toEqual([
      { id: "health", path: "/api/health", kind: "json-sha" },
      { id: "home", path: "/", marker: "<html" },
    ]);
  });
});

describe("parseArgs", () => {
  it("defaults: env preview, sin baseUrl, timeout 10s, sin sha, sin out", () => {
    const args = parseArgs([]);
    expect(args).toEqual({
      env: "preview",
      baseUrl: null,
      timeoutMs: 10_000,
      sha: null,
      out: null,
      help: false,
      errors: [],
    });
  });

  it("parsea --env prod --base-url --timeout --sha --out", () => {
    const args = parseArgs([
      "--env", "prod",
      "--base-url", "https://x.example",
      "--timeout", "15000",
      "--sha", "deadbeef",
      "--out", "r.json",
    ]);
    expect(args.errors).toEqual([]);
    expect(args.env).toBe("prod");
    expect(args.baseUrl).toBe("https://x.example");
    expect(args.timeoutMs).toBe(15000);
    expect(args.sha).toBe("deadbeef");
    expect(args.out).toBe("r.json");
  });

  it("--env inválido, --timeout inválido y flag desconocido acumulan errores", () => {
    const args = parseArgs(["--env", "staging", "--timeout", "0", "--bogus", "x"]);
    expect(args.errors).toHaveLength(3);
    expect(args.errors[0]).toContain("--env inválido");
    expect(args.errors[1]).toContain("--timeout inválido");
    expect(args.errors[2]).toContain("Flag desconocido");
  });

  it("--help setea help", () => {
    expect(parseArgs(["--help"]).help).toBe(true);
  });
});

describe("normalizeBaseUrl", () => {
  it("quita trailing slashes", () => {
    const n = normalizeBaseUrl("https://x.example///");
    expect(n).toEqual({ ok: true, url: "https://x.example" });
  });

  it("vacía, inválida y protocolo no soportado fallan", () => {
    expect(normalizeBaseUrl("").ok).toBe(false);
    expect(normalizeBaseUrl("no es url").ok).toBe(false);
    const ftp = normalizeBaseUrl("ftp://x.example");
    expect(ftp.ok).toBe(false);
    if (!ftp.ok) expect(ftp.error).toContain("ftp:");
  });
});

describe("evaluateCheck", () => {
  const base = { id: "health", path: "/api/health", durationMs: 12 };

  it("200 OK (sin marcadores) → pass", () => {
    const r = evaluateCheck({ ...base, status: 200, ok: true, body: null, error: null });
    expect(r.pass).toBe(true);
  });

  it("500 → fail", () => {
    const r = evaluateCheck({ ...base, status: 500, ok: false, body: null, error: null });
    expect(r.pass).toBe(false);
    expect(r.status).toBe(500);
  });

  it("timeout (error set, ok false) → fail y conserva el error", () => {
    const r = evaluateCheck({
      ...base, status: null, ok: false, error: "timeout tras 10000ms",
    });
    expect(r.pass).toBe(false);
    expect(r.error).toBe("timeout tras 10000ms");
  });

  it("marker presente → pass; marker ausente → fail", () => {
    const home = { id: "home", path: "/", durationMs: 0, kind: null, marker: "<html", expectedSha: null };
    expect(evaluateCheck({ ...home, status: 200, ok: true, body: "<html><body>", error: null }).pass).toBe(true);
    const missing = evaluateCheck({ ...home, status: 200, ok: true, body: "not html", error: null });
    expect(missing.pass).toBe(false);
    expect(missing.markerMissing).toBe(true);
  });

  it("json-sha: sha coincide con expectedSha → pass", () => {
    const r = evaluateCheck({
      ...base, kind: "json-sha", marker: null, expectedSha: "abc123",
      status: 200, ok: true, body: JSON.stringify({ sha: "abc123" }), error: null,
    });
    expect(r.pass).toBe(true);
    expect(r.sha).toBe("abc123");
    expect(r.shaMismatch).toBe(false);
  });

  it("json-sha: sha distinto de expectedSha → FAIL (deploy viejo)", () => {
    const r = evaluateCheck({
      ...base, kind: "json-sha", marker: null, expectedSha: "abc123",
      status: 200, ok: true, body: JSON.stringify({ sha: "oldsha" }), error: null,
    });
    expect(r.pass).toBe(false);
    expect(r.shaMismatch).toBe(true);
    expect(r.sha).toBe("oldsha");
  });

  it("json-sha: sha ausente del body + expectedSha → FAIL", () => {
    const r = evaluateCheck({
      ...base, kind: "json-sha", marker: null, expectedSha: "abc123",
      status: 200, ok: true, body: JSON.stringify({ status: "ok" }), error: null,
    });
    expect(r.pass).toBe(false);
    expect(r.sha).toBeNull();
    expect(r.shaMismatch).toBe(true);
  });

  it("json-sha: sin expectedSha → solo se exige 2xx", () => {
    const r = evaluateCheck({
      ...base, kind: "json-sha", marker: null, expectedSha: null,
      status: 200, ok: true, body: "no-json", error: null,
    });
    expect(r.pass).toBe(true);
    expect(r.sha).toBeNull();
    expect(r.shaMismatch).toBe(false);
  });
});

describe("summarize / exitCodeFor / buildReport", () => {
  const ok = evaluateCheck({ id: "a", path: "/", status: 200, ok: true, durationMs: 1, body: null, error: null });
  const bad = evaluateCheck({ id: "b", path: "/x", status: 500, ok: false, durationMs: 1, body: null, error: null });

  it("summarize cuenta passed/failed", () => {
    expect(summarize([ok, bad])).toMatchObject({ total: 2, passed: 1, failed: 1 });
  });

  it("exitCodeFor: 0 si todo pasa, 1 si algo falla", () => {
    expect(exitCodeFor(summarize([ok]))).toBe(0);
    expect(exitCodeFor(summarize([ok, bad]))).toBe(1);
  });

  it("buildReport arma el reporte con exitCode coherente", () => {
    const report = buildReport({
      env: "prod",
      baseUrl: "https://x.example",
      timeoutMs: 10_000,
      results: [ok],
      startedAt: "2026-11-01T00:00:00.000Z",
      finishedAt: "2026-11-01T00:00:01.000Z",
    });
    expect(report).toMatchObject({
      tool: "smoke",
      env: "prod",
      baseUrl: "https://x.example",
      total: 1,
      passed: 1,
      failed: 0,
      exitCode: 0,
    });
  });
});
