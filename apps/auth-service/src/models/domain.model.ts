import { prisma } from "../utils/prisma";

export async function listDomains(orgId: string) {
  return prisma.domain.findMany({ where: { orgId }, orderBy: { hostname: "asc" } });
}

export async function findDomainByHostname(hostname: string) {
  return prisma.domain.findUnique({ where: { hostname } });
}

// Always scoped by orgId: a domain id from another org must not be reachable (IDOR)
export async function findDomain(orgId: string, domainId: string) {
  return prisma.domain.findFirst({ where: { id: domainId, orgId } });
}

export async function createDomain(orgId: string, hostname: string) {
  return prisma.domain.create({ data: { orgId, hostname } }); // status PENDING, txtToken generated
}

export async function markDomainVerified(domainId: string) {
  return prisma.domain.update({ where: { id: domainId }, data: { status: "VERIFIED" } });
}

export async function deleteDomain(domainId: string): Promise<void> {
  await prisma.domain.delete({ where: { id: domainId } });
}
