import { AsyncLocalStorage } from "node:async_hooks";

// Data that should follow one request wherever its code runs,
// without having to pass req/res into every function.
type RequestContext = { transactionId: string };

const storage = new AsyncLocalStorage<RequestContext>();

// Runs fn() with this transaction id attached to the current request.
export const runWithTransactionId = <T>(transactionId: string, fn: () => T): T => storage.run({ transactionId }, fn);

// Current request's transaction id; undefined outside a request (e.g. at startup).
export const getTransactionId = (): string | undefined => storage.getStore()?.transactionId;
