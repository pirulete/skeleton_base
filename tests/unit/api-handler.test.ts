/**
 * Unit tests de apiHandler (fix Fase 0.3: respeta error.status).
 * @jest-environment node
 */
import { apiHandler } from "@/lib/api-handler";

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

type MockResponse = { status: number; body: unknown };

jest.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }): MockResponse => ({
      status: init?.status ?? 200,
      body,
    }),
  },
}));

describe("apiHandler — mapeo de errores", () => {
  it("usa error.status cuando es un 4xx/5xx válido (TenantNotFoundError → 404)", async () => {
    const err = new Error("Tenant no encontrado: nope");
    (err as { status?: number }).status = 404;
    const res = (await apiHandler(async () => {
      throw err;
    }, "test")) as unknown as MockResponse;
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Tenant no encontrado: nope" });
  });

  it("mantiene 500 para errores sin status (sin fuga de mensajes internos)", async () => {
    const res = (await apiHandler(async () => {
      throw new Error("boom");
    }, "test")) as unknown as MockResponse;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Error interno del servidor" });
  });

  it("mantiene 500 para status numérico fuera de rango HTTP (200/600)", async () => {
    for (const status of [200, 600]) {
      const err = new Error("status raro");
      (err as { status?: number }).status = status;
      const res = (await apiHandler(async () => {
        throw err;
      }, "test")) as unknown as MockResponse;
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: "Error interno del servidor" });
    }
  });

  it("devuelve la respuesta del handler cuando no hay error", async () => {
    const res = (await apiHandler(async () => {
      return { status: 200, body: { ok: true } } as never;
    }, "test")) as unknown as MockResponse;
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});
