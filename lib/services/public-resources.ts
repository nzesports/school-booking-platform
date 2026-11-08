import { unstable_cache } from "next/cache";

import { PUBLIC_CONTENT_TAG } from "@/lib/services/cache-tags";
import { publicAssetUrl } from "@/lib/services/storage";
import { createAdminClient } from "@/lib/supabase/admin";

export type PublicResourceKind = "video" | "document" | "link";

export type PublicResource = {
  id: string;
  title: string;
  description: string;
  kind: PublicResourceKind;
  /** Short format label, e.g. "PDF", "Word document", "YouTube video". */
  formatLabel: string;
  tags: string[];
  /** Chosen in the admin with "Feature on the Resources page". */
  featured: boolean;
  /** Uploaded thumbnail image, if any. */
  thumbnailUrl?: string;
  /** Where "Open" / "Watch" goes. */
  url: string;
  /** Only for uploaded files. */
  downloadUrl?: string;
  youtubeId?: string;
  youtubeStart?: number;
  /** Uploaded video file, played inline. */
  videoSrc?: string;
};

// Tags that only repeat the format (the library already filters by format) or
// that drive layout are hidden from the topic chips.
const HIDDEN_TAGS = new Set(["featured", "video", "videos", "article", "articles"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm"]);
const DOCUMENT_TYPES = new Set([
  "pdf",
  "document",
  "docx",
  "worksheet",
  "guide",
  "script",
  "slide_deck",
  "pptx",
  "file",
  "image",
  "flyer",
  "poster"
]);

const FILE_FORMAT_LABELS: Record<string, string> = {
  pdf: "PDF",
  doc: "Word document",
  docx: "Word document",
  ppt: "Slide deck",
  pptx: "Slide deck",
  xlsx: "Spreadsheet",
  txt: "Text file",
  png: "Image",
  jpg: "Image",
  jpeg: "Image",
  webp: "Image",
  zip: "Download pack",
  mp4: "Video",
  mov: "Video",
  webm: "Video"
};

const TYPE_FORMAT_LABELS: Record<string, string> = {
  pdf: "PDF",
  document: "Document",
  docx: "Word document",
  worksheet: "Worksheet",
  guide: "Guide",
  script: "Script",
  slide_deck: "Slide deck",
  pptx: "Slide deck",
  image: "Image",
  flyer: "Flyer",
  poster: "Poster",
  file: "Download"
};

/**
 * The single rule for what the public website may show: a published,
 * current resource in the "resource" category with "Show on public website"
 * ticked (the `public` audience). Training and presentation materials are
 * never public. Mirrors the anon RLS policy from migration 0031.
 */
export function isPublicWebsiteResource(record: Record<string, unknown>) {
  const audiences = Array.isArray(record.audiences) ? (record.audiences as string[]) : [];

  return (
    record.category === "resource" &&
    record.is_active === true &&
    record.is_current === true &&
    audiences.includes("public")
  );
}

function fileExtension(path: string) {
  const name = path.split("/").at(-1) ?? "";
  return name.includes(".") ? (name.split(".").at(-1) ?? "").toLowerCase() : "";
}

export function parseYouTubeUrl(value: string | null | undefined) {
  if (!value) return null;

  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\.|^m\./, "");
    let id: string | null = null;

    if (host === "youtu.be") {
      id = url.pathname.slice(1).split("/")[0] || null;
    } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (url.pathname === "/watch") {
        id = url.searchParams.get("v");
      } else {
        const match = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
        id = match?.[1] ?? null;
      }
    }

    if (!id || !/^[\w-]{6,20}$/.test(id)) return null;

    const rawStart = url.searchParams.get("t") ?? url.searchParams.get("start");
    const start = rawStart ? Number.parseInt(rawStart.replace(/s$/, ""), 10) : NaN;

    return { id, start: Number.isFinite(start) && start > 0 ? start : undefined };
  } catch {
    return null;
  }
}

