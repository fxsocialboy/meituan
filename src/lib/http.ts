type QueryValue = string | number | boolean | undefined;

function buildUrl(baseUrl: string, query?: Record<string, QueryValue>): string {
  const url = new URL(baseUrl);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === "") {
        continue;
      }
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function readJsonResponse(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json") || contentType.includes("geo+json") || contentType.includes("javascript")) {
    return response.json();
  }

  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Unexpected non-JSON response: ${text.slice(0, 200)}`);
  }
}

export async function fetchJson(
  baseUrl: string,
  options: {
    method?: "GET" | "POST";
    query?: Record<string, QueryValue>;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {},
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10000);

  try {
    const response = await fetch(buildUrl(baseUrl, options.query), {
      method: options.method ?? "GET",
      headers: options.headers,
      body: options.body,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${baseUrl}`);
    }

    return readJsonResponse(response);
  } finally {
    clearTimeout(timeout);
  }
}
