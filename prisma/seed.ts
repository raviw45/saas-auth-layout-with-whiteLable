import { prisma } from "../src/utils/prisma";
import { createOrg } from "../src/models/org.model";
import { assignMembership } from "../src/models/membership.model";
import { createUser } from "../src/models/user.model";
import { hashPassword } from "../src/service/password.service";
import { seedCatalog } from "../src/service/catalog.service";
import { logger } from "../src/utils/logger";

async function main() {
    // Re-runnable: wipes the same local tables setup.ts wipes before tests.
    // Never run this against a database that isn't your own local instance.
    await prisma.membership.deleteMany();
    await prisma.domain.deleteMany();
    await prisma.branding.deleteMany();
    await prisma.organization.deleteMany();
    await prisma.user.deleteMany();
    await seedCatalog(); // built-in module + Owner/Admin/Manager/Member templates; must exist before orgs

    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
    const west = await createOrg({ type: "BRANCH", name: "West", slug: "acme-west", parentId: acme.id });
    const nova = await createOrg({ type: "SUBAGENCY", name: "Nova", slug: "nova", parentId: acme.id, isWhiteLabel: true });
    const peak = await createOrg({ type: "SUBAGENCY", name: "Peak", slug: "peak", parentId: west.id, isWhiteLabel: true });
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });

    const passwordHash = await hashPassword("correcthorse");
    const userA = await createUser("usera@example.com", passwordHash, "User A");
    const userB = await createUser("userb@example.com", passwordHash, "User B");
    const userC = await createUser("userc@example.com", passwordHash, "User C");

    const root = await createUser("admin@example.com", passwordHash, "Platform Admin");
    await prisma.user.update({ where: { id: root.id }, data: { role: "SUPER_ADMIN" } });
    await assignMembership(root.id, acme.id, "OWNER", "SUBTREE"); // a superadmin signs in through an org like anyone else

    await assignMembership(userA.id, acme.id, "ADMIN", "SUBTREE");   // reaches West, Nova, Peak too
    await assignMembership(userB.id, west.id, "MANAGER", "NODE");    // confined to West, still inside Acme's tree
    await assignMembership(userC.id, globex.id, "OWNER", "SUBTREE"); // a fully separate agency

    // Demonstrates the rule by example: rejected because it crosses into a different agency
    try {
        await assignMembership(userA.id, globex.id, "MEMBER", "NODE");
        logger.error("expected cross-agency membership to be rejected");
    } catch {
        logger.info("confirmed: cross-agency membership was correctly rejected");
    }

    logger.info({ acme: acme.slug, west: west.slug, nova: nova.slug, peak: peak.slug, globex: globex.slug }, "seed complete");
}

main()
    .catch((err) => {
        logger.error({ err }, "seed failed");
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
