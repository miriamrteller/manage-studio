// GET /blog — the live Hebrew blog index (server/blog-routes.js).
import { handleIndex } from "../../server/blog-routes.js";
export const onRequest = handleIndex;
