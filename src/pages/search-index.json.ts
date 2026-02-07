import type { APIRoute } from "astro";
import { getSearchIndexData } from "../lib/queries";

export const GET: APIRoute = async () => {
  const items = await getSearchIndexData();
  return new Response(JSON.stringify(items), {
    headers: { "Content-Type": "application/json" },
  });
};
