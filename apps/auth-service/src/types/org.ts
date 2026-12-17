export type OrgRole = "OWNER" | "ADMIN" | "MANAGER" | "MEMBER";
export type MemberScope = "SUBTREE" | "NODE";
export type OrgType = "AGENCY" | "BRANCH" | "SUBAGENCY";


export type Organization={
    id:string;
    name:string;
    type:OrgType;
    slug:string;
    parentId:string | null;
    path:string;
    depth:number;
    rootOrgId:string;
    isWhiteLabel:boolean;
}
