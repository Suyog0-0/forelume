export const USER_AGENT = "forelume-student-project";

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// GET JSON with up to three attempts. Retry only transient failures.
export async function getJson(url, headers = {}) {
  let lastStatus = 0;
  let lastError = "";

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
      lastStatus = response.status;
      if (response.status === 204) return { ok: true, status: 204, payload: [] };
      if (response.ok) return { ok: true, status: response.status, payload: await response.json() };
      lastError = (await response.text()).slice(0, 300);
      if (response.status !== 429 && response.status < 500) break;
    } catch (error) {
      lastError = String(error);
    }
    if (attempt < 3) await sleep(attempt * 2_000 + Math.random() * 500);
  }

  return { ok: false, status: lastStatus, error: lastError };
}
