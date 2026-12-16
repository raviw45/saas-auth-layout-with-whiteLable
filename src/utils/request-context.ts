import { AsyncLocalStorage } from "node:async_hooks";

// Data that should follow one request wherever its code runs,
// without having to pass req/res into every function.
type RequestContext = {
  transactionId: string;
};

const storage = new AsyncLocalStorage<RequestContext>();

// Runs fn() with this transaction id attached to the current request.
// Call this once, in the transaction id middleware, around next().
export const runWithTransactionId = <T>(transactionId: string, fn: () => T): T =>
  storage.run({ transactionId }, fn);

// Returns the current request's transaction id.
// Works anywhere during a request (controllers, services, the logger),
// and returns undefined if called outside of a request (e.g. at startup).
export const getTransactionId = (): string | undefined => storage.getStore()?.transactionId;
