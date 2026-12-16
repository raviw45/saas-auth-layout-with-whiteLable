import {z} from 'zod'
import { slugSchema } from './org.rule';



export const orgIdParams = z.object({ orgId: z.uuid() });
export const memberParams = orgIdParams.extend({ userId: z.uuid() });
const orgRole = z.enum(["OWNER", "ADMIN", "MANAGER", "MEMBER"]);
const memberScope = z.enum(["SUBTREE", "NODE"]);

export const createOrgSchema=z.object({
   type:z.enum(["BRANCH","SUBAGENCY"]),
   name:z.string().trim().min(1).max(100),
   slug:slugSchema,
   parentId:z.uuid(),
   isWhiteLabel:z.boolean().default(false),
})

export const addMemberSchema = z.object({
  email: z.string().email(),
  role: orgRole,
  scope: memberScope.default("SUBTREE"),
});


// Both optional, but at least one; no defaults, so a role change never silently resets scope
export const updateMemberSchema = z
  .object({ role: orgRole.optional(), scope: memberScope.optional() })
  .refine((v) => v.role !== undefined || v.scope !== undefined, { message: "Nothing to update" });

export type CreateOrgBody=z.infer<typeof createOrgSchema>;
export type AddMemberBody = z.infer<typeof addMemberSchema>;
export type UpdateMemberBody = z.infer<typeof updateMemberSchema>;
