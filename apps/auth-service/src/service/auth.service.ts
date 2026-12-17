import { ApiError } from "../utils/api-error";
import { hashPassword, verifyPassword, getDummyHash } from "./password.service";
import { createUser, emailExists, findByEmail } from "../models/user.model";
import { toPublicUser, type PublicUser } from "../types/user";
import { logger } from "../utils/logger";

export async function registerUser(email: string, password: string, name: string): Promise<PublicUser> {
  if (await emailExists(email)) {
    throw new ApiError(409, "Email already registered");
  }
  const passwordHash = await hashPassword(password);
  const user = await createUser(email, passwordHash, name);
  return toPublicUser(user);
}

export async function loginUser(email: string, password: string): Promise<PublicUser> {
  const user = await findByEmail(email);

  const isValid = user
    ? await verifyPassword(user.passwordHash, password)
    : await verifyPassword(await getDummyHash(), password); // constant-time cover for "no such user"

  if (!user || !isValid) {
    logger.warn({ email }, "login failed");
    throw new ApiError(401, "Invalid email or password"); // identical message, both paths
  }

  return toPublicUser(user);
}
