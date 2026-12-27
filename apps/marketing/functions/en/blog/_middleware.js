// The English blog: shows each article from its time (server/blog-schedule.js).
import { serveOnTime } from "../../../server/blog-schedule.js";

export const onRequest = serveOnTime;
