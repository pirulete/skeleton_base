/**
 * Unit tests del transporte de email (fix Fase 0.4).
 * - resolveEmailTransport: prioridad smtp > resend > log (pura).
 * - sendVerificationEmail en producción: fallo HONESTO (un dominio sin
 *   verificar en Resend ya no devuelve success:true silencioso).
 * @jest-environment node
 */
import { resolveEmailTransport, sendVerificationEmail } from "@/lib/email/send-verification";

const sendMock = jest.fn();

jest.mock("resend", () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: { send: (...args: unknown[]) => sendMock(...args) },
  })),
}));

jest.mock("nodemailer", () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));

const ORIGINAL_ENV = { ...process.env };

/** NODE_ENV es readonly en los tipos de Next → set explícito con descriptor. */
function setNodeEnv(value: string | undefined) {
  Object.defineProperty(process.env, "NODE_ENV", {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  setNodeEnv(ORIGINAL_ENV.NODE_ENV ?? "test");
  sendMock.mockReset();
  jest.clearAllMocks();
});

describe("resolveEmailTransport (prioridad smtp > resend > log)", () => {
  it("smtp cuando SMTP_HOST + SMTP_USER + SMTP_PASS están completos", () => {
    expect(
      resolveEmailTransport({
        SMTP_HOST: "smtp.gmail.com",
        SMTP_USER: "a@b.com",
        SMTP_PASS: "secret",
        RESEND_API_KEY: "re_123",
      })
    ).toBe("smtp");
  });

  it("resend cuando falta algún campo SMTP (parcial no activa smtp)", () => {
    expect(resolveEmailTransport({ SMTP_HOST: "smtp.gmail.com", RESEND_API_KEY: "re_123" })).toBe(
      "resend"
    );
    expect(
      resolveEmailTransport({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "a@b.com", RESEND_API_KEY: "re_123" })
    ).toBe("resend");
  });

  it("resend sin SMTP configurado", () => {
    expect(resolveEmailTransport({ RESEND_API_KEY: "re_123" })).toBe("resend");
  });

  it("log cuando no hay ningún transporte", () => {
    expect(resolveEmailTransport({})).toBe("log");
  });
});

describe("sendVerificationEmail en producción (fallo honesto)", () => {
  beforeEach(() => {
    setNodeEnv("production");
  });

  it("Resend con dominio NO verificado → success:false (antes success:true silencioso)", async () => {
    process.env.RESEND_API_KEY = "re_123";
    sendMock.mockResolvedValue({
      error: { message: "domain is not verified", name: "validation_error" },
      data: null,
    });

    const result = await sendVerificationEmail("user@example.com", "123456", "Ana");
    expect(result.success).toBe(false);
    expect(result.error).toBe("Error al enviar email de verificación");
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("Resend OK → success:true", async () => {
    process.env.RESEND_API_KEY = "re_123";
    sendMock.mockResolvedValue({ error: null, data: { id: "email_1" } });

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result.success).toBe(true);
  });

  it("sin transporte configurado → success:false con error explícito", async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result.success).toBe(false);
    expect(result.error).toBe("Servicio de email no configurado");
  });

  it("excepción del transporte → success:false (nunca lanza)", async () => {
    process.env.RESEND_API_KEY = "re_123";
    sendMock.mockRejectedValue(new Error("network down"));

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result.success).toBe(false);
    expect(result.error).toBe("Error al enviar email de verificación");
  });
});

describe("sendVerificationEmail en desarrollo", () => {
  it("nunca envía: success:true con el código solo en consola", async () => {
    setNodeEnv("test");
    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result.success).toBe(true);
    expect(sendMock).not.toHaveBeenCalled();
  });
});
