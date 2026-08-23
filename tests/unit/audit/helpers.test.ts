/**
 * Unit tests de los audit helpers portados (avatar + terms).
 * Verifica que auditAvatarUploaded/Deleted y auditTermsAccepted/VersionPublished
 * delegan en createAuditLog con actionType, entity y metadata correctos.
 * @jest-environment node
 */
jest.mock("@/lib/db/session-audit-queries", () => ({
  createAuditLog: jest.fn(),
}));

import { createAuditLog } from "@/lib/db/session-audit-queries";
import {
  auditAvatarUploaded,
  auditAvatarDeleted,
  auditTermsAccepted,
  auditTermsVersionPublished,
} from "@/lib/audit/helpers";

const mockCreateAuditLog = createAuditLog as jest.Mock;

const context = {
  userId: "u1",
  ipAddress: "1.2.3.4",
  userAgent: "test-agent",
  metadata: { extra: true },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCreateAuditLog.mockResolvedValue({});
});

describe("auditAvatarUploaded", () => {
  it("registra AVATAR_UPLOADED con newValues.avatarUrl y metadata de profile", async () => {
    await auditAvatarUploaded("u1", "https://cdn.example.com/a.jpg", context);

    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      "AVATAR_UPLOADED",
      "user",
      "u1",
      expect.objectContaining({
        userId: "u1",
        newValues: { avatarUrl: "https://cdn.example.com/a.jpg" },
        ipAddress: "1.2.3.4",
        userAgent: "test-agent",
        metadata: expect.objectContaining({ profile: true, action: "avatar_uploaded", extra: true }),
      }),
    );
  });
});

describe("auditAvatarDeleted", () => {
  it("registra AVATAR_DELETED con oldValues.avatarUrl", async () => {
    await auditAvatarDeleted("u1", "https://cdn.example.com/old.jpg", context);

    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      "AVATAR_DELETED",
      "user",
      "u1",
      expect.objectContaining({
        userId: "u1",
        oldValues: { avatarUrl: "https://cdn.example.com/old.jpg" },
        metadata: expect.objectContaining({ profile: true, action: "avatar_deleted" }),
      }),
    );
  });

  it("tolera oldAvatarUrl null (idempotente)", async () => {
    await auditAvatarDeleted("u1", null, context);
    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      "AVATAR_DELETED",
      "user",
      "u1",
      expect.objectContaining({ oldValues: { avatarUrl: null } }),
    );
  });
});

describe("auditTermsAccepted", () => {
  it("registra TERMS_ACCEPTED contra la versión de T&C", async () => {
    await auditTermsAccepted("u1", "tv-1", context);

    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      "TERMS_ACCEPTED",
      "terms_versions",
      "tv-1",
      expect.objectContaining({
        userId: "u1",
        metadata: expect.objectContaining({ terms: true, action: "terms_accepted" }),
      }),
    );
  });
});

describe("auditTermsVersionPublished", () => {
  it("registra TERMS_VERSION_PUBLISHED con versionNumber en newValues", async () => {
    await auditTermsVersionPublished("admin-1", "tv-2", 3, context);

    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      "TERMS_VERSION_PUBLISHED",
      "terms_versions",
      "tv-2",
      expect.objectContaining({
        userId: "admin-1",
        newValues: { versionNumber: 3 },
        metadata: expect.objectContaining({ terms: true, action: "terms_version_published" }),
      }),
    );
  });
});