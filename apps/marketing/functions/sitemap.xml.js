// GET /sitemap.xml — the site's sitemap plus every live app post.
import { handleSitemap } from "../server/blog-routes.js";
export const onRequest = handleSitemap;
