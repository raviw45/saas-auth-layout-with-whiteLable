import type { Prisma } from "../generated/prisma/client";
import { prisma } from "../utils/prisma";
import { getTransactionId } from "../utils/request-context";

interface AuditInput {
  actorId: string | null;
  orgId?: string | null;
  action: string; // "role.create", "plan.modules.set"...
  targetType: string;
  targetId?: string | null;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}

// Append-only: there is deliberately no update or delete counterpart
export function recordAudit(e: AuditInput) {
  return prisma.auditEvent.create({
    data: {
      actorId: e.actorId,
      orgId: e.orgId ?? null,
      action: e.action,
      targetType: e.targetType,
      targetId: e.targetId ?? null,
      before: e.before,
      after: e.after,
      transactionId: getTransactionId() ?? null,
    },
  });
}
