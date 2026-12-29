/**
 * Unit — Form de perfil de /settings (punto 2 de la hoja de ruta 2026-12-8).
 * Cubre: payload (phone vacío omitido, validación client-side con el schema
 * real), mapeo de errores 400 con `details` de Zod, y el guard de estado
 * (canEdit=false → sin form).
 * @jest-environment jsdom
 */
import * as React from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

import { ProfileForm } from "@/components/settings/profile-form"

// El form llama router.refresh() tras guardar — se mockea el hook completo.
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/navigation"),
  useRouter: () => ({
    push: jest.fn(),
    refresh: jest.fn(),
    back: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
}));

const INITIAL = { firstName: "Ana", lastName: "Torres", phone: "+56987654321" };

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
});

afterEach(() => {
  jest.restoreAllMocks();
});

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

describe("ProfileForm", () => {
  it("renderiza los3 campos con los valores iniciales", () => {
    render(<ProfileForm initial={INITIAL} canEdit />);
    expect((screen.getByLabelText("Nombre") as HTMLInputElement).value).toBe("Ana");
    expect((screen.getByLabelText("Apellidos") as HTMLInputElement).value).toBe("Torres");
    expect((screen.getByLabelText(/Teléfono/) as HTMLInputElement).value).toBe("+56987654321");
  });

  it("canEdit=false → sin form (mensaje de verificación)", () => {
    render(<ProfileForm initial={INITIAL} canEdit={false} />);
    expect(screen.queryByLabelText("Nombre")).toBeNull();
    expect(screen.getByText(/Verifica tu email/)).toBeDefined();
  });

  it("submit válido → PUT /api/user/profile con el payload del schema", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
    render(<ProfileForm initial={INITIAL} canEdit />);

    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Ana María" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/user/profile");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toEqual({
      firstName: "Ana María",
      lastName: "Torres",
      phone: "+56987654321",
    });
  });

  it("phone vacío → OMITIDO del payload (queda sin cambio, contrato del schema)", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
    render(<ProfileForm initial={INITIAL} canEdit />);

    fireEvent.change(screen.getByLabelText(/Teléfono/), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("phone");
    expect(body.firstName).toBe("Ana");
  });

  it("nombre vacío → error client-side del schema (min 2) y NO hay fetch", async () => {
    render(<ProfileForm initial={INITIAL} canEdit />);
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("al menos 2 caracteres")
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("400 del server con details de Zod → errores por campo", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        error: "Datos inválidos",
        details: [{ path: ["phone"], message: "Teléfono inválido" }],
      })
    );
    render(<ProfileForm initial={INITIAL} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Teléfono inválido")
    );
  });

  it("error de red → mensaje honesto y el form sigue usable", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    render(<ProfileForm initial={INITIAL} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Error de red")
    );
    expect(screen.getByRole("button", { name: "Guardar cambios" })).not.toBeDisabled();
  });
});
