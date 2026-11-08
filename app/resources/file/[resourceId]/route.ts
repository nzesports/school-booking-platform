import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { isPublicWebsiteResource } from "@/lib/services/public-resources";
import { deliverStoredResource } from "@/lib/services/resource-delivery";
import { createAdminClient } from "@/lib/supabase/admin";

// Public file delivery for the /resources library. The bucket stays private:
// every request re-checks that the resource is still published and ticked
// "Show on public website" before a short-lived signed URL is minted.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ resourceId: string }> }
) {
  const { resourceId } = await params;

  if (!z.uuid().safeParse(resourceId).success) {
    return NextResponse.json({ error: "Resource not found." }, { status: 404 });
  }

  const admin = createAdminClient();

  if (!admin) {
    return NextResponse.json({ error: "Resources are unavailable." }, { status: 503 });
  }

  const { data: resource } = await admin
    .from("presentation_resources")
    .select("*")
    .eq("id", resourceId)
    .maybeSingle();

  if (!resource || !isPublicWebsiteResource(resource as Record<string, unknown>)) {
    return NextResponse.json({ error: "Resource not found." }, { status: 404 });
  }

  const storagePath = resource.storage_path as string | null;

  if (!storagePath) {
    const fallbackUrl = (resource.public_url as string | null) ?? (resource.youtube_url as string | null);
    return fallbackUrl
      ? NextResponse.redirect(fallbackUrl)
      : NextResponse.json({ error: "Resource not found." }, { status: 404 });
  }

  return deliverStoredResource(
    request,
    storagePath,
    request.nextUrl.searchParams.get("download") === "1",
    { streamPdf: false }
  );
}
