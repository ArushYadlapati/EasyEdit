import "server-only";

type Settings = Record<string, string | undefined>;

// This server's keys for the stock sources that need one. The only place they are read. PIXABAY_API_KEY and
// PEXELS_API_KEY are this server's keys for Pixabay's and Pexels' APIs; without one, that source is simply not
// searched. Openverse needs none. A key is never put in a message or sent to a browser.
export type StockKeys = { pixabay: string | null; pexels: string | null };

export function stockKeys(env: Settings = process.env): StockKeys {
  return { pixabay: env.PIXABAY_API_KEY?.trim() || null, pexels: env.PEXELS_API_KEY?.trim() || null };
}
