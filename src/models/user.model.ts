import { prisma } from "../utils/prisma";
import { User } from "../types/user";

export async function findByEmail(email:string): Promise<User | null>{
   return prisma.user.findUnique({where:{email:email.toLowerCase()}})
}


export async function emailExists(email:string):Promise<boolean>{
    const user=await prisma.user.findUnique({where:
        {email:email.toLowerCase()},
        select:
        {id:true}
    });

    return !!user;
}


export async function createUser(email:string,passwordHash:string,name:string):Promise<User>{
    return prisma.user.create({
        data:{email:email.toLowerCase(),passwordHash,name}
    });
}


export async function findUserById(id: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { id } });
 }
