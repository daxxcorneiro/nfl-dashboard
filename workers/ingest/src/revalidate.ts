// Tells the web app which games changed, so its API stops serving the saved copies.

const MAX_IDS_PER_CALL = 500; // the endpoint's own limit; a full season is about 285 games

export function createRevalidator(webUrl: string, secret: string, fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {
  const endpoint = new URL("/api/internal/revalidate", webUrl);
  return async (gameIds: number[]): Promise<void> => {
    for (let start = 0; start < gameIds.length; start += MAX_IDS_PER_CALL) {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ gameIds: gameIds.slice(start, start + MAX_IDS_PER_CALL) }),
        redirect: "manual", // never carry the secret to another address
        signal: AbortSignal.timeout(5_000),
      });
      if (response.status !== 204) throw new Error(`The web app answered HTTP ${response.status}`);
    }
  };
}
