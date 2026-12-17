export type Role = "SUPER_ADMIN" | "USER" | "ADMIN";

export type User={
    id:string;
    name:string;
    email:string;
    passwordHash:string;
    role:Role;
}

export type PublicUser=Omit<User,"passwordHash">;

export function toPublicUser(user: User): PublicUser {
  const { passwordHash, ...rest } = user;
  return rest;
}
