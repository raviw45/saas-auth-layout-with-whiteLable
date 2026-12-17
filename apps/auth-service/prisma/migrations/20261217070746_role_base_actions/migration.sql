-- AlterTable
ALTER TABLE "role_templates" ADD COLUMN     "baseActions" "PermissionAction"[];

-- AlterTable
ALTER TABLE "roles" ADD COLUMN     "baseActions" "PermissionAction"[];
