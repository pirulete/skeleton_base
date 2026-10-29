import { resolveDeploySha } from "@/lib/health/deploy-sha";

describe("resolveDeploySha", () => {
  it("prefiere VERCEL_GIT_COMMIT_SHA", () =>
    expect(
      resolveDeploySha({ VERCEL_GIT_COMMIT_SHA: "abc", VERCEL_GIT_COMMIT_ID: "def" })
    ).toBe("abc"));

  it("cae a VERCEL_GIT_COMMIT_ID", () =>
    expect(resolveDeploySha({ VERCEL_GIT_COMMIT_ID: "def" })).toBe("def"));

  it("devuelve null sin env", () => expect(resolveDeploySha({})).toBeNull());

  it("trata string vacío como ausente (||)", () =>
    expect(
      resolveDeploySha({ VERCEL_GIT_COMMIT_SHA: "", VERCEL_GIT_COMMIT_ID: "def" })
    ).toBe("def"));
});
