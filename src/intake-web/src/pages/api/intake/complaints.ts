import type { APIRoute } from "astro";
import { handleIntakeRequest } from "../../../lib/server/intake-endpoint";

export const prerender = false;

// Read at request time so the same build works in Docker and locally.
export const POST: APIRoute = ({ request }) =>
  handleIntakeRequest(request, {
    functionsBaseUrl: process.env.MCRH_FUNCTIONS_BASE_URL,
  });
