import { z } from "zod";

export const itemIdParams = z.object({ id: z.uuid() });
export const createItemSchema = z.object({ name: z.string().trim().min(1).max(100), description: z.string().trim().max(500).optional() });
export const updateItemSchema = z
  .object({ name: z.string().trim().min(1).max(100).optional(), description: z.string().trim().max(500).nullable().optional() })
  .refine((v) => v.name !== undefined || v.description !== undefined, { message: "Nothing to update" });
export const listItemsQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });
