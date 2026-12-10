export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let leaving = false;

/** Full-page navigation. Once started, stray 401s from in-flight requests must not redirect elsewhere. */
export function leave(url: string) {
  leaving = true;
  window.location.assign(url);
}

export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: method === "GET" ? undefined : { "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ApiError(0, "You appear to be offline. Check your connection and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("auth/") && !leaving) leave("/login");
    throw new ApiError(response.status, (data as { error?: string }).error ?? "Something went wrong");
  }
  return data as T;
}
