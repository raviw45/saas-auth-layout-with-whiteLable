import express, { Router, type Request, type Response } from "express";
import { z } from "zod";
import { ApiError, requires, sendResponse, validate } from "@platform/shared";
import { findForOrg, listForOrg } from "./payment.model";
import { handleWebhook, startCheckout } from "./billing.service";

const claims = (req: Request) => req.claims!;

// ---- webhooks: called by the payment provider, authenticated by ITS signature (not gateway claims).
// Needs the raw bytes, so it is mounted before any body parser.
export const webhookRouter = Router();
webhookRouter.post("/:provider", express.raw({ type: "*/*", limit: "100kb" }), async (req: Request, res: Response) => {
  if (!Buffer.isBuffer(req.body)) throw new ApiError(400, "Empty body");
  sendResponse(req, res, 200, "Webhook processed", await handleWebhook(req.params.provider as string, req.body, req.headers));
});

// ---- user-facing, behind gateway claims
export const billingRouter = Router();

const checkoutSchema = z.object({ planId: z.uuid(), orgId: z.uuid().optional() });

// MANAGE, not UPDATE: Managers do not get to spend the organization's money
billingRouter.post("/checkout", requires("billing.subscription.manage"), validate({ body: checkoutSchema }), async (req: Request, res: Response) => {
  sendResponse(req, res, 201, "Checkout started", await startCheckout(claims(req), req.body));
});

billingRouter.get("/payments", requires("billing.payment.read"), validate({ query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) }) }), async (req: Request, res: Response) => {
  const { limit } = req.query as unknown as { limit: number };
  sendResponse(req, res, 200, "Payments fetched", await listForOrg(claims(req).org, limit));
});

billingRouter.get("/payments/:id", requires("billing.payment.read"), validate({ params: z.object({ id: z.uuid() }) }), async (req: Request, res: Response) => {
  const payment = await findForOrg(claims(req).org, req.params.id as string);
  if (!payment) throw new ApiError(404, "Payment not found");
  sendResponse(req, res, 200, "Payment fetched", payment);
});
