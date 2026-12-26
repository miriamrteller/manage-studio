// GET /blog/category/<name> — one category's posts.
import { handleCategory } from "../../../server/blog-routes.js";
export const onRequest = handleCategory;
