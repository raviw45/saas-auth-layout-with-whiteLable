import { ApiError } from "../utils/api-error";
import type { Organization } from "../types/org";
import {
  createDomain,
  deleteDomain,
  findDomain,
  findDomainByHostname,
  listDomains,
  markDomainVerified,
} from "../models/domain.model";
import { hasVerificationRecord, txtRecordName, txtRecordValue } from "../utils/domain-verifier";
import { loadManagedOrg } from "./org.service";

const MAX_DOMAINS_PER_ORG = 5;

type DomainRow = Awaited<ReturnType<typeof createDomain>>;

// The DNS record the owner has to publish
const dnsInstructions = (domain: DomainRow) => ({
  type: "TXT",
  name: txtRecordName(domain.hostname),
  value: txtRecordValue(domain.txtToken),
});

// Public shape: DNS instructions only while still pending
function present(domain: DomainRow) {
  return {
    id: domain.id,
    hostname: domain.hostname,
    status: domain.status,
    ...(domain.status === "PENDING" && { dns: dnsInstructions(domain) }),
  };
}

// Admin of the org, and the domain must belong to that same org
async function loadDomain(actorId: string, tenant: Organization, orgId: string, domainId: string) {
  const { org } = await loadManagedOrg(actorId, tenant, orgId, "ADMIN");
  const domain = await findDomain(org.id, domainId);
  if (!domain) throw new ApiError(404, "Domain not found");
  return domain;
}

export async function getDomains(actorId: string, tenant: Organization, orgId: string) {
  const { org } = await loadManagedOrg(actorId, tenant, orgId, "ADMIN");
  return (await listDomains(org.id)).map(present);
}

export async function addDomain(actorId: string, tenant: Organization, orgId: string, hostname: string) {
  const { org } = await loadManagedOrg(actorId, tenant, orgId, "ADMIN");

  // Friendly message; the unique index on hostname is the real guard against a race
  if (await findDomainByHostname(hostname)) throw new ApiError(409, "This domain is already registered");
  if ((await listDomains(org.id)).length >= MAX_DOMAINS_PER_ORG) {
    throw new ApiError(400, `An organization can have at most ${MAX_DOMAINS_PER_ORG} domains`);
  }

  return present(await createDomain(org.id, hostname));
}

export async function verifyDomain(actorId: string, tenant: Organization, orgId: string, domainId: string) {
  const domain = await loadDomain(actorId, tenant, orgId, domainId);
  if (domain.status === "VERIFIED") return present(domain); // verifying twice is harmless

  if (!(await hasVerificationRecord(domain.hostname, domain.txtToken))) {
    throw new ApiError(
      400,
      "We could not find the TXT record yet. DNS changes can take a while, so try again later.",
      { dns: dnsInstructions(domain) },
    );
  }
  return present(await markDomainVerified(domain.id));
}

export async function removeDomain(actorId: string, tenant: Organization, orgId: string, domainId: string) {
  const domain = await loadDomain(actorId, tenant, orgId, domainId);
  await deleteDomain(domain.id);
}
