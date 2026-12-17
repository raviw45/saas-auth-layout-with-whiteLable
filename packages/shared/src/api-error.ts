// Throw this from anywhere (controller, service, middleware) to send a clean error response.
// Example: throw new ApiError(404, "User not found");
// `details` is optional extra info for the client, like a list of invalid fields.
export class ApiError extends Error {
  readonly statusCode: number;
  readonly details: unknown;

  constructor(statusCode: number, message: string, details: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.details = details;
  }
}
