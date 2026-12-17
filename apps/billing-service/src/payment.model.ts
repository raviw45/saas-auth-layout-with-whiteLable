import { prisma } from "./prisma";
import type { PaymentStatus } from "./generated/prisma/client";

export const createPayment = (data: { orgId: string; payerOrgId: string; planId: string; planKey: string; interval: string; provider: string; amountMinor: number; currency: string; createdBy: string; status?: PaymentStatus; paidAt?: Date }) =>
  prisma.payment.create({ data });

export const setProviderRef = (id: string, providerRef: string) => prisma.payment.update({ where: { id }, data: { providerRef } });

export const findByProviderRef = (provider: string, providerRef: string) => prisma.payment.findUnique({ where: { provider_providerRef: { provider, providerRef } } });

// PENDING -> SUCCEEDED/FAILED only. A replayed or late event can never change a finished payment:
// updateMany returns how many rows moved, so the caller knows whether it won.
export const settle = async (id: string, status: "SUCCEEDED" | "FAILED", paidAt?: Date) =>
  (await prisma.payment.updateMany({ where: { id, status: "PENDING" }, data: { status, paidAt } })).count === 1;

export const listForOrg = (orgId: string, limit: number) =>
  prisma.payment.findMany({ where: { OR: [{ payerOrgId: orgId }, { orgId }] }, orderBy: { createdAt: "desc" }, take: limit });

export const findForOrg = (orgId: string, id: string) => prisma.payment.findFirst({ where: { id, OR: [{ payerOrgId: orgId }, { orgId }] } });
