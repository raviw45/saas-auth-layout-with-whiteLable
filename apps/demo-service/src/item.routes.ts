import { Router, type Request, type Response } from "express";
import { ApiError, requires, sendResponse, validate } from "@platform/shared";
import { createItem, deleteItem, findItem, listItems, updateItem } from "./item.model";
import { createItemSchema, itemIdParams, listItemsQuery, updateItemSchema } from "./item.validation";

// Permission keys come from the catalog: module "demo", resource "item".
// Nothing here knows about roles; it only asks "does the signed claim contain this key?".
export const itemRouter = Router();

const claims = (req: Request) => req.claims!;
const id = (req: Request) => req.params.id as string;

// Not found and "belongs to another org" look identical on purpose
async function mustFind(req: Request) {
  const item = await findItem(claims(req).org, id(req));
  if (!item) throw new ApiError(404, "Item not found");
  return item;
}

itemRouter.get("/items", requires("demo.item.read"), validate({ query: listItemsQuery }), async (req: Request, res: Response) => {
  const { limit } = req.query as unknown as { limit: number };
  sendResponse(req, res, 200, "Items fetched", await listItems(claims(req).org, limit));
});

itemRouter.get("/items/:id", requires("demo.item.read"), validate({ params: itemIdParams }), async (req: Request, res: Response) => {
  sendResponse(req, res, 200, "Item fetched", await mustFind(req));
});

itemRouter.post("/items", requires("demo.item.create"), validate({ body: createItemSchema }), async (req: Request, res: Response) => {
  sendResponse(req, res, 201, "Item created", await createItem(claims(req).org, claims(req).sub, req.body));
});

itemRouter.patch("/items/:id", requires("demo.item.update"), validate({ params: itemIdParams, body: updateItemSchema }), async (req: Request, res: Response) => {
  await mustFind(req);
  sendResponse(req, res, 200, "Item updated", await updateItem(id(req), req.body));
});

itemRouter.delete("/items/:id", requires("demo.item.delete"), validate({ params: itemIdParams }), async (req: Request, res: Response) => {
  await mustFind(req);
  await deleteItem(id(req));
  res.status(204).send();
});
