// POST /api/bar-click — counts one click on the blog's bottom bar.
import { handleBarClick } from "../../server/blog-routes.js";
export const onRequest = handleBarClick;
