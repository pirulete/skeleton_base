/**
 * Unit — useStepUp (Fase N, F3): 200 ⇒ true con body {password, action?};
 * 400 ⇒ false + error del cuerpo; red caída ⇒ false + error genérico.
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { useStepUp } from "@/hooks/useStepUp";

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock;
});

describe("useStepUp", () => {
  it("200 ⇒ verify true (envía password + action)", async () => {
    fetchMock.mockImplementation(() => jsonResponse({ ok: true }));
    const { result } = renderHook(() => useStepUp());

    let ok = false;
    await act(async () => {
      ok = await result.current.verify("Secret123!", "admin.users.role");
    });

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/step-up/verify",
      expect.objectContaining({ method: "POST" })
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual({ password: "Secret123!", action: "admin.users.role" });
    expect(result.current.error).toBeNull();
  });

  it("sin action ⇒ body solo con password", async () => {
    fetchMock.mockImplementation(() => jsonResponse({ ok: true }));
    const { result } = renderHook(() => useStepUp());

    await act(async () => {
      await result.current.verify("Secret123!");
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual({ password: "Secret123!" });
  });

  it("400 ⇒ false + error del cuerpo (genérico del server)", async () => {
    fetchMock.mockImplementation(() =>
      jsonResponse({ error: "Contraseña incorrecta" }, 400)
    );
    const { result } = renderHook(() => useStepUp());

    let ok = true;
    await act(async () => {
      ok = await result.current.verify("WrongPass999!", "admin.users.status");
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe("Contraseña incorrecta");
    expect(result.current.isVerifying).toBe(false);
  });

  it("red caída ⇒ false + error genérico", async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error("boom")));
    const { result } = renderHook(() => useStepUp());

    let ok = true;
    await act(async () => {
      ok = await result.current.verify("Secret123!");
    });

    expect(ok).toBe(false);
    expect(result.current.error).toContain("No se pudo conectar");
  });
});
