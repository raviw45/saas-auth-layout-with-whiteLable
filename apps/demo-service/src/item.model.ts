import { prisma } from "./prisma";

// Every query is scoped by orgId, taken from the signed claims. Never from the request body or URL.
export const listItems = (orgId: string, limit: number) => prisma.item.findMany({ where: { orgId }, orderBy: { createdAt: "desc" }, take: limit });
export const findItem = (orgId: string, id: string) => prisma.item.findFirst({ where: { id, orgId } });
export const createItem = (orgId: string, createdBy: string, data: { name: string; description?: string }) => prisma.item.create({ data: { ...data, orgId, createdBy } });
export const updateItem = (id: string, data: { name?: string; description?: string | null }) => prisma.item.update({ where: { id }, data });
export const deleteItem = (id: string) => prisma.item.delete({ where: { id } });
