import type { MetadataRoute } from "next";
import { robotsPolicy } from "@/lib/seo/robotsPolicy";

/** Search and user-fetch bots: public pages. AI-training bots: nothing. See robotsPolicy. */
export default function robots(): MetadataRoute.Robots {
  return robotsPolicy();
}
