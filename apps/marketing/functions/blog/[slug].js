// GET /blog/<slug> — one of our own articles (with the bottom bar) or an app post; also /blog/rss.xml.
import { handleSlug } from "../../server/blog-routes.js";
export const onRequest = handleSlug;
