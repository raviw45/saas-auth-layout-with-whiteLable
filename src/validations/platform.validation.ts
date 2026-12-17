import { z } from "zod";

// lowercase identifiers used inside permission keys: "hotel", "booking"
const keyPattern = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "Use 2-32 lowercase letters, digits or underscores, starting with a letter");
const name = z.string().trim().min(1).max(100);

export const moduleIdParams = z.object({ moduleId: z.uuid() });
export const planIdParams = z.object({ planId: z.uuid() });
export const templateIdParams = z.object({ templateId: z.uuid() });
export const orgIdParams = z.object({ orgId: z.uuid() });
export const orgModuleParams = orgIdParams.extend({ moduleId: z.uuid() });

export const createModuleSchema = z.object({ key: keyPattern, name, description: z.string().trim().max(300).optional() });
export const updateModuleSchema = z
  .object({ name: name.optional(), description: z.string().trim().max(300).nullable().optional(), isActive: z.boolean().optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to update" });
export const createResourceSchema = z.object({ key: keyPattern, name });

export const createPlanSchema = z.object({
  key: keyPattern,
  name,
  description: z.string().trim().max(300).optional(),
  priceMinor: z.number().int().min(0).default(0),
  currency: z.string().length(3).toUpperCase().default("INR"),
  interval: z.enum(["MONTH", "YEAR"]).default("MONTH"),
  isPublic: z.boolean().default(true),
});
export const updatePlanSchema = z
  .object({
    name: name.optional(),
    description: z.string().trim().max(300).nullable().optional(),
    priceMinor: z.number().int().min(0).optional(),
    isActive: z.boolean().optional(),
    isPublic: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to update" });

export const setPlanModulesSchema = z.object({
  modules: z.array(z.object({ moduleId: z.uuid(), limits: z.record(z.string(), z.number()).optional() })).max(100),
});

export const setSubscriptionSchema = z.object({
  planId: z.uuid(),
  status: z.enum(["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED"]).default("ACTIVE"),
  currentPeriodEnd: z.coerce.date().nullable().optional(),
  billedToOrgId: z.uuid().nullable().optional(),
  provider: z.string().trim().max(30).nullable().optional(), // "razorpay" | "stripe" | "paypal" | "manual"
});

export const setModuleGrantSchema = z.object({ enabled: z.boolean() });

export const createTemplateSchema = z.object({
  key: keyPattern,
  name,
  description: z.string().trim().max(300).optional(),
  moduleId: z.uuid().optional(),
  permissionIds: z.array(z.uuid()).max(500).default([]),
});
export const updateTemplateSchema = z
  .object({ name: name.optional(), description: z.string().trim().max(300).nullable().optional(), permissionIds: z.array(z.uuid()).max(500).optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to update" });

export type CreateModuleBody = z.infer<typeof createModuleSchema>;
export type UpdateModuleBody = z.infer<typeof updateModuleSchema>;
export type CreatePlanBody = z.infer<typeof createPlanSchema>;
export type UpdatePlanBody = z.infer<typeof updatePlanSchema>;
export type SetSubscriptionBody = z.infer<typeof setSubscriptionSchema>;
export type CreateTemplateBody = z.infer<typeof createTemplateSchema>;
export type UpdateTemplateBody = z.infer<typeof updateTemplateSchema>;
