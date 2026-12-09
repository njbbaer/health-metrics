// Requests to the server's JSON API.

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// A body is sent as JSON, except an image or a form, which is sent as is with its own type.
export async function request(method, path, body) {
  const json = body !== undefined && !(body instanceof Blob) && !(body instanceof FormData);
  const response = await fetch(path, {
    method,
    headers: json ? { "Content-Type": "application/json" } : undefined,
    body: json ? JSON.stringify(body) : body,
  });
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({ error: response.statusText }));
    throw new ApiError(response.status, error);
  }
  return response.status === 204 ? null : response.json();
}

// What a failed request's banner says after what couldn't be done.
export function problem(error) {
  return error instanceof ApiError
    ? error.message
    : "Couldn't reach the server. Try reloading the page.";
}
