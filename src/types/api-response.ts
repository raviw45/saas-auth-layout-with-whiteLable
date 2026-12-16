// Details about the request, sent with every response.
export type ApiContext = {
  // Same id across logs and this response.
  // Share this id when asking support about a specific request.
  transactionId: string;
  timestamp: string;
  apiPath: string;
  statusCode: number;
  message: string;
};

// Shape of every API response.
// `response` holds the data (for example, the result of a DB call), or null on errors.
export type ApiResponse<T> = {
  context: ApiContext;
  response: T | null;
};
