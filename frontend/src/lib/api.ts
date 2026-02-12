/**
 * Wraps fetch and redirects to login on 401 Unauthorized.
 * Use for all authenticated API calls.
 */
export async function fetchWithAuth(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status === 401) {
    localStorage.removeItem("token");
    localStorage.removeItem("outletId");
    window.location.href = "/login";
    throw new Error("Session expired");
  }
  return res;
}
