import { NextResponse, type NextRequest } from "next/server";

import { createSignedResourceUrl } from "@/lib/services/storage";

// Shared delivery for files in the private `resources` bucket. Callers decide
// who may see a resource; this only turns an authorised storage path into a
// response. Signed URLs are minted per request and never cached, so an
// unpublished resource stops working on the very next request.

function inlineFilename(storagePath: string) {
  const fileName = storagePath.split("/").at(-1) ?? "resource.pdf";
  return encodeURIComponent(fileName);
}

function redirectNoStore(url: string) {
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function streamPdfInline(request: NextRequest, signedUrl: string, storagePath: string) {
  const range = request.headers.get("range");
  const upstream = await fetch(signedUrl, {
    headers: range ? { Range: range } : undefined
  });

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: "Preview unavailable." }, { status: 502 });
  }

  const headers = new Headers({
    "Cache-Control": "private, max-age=300",
    "Content-Disposition": `inline; filename*=UTF-8''${inlineFilename(storagePath)}`,
    "Content-Type": "application/pdf",
    "X-Content-Type-Options": "nosniff"
  });

  for (const name of ["accept-ranges", "content-length", "content-range"]) {
    const value = upstream.headers.get(name);

    if (value) {
      headers.set(name, value);
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers
  });
}

export async function deliverStoredResource(
  request: NextRequest,
  storagePath: string,
  forceDownload: boolean,
  // The portal streams PDFs through the app so the storage URL stays hidden.
  // The public library redirects instead: large public guides should not
  // pass through a server function for every visitor.
  { streamPdf = true }: { streamPdf?: boolean } = {}
) {
  const signedUrl = await createSignedResourceUrl(
    storagePath,
    forceDownload ? 5 * 60 : 15 * 60,
    forceDownload
  );

  if (!signedUrl) {
    return NextResponse.json({ error: "Download unavailable." }, { status: 404 });
  }

  if (!forceDownload && /\.(?:doc|docx|ppt|pptx)$/i.test(storagePath)) {
    const officePreviewUrl = new URL("https://view.officeapps.live.com/op/view.aspx");
    officePreviewUrl.searchParams.set("src", signedUrl);
    return redirectNoStore(officePreviewUrl.toString());
  }

  if (streamPdf && !forceDownload && /\.pdf$/i.test(storagePath)) {
    return streamPdfInline(request, signedUrl, storagePath);
  }

  return redirectNoStore(signedUrl);
}
