import type { MetadataRoute } from "next";
import { buildRobots, getBaseUrl } from "@/lib/marketing/sitemap-builder";

/** robots.txt (AC2): permite todo lo público, bloquea back-office y API. */
export default function robots(): MetadataRoute.Robots {
  return buildRobots(getBaseUrl());
}
