import { CLIENT_HEADER } from "./constants";

export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** GET when no body is given, otherwise a JSON POST. */
export async function api<T = unknown>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        [CLIENT_HEADER]: "web",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new RequestError(0, "Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, data?.error ?? "İstek başarısız oldu.");
  return data as T;
}
