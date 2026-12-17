import { Router } from "express";
import { authenticate } from "../middleware/authenticate.middleware";
import { loadClaims } from "../middleware/load-claims.middleware";
import { requireInternalKey } from "../middleware/require-internal-key.middleware";
import { sendResponse } from "../utils/api-response";

// Service-to-service only. The gateway forwards the user's Host and Cookie here and gets back
// the resolved claims; the same authenticate + loadClaims chain that guards the public routes runs.
export const internalRouter = Router();

internalRouter.use(requireInternalKey, authenticate, loadClaims);

internalRouter.get("/introspect", (req, res) => {
  sendResponse(req, res, 200, "Claims", req.claims);
});