function displayTag(tag: string) {
  return tag
    .trim()
    .split(/\s+/)
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

function mapPublicResource(record: Record<string, unknown>): PublicResource | null {
  const id = record.id as string;
  const type = String(record.resource_type ?? "file");
  const storagePath = (record.storage_path as string | null) ?? null;
  const publicUrl = (record.public_url as string | null) ?? null;
  const youtubeUrl = (record.youtube_url as string | null) ?? null;
  const rawTags = Array.isArray(record.tags) ? (record.tags as string[]) : [];
  const base = {
    id,
    title: String(record.title ?? ""),
    description: (record.description as string | null) ?? "",
    tags: Array.from(
      new Set(rawTags.filter((tag) => !HIDDEN_TAGS.has(tag.trim().toLowerCase())).map(displayTag))
    ),
    featured: record.is_featured === true,
    thumbnailUrl: publicAssetUrl(record.thumbnail_path as string | null) ?? undefined
  };
  const fileUrl = `/resources/file/${encodeURIComponent(id)}`;

  const youtube = parseYouTubeUrl(youtubeUrl) ?? (type === "youtube" ? parseYouTubeUrl(publicUrl) : null);
  if (youtube) {
    return {
      ...base,
      kind: "video",
      formatLabel: "YouTube video",
      url: youtubeUrl ?? publicUrl ?? `https://www.youtube.com/watch?v=${youtube.id}`,
      youtubeId: youtube.id,
      youtubeStart: youtube.start
    };
  }

  if (storagePath) {
    const extension = fileExtension(storagePath);

    if (VIDEO_EXTENSIONS.has(extension)) {
      return {
        ...base,
        kind: "video",
        formatLabel: "Video",
        url: fileUrl,
        downloadUrl: `${fileUrl}?download=1`,
        videoSrc: fileUrl
      };
    }

    return {
      ...base,
      kind: "document",
      formatLabel: FILE_FORMAT_LABELS[extension] ?? TYPE_FORMAT_LABELS[type] ?? "Download",
      url: fileUrl,
      downloadUrl: `${fileUrl}?download=1`
    };
  }

  if (publicUrl) {
    const isDocument = DOCUMENT_TYPES.has(type) || /\.pdf(?:$|\?)/i.test(publicUrl);

    return {
      ...base,
      kind: isDocument ? "document" : "link",
      formatLabel: isDocument
        ? (TYPE_FORMAT_LABELS[type] ?? (/\.pdf(?:$|\?)/i.test(publicUrl) ? "PDF" : "Document"))
        : "Article",
      url: publicUrl
    };
  }

  return null;
}

async function listPublicResourcesUncached(): Promise<PublicResource[] | null> {
  const admin = createAdminClient();

  if (!admin) {
    return null;
  }

  const { data, error } = await admin
    .from("presentation_resources")
    .select("*")
    .eq("category", "resource")
    .eq("is_active", true)
    .eq("is_current", true)
    .contains("audiences", ["public"])
    .order("created_at", { ascending: false });

  // Throw rather than return [] so a failed load is never cached and served
  // as an empty library for the whole revalidate window.
  if (error) {
    throw new Error(`Public resources could not be loaded: ${error.message}`);
  }

  return (data ?? [])
    .filter((record) => isPublicWebsiteResource(record as Record<string, unknown>))
    .map((record) => mapPublicResource(record as Record<string, unknown>))
    .filter((resource): resource is PublicResource => resource !== null);
}

// Every resource save calls updateTag(PUBLIC_CONTENT_TAG), so ticking or
// unticking "Show on public website" appears immediately.
const loadPublicResources = unstable_cache(listPublicResourcesUncached, ["public-resource-library"], {
  revalidate: 300,
  tags: [PUBLIC_CONTENT_TAG]
});

export async function listPublicResources(): Promise<PublicResource[]> {
  try {
    return (await loadPublicResources()) ?? fallbackResources;
  } catch (error) {
    console.error("[public-resources] Falling back to the built-in list", error);
    return fallbackResources;
  }
}

// Only used when the database is unreachable or not configured (e.g. a local
// checkout without Supabase), so the public page never renders empty. These
// match the rows seeded by migration 0024.
const fallbackResources: PublicResource[] = [
  {
    id: "start-an-esports-club-guide",
    title: "The Ultimate Guide: How to Start an Esports Club",
    description:
      "A practical guide for schools covering the foundations of setting up and growing an esports club.",
    kind: "document",
    formatLabel: "PDF",
    tags: ["Schools", "Esports Clubs", "Guide"],
    featured: true,
    url: "https://www.nzesports.org.nz/wp-content/uploads/2025/01/The-Ultimate-Guide-How-To-Start-An-Esports-Club.pdf"
  },
  {
    id: "digital-wellbeing-presentation",
    title: "Digital Wellbeing Presentation — Powered by Berocca",
    description:
      "Watch the NZ Esports presentation on healthier gaming routines, balance and digital wellbeing.",
    kind: "video",
    formatLabel: "YouTube video",
    tags: ["Digital Wellbeing"],
    featured: false,
    url: "https://www.youtube.com/watch?v=O9hyz0tgYic",
    youtubeId: "O9hyz0tgYic"
  },
  {
    id: "brain-overtrain-clip",
    title: "NZ Esports School Presentation: Brain Overtrain Clip",
    description:
      "A short, student-friendly clip about recognising when the brain needs a break from gaming and screen time.",
    kind: "video",
    formatLabel: "YouTube video",
    tags: ["Digital Wellbeing"],
    featured: false,
    url: "https://www.youtube.com/watch?v=K5_uQXgS0tI",
    youtubeId: "K5_uQXgS0tI"
  },
  {
    id: "high-school-league-of-legends-clubs",
    title: "High School League of Legends Clubs — Trailer",
    description:
      "A short look at organised League of Legends clubs and competition in high schools.",
    kind: "video",
    formatLabel: "YouTube video",
    tags: ["Esports Clubs", "Competition"],
    featured: false,
    url: "https://www.youtube.com/watch?v=fSAVS98xURE",
    youtubeId: "fSAVS98xURE"
  },
  {
    id: "advice-for-aspiring-esports-athletes",
    title: "Advice for Aspiring Esports Athletes",
    description:
      "Practical advice for students interested in developing as competitive esports athletes.",
    kind: "video",
    formatLabel: "YouTube video",
    tags: ["Pathways", "Competition"],
    featured: false,
    url: "https://www.youtube.com/watch?v=iFGXGioFp_4&t=2s",
    youtubeId: "iFGXGioFp_4",
    youtubeStart: 2
  },
  {
    id: "how-esports-improves-wellbeing",
    title: "How Esports Improves Your Wellbeing",
    description:
      "Explore how structured esports can support creativity, belonging, confidence, resilience and leadership.",
    kind: "link",
    formatLabel: "Article",
    tags: ["Wellbeing"],
    featured: false,
    url: "https://www.nzesports.org.nz/knowledge-base/how-esports-improves-your-wellbeing/"
  }
];
