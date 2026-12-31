// Empty demo page: shows whether the API is reachable. The real page is T13.
const apiUrl = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? "http://localhost:3000" : undefined);

async function apiStatus(): Promise<string> {
  if (!apiUrl) return "not configured (VITE_API_URL is not set)";
  try {
    const res = await fetch(new URL("/health", apiUrl));
    return res.ok ? "ok" : `error (HTTP ${res.status})`;
  } catch {
    return "unreachable";
  }
}

const status = document.querySelector("#api-status");
if (status) status.textContent = await apiStatus();
