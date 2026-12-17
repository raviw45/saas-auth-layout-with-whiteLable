import { z } from "zod";
import { orgIdParams, memberParams } from "./org.validation";

export const roleParams = orgIdParams.extend({ roleId: z.uuid() });
export { memberParams };

const roleName = z.string().trim().min(1).max(60);

export const createRoleSchema = z.object({
  name: roleName,
  description: z.string().trim().max(300).optional(),
  permissionIds: z.array(z.uuid()).max(500).default([]),
  fromTemplateId: z.uuid().optional(), // copy a platform template's permissions instead
});

export const updateRoleSchema = z
  .object({
    name: roleName.optional(),
    description: z.string().trim().max(300).nullable().optional(),
    permissionIds: z.array(z.uuid()).max(500).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to update" });

export const setMemberRolesSchema = z.object({ roleIds: z.array(z.uuid()).max(50) });

export type CreateRoleBody = z.infer<typeof createRoleSchema>;
export type UpdateRoleBody = z.infer<typeof updateRoleSchema>;
