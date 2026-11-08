"use client";

import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  LayoutGrid,
  PlayCircle,
  Search,
  Sparkles,
  X,
  type LucideIcon
} from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";

import type { PublicResource, PublicResourceKind } from "@/lib/services/public-resources";
import { cn } from "@/lib/utils";

export type PublicResourceFilter = "all" | "videos" | "documents" | "links";

const PAGE_SIZE = 6;

const FILTER_KIND: Record<Exclude<PublicResourceFilter, "all">, PublicResourceKind> = {
  videos: "video",
  documents: "document",
  links: "link"
};

const FILTERS: Array<{ value: PublicResourceFilter; label: string; icon: LucideIcon }> = [
  { value: "all", label: "All", icon: LayoutGrid },
  { value: "videos", label: "Videos", icon: PlayCircle },
  { value: "documents", label: "Documents", icon: FileText },
  { value: "links", label: "Articles & links", icon: BookOpen }
];

const KIND_META: Record<PublicResourceKind, { icon: LucideIcon; accent: string; panel: string }> = {
  video: {
    icon: PlayCircle,
    accent: "text-[#df5032]",
    panel: "bg-[linear-gradient(145deg,#fff1ec_0%,#fdf7f4_100%)]"
  },
  document: {
    icon: FileText,
    accent: "text-[#117a2e]",
    panel: "bg-[linear-gradient(145deg,#dff5e5_0%,#e7f5fb_100%)]"
  },
  link: {
    icon: BookOpen,
    accent: "text-[#1d4ed8]",
    panel: "bg-[linear-gradient(145deg,#e8f1fd_0%,#f3f8ff_100%)]"
  }
};

function matchesFilter(resource: PublicResource, filter: PublicResourceFilter) {
  return filter === "all" || resource.kind === FILTER_KIND[filter];
}

export function PublicResourceLibrary({
  resources,
  initialFilter = "all"
}: {
  resources: PublicResource[];
  initialFilter?: PublicResourceFilter;
}) {
  const [filter, setFilter] = useState<PublicResourceFilter>(initialFilter);
  const [topic, setTopic] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const toolbarRef = useRef<HTMLDivElement>(null);

  // Staff choose the featured resource in the admin; with none chosen the
  // library simply starts with the toolbar.
  const featured = useMemo(() => resources.find((resource) => resource.featured), [resources]);

  const counts = useMemo(
    () => ({
      all: resources.length,
      videos: resources.filter((resource) => resource.kind === "video").length,
      documents: resources.filter((resource) => resource.kind === "document").length,
      links: resources.filter((resource) => resource.kind === "link").length
    }),
    [resources]
  );

  const topics = useMemo(() => {
    const seen = new Map<string, number>();
    for (const resource of resources) {
      if (!matchesFilter(resource, filter)) continue;
      for (const tag of resource.tags) seen.set(tag, (seen.get(tag) ?? 0) + 1);
    }
    return Array.from(seen.keys()).sort((a, b) => a.localeCompare(b));
  }, [resources, filter]);

  const normalizedQuery = query.trim().toLowerCase();
  const isFiltered = filter !== "all" || Boolean(topic) || Boolean(normalizedQuery);

  // The featured resource always leads the page. It is left out of the grid
  // only on the unfiltered view, so filtering never hides it from results.
  const matching = resources.filter((resource) => {
    if (!isFiltered && resource.id === featured?.id) return false;
    if (!matchesFilter(resource, filter)) return false;
    if (topic && !resource.tags.includes(topic)) return false;
    if (!normalizedQuery) return true;
    return [resource.title, resource.description, resource.formatLabel, resource.tags.join(" ")]
      .join(" ")
      .toLowerCase()
      .includes(normalizedQuery);
  });

  const pageCount = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const firstIndex = (safePage - 1) * PAGE_SIZE;
  const pageItems = matching.slice(firstIndex, firstIndex + PAGE_SIZE);

  const changeFilter = (next: PublicResourceFilter) => {
    setFilter(next);
    setTopic("");
    setPage(1);
    try {
      const url = new URL(window.location.href);
      if (next === "all") url.searchParams.delete("type");
      else url.searchParams.set("type", next);
      window.history.replaceState(null, "", url);
    } catch {
      // Keeping the URL in sync is a convenience only.
    }
  };

  const clearFilters = () => {
    changeFilter("all");
    setQuery("");
  };

  const goToPage = (next: number) => {
    setPage(next);
    toolbarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className="public-band bg-white">
      <div className="site-shell">
        {featured ? <FeaturedResource resource={featured} /> : null}

        {/* ------------------------------------------------------ toolbar */}
        <div
          ref={toolbarRef}
          className={cn(
            "scroll-mt-28 flex flex-col gap-2 rounded-[22px] border border-[rgba(4,15,75,0.08)] bg-white p-2 shadow-[0_12px_32px_rgba(11,24,77,0.05)] lg:flex-row lg:items-center",
            featured && "mt-14"
          )}
        >
          <div
            role="group"
            aria-label="Filter resources by format"
            className="flex gap-1 overflow-x-auto rounded-[16px] bg-[#f3f6f9] p-1"
          >
            {FILTERS.map((option) => {
              const Icon = option.icon;
              const active = filter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => changeFilter(option.value)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2 rounded-[12px] px-3.5 py-2 text-sm font-semibold transition",
                    active
                      ? "bg-white text-[color:var(--navy)] shadow-[0_2px_8px_rgba(11,24,77,0.08)]"
                      : "text-[color:var(--text-muted)] hover:text-[color:var(--navy)]"
                  )}
                >
                  <Icon className={cn("h-4 w-4", active ? "text-[color:var(--green)]" : "")} aria-hidden="true" />
                  {option.label}
                  <span className="text-xs font-medium text-[color:var(--text-soft)]">{counts[option.value]}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row lg:ml-auto">
            {topics.length > 0 ? (
              <label className="relative flex min-h-[42px] items-center sm:w-[200px]">
                <span className="sr-only">Topic</span>
                <select
                  value={topic}
                  onChange={(event) => {
                    setTopic(event.target.value);
                    setPage(1);
                  }}
                  className="h-full min-h-[42px] w-full appearance-none rounded-[14px] border border-[rgba(4,15,75,0.1)] bg-white py-2 pl-3.5 pr-9 text-sm font-medium text-[color:var(--navy)] outline-none transition focus:border-[rgba(24,168,59,0.45)] focus:ring-2 focus:ring-[rgba(24,168,59,0.12)]"
                >
                  <option value="">All topics</option>
                  {topics.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-[color:var(--text-soft)]" aria-hidden="true" />
              </label>
            ) : null}

            <label className="flex min-h-[42px] items-center gap-2.5 rounded-[14px] border border-[rgba(4,15,75,0.1)] bg-white px-3.5 text-sm text-[color:var(--navy)] transition focus-within:border-[rgba(24,168,59,0.45)] focus-within:ring-2 focus-within:ring-[rgba(24,168,59,0.12)] sm:w-[260px]">
              <Search className="h-4 w-4 shrink-0 text-[color:var(--text-soft)]" aria-hidden="true" />
              <span className="sr-only">Search resources</span>
              <input
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Search resources"
                className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[color:var(--text-soft)]"
              />
            </label>
          </div>
        </div>

        {/* ------------------------------------------------------ results */}
        {matching.length > 0 ? (
          <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 px-1 text-sm text-[color:var(--text-soft)]">
              <p aria-live="polite">
                Showing {firstIndex + 1}–{firstIndex + pageItems.length} of {matching.length}{" "}
                {matching.length === 1 ? "resource" : "resources"}
                {topic ? (
                  <>
                    {" "}in <span className="font-semibold text-[color:var(--navy)]">{topic}</span>
                  </>
                ) : null}
              </p>
              {isFiltered ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 font-semibold text-[#117a2e] hover:text-[color:var(--green)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear filters
                </button>
              ) : null}
            </div>

            <div className="mt-4 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {pageItems.map((resource) => (
                <ResourceCard key={resource.id} resource={resource} />
              ))}
            </div>

            {pageCount > 1 ? (
              <nav aria-label="Resource pages" className="mt-10 flex items-center justify-center gap-2">
                <PageButton
                  label="Previous page"
                  disabled={safePage === 1}
                  onClick={() => goToPage(safePage - 1)}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </PageButton>
                {Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => (
                  <PageButton
                    key={number}
                    label={`Page ${number}`}
                    active={number === safePage}
                    onClick={() => goToPage(number)}
                  >
                    {number}
                  </PageButton>
                ))}
                <PageButton
                  label="Next page"
                  disabled={safePage === pageCount}
                  onClick={() => goToPage(safePage + 1)}
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </PageButton>
              </nav>
            ) : null}
          </>
        ) : isFiltered || !featured ? (
          <div className="mt-8 rounded-[28px] border border-dashed border-[rgba(4,15,75,0.14)] bg-[#f8fafc] px-6 py-14 text-center">
            <p className="text-lg font-semibold text-[color:var(--navy)]">
              {isFiltered ? "No resources match yet." : "New resources are on the way."}
            </p>
            {isFiltered ? (
              <>
                <p className="mt-2 text-sm text-[color:var(--text-soft)]">
                  Try another format or topic, or clear your search.
                </p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-[8px] border border-[rgba(24,168,59,0.3)] bg-white px-4 py-2 text-sm font-semibold text-[#117a2e] transition hover:bg-[#eaf8ee]"
                >
                  Show all resources
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function PageButton({
  label,
  active = false,
  disabled = false,
  onClick,
  children
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-current={active ? "page" : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 min-w-10 items-center justify-center rounded-[12px] border px-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40",
        active
          ? "border-[color:var(--navy)] bg-[color:var(--navy)] text-white"
          : "border-[rgba(4,15,75,0.1)] bg-white text-[color:var(--navy)] hover:border-[rgba(4,15,75,0.25)]"
      )}
    >
      {children}
    </button>
  );
}

function FeaturedResource({ resource }: { resource: PublicResource }) {
  const meta = KIND_META[resource.kind];
  const Icon = meta.icon;

  return (
    <div className="grid overflow-hidden rounded-[38px] border border-[rgba(24,168,59,0.16)] bg-[#f4fbf6] shadow-[0_30px_80px_rgba(11,24,77,0.1)] lg:grid-cols-[1.25fr_0.75fr]">
      <div className="flex flex-col p-8 sm:p-10 lg:p-14">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-[#117a2e] shadow-[0_8px_22px_rgba(11,24,77,0.06)]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Featured {resource.kind === "video" ? "video" : resource.kind === "link" ? "article" : "guide"}
          </span>
          <ResourceTags tags={resource.tags} limit={2} />
        </div>

        <h2 className="mt-8 max-w-3xl text-4xl leading-[1.06] text-[color:var(--navy)] md:text-5xl">
          {resource.title}
        </h2>
        {resource.description ? (
          <p className="mt-5 max-w-2xl text-base leading-8 text-[color:var(--text-soft)]">
            {resource.description}
          </p>
        ) : null}

        <div className="mt-9 flex flex-wrap items-center gap-4 border-t border-[rgba(24,168,59,0.16)] pt-7">
          <ResourceActions resource={resource} emphasis />
        </div>
      </div>

      {resource.kind === "video" ? (
        <div className="flex items-center bg-[linear-gradient(145deg,#dff5e5_0%,#e7f5fb_100%)] p-6 sm:p-10">
          <div className="w-full overflow-hidden rounded-[22px] shadow-[0_24px_55px_rgba(11,24,77,0.13)]">
            <VideoMedia resource={resource} />
          </div>
        </div>
      ) : resource.thumbnailUrl ? (
        <div className="relative min-h-[280px] overflow-hidden bg-[#e7f5fb]">
          {/* eslint-disable-next-line @next/next/no-img-element -- staff-uploaded image from Supabase public storage */}
          <img src={resource.thumbnailUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        </div>
      ) : (
        <div className="relative flex min-h-[320px] items-center justify-center overflow-hidden bg-[linear-gradient(145deg,#dff5e5_0%,#e7f5fb_100%)] p-10">
          <div className="absolute -right-10 -top-10 h-44 w-44 rounded-full border-[28px] border-white/45" />
          <div className="absolute -bottom-16 -left-12 h-52 w-52 rounded-full bg-white/35" />
          <div className="relative rotate-[-3deg] rounded-[30px] border border-white/80 bg-white/90 p-9 shadow-[0_24px_55px_rgba(11,24,77,0.13)]">
            <Icon className="h-16 w-16 text-[color:var(--green)]" aria-hidden="true" />
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--green)]">
              {resource.formatLabel}
            </p>
            <p className="mt-2 max-w-[250px] text-2xl font-semibold leading-tight text-[color:var(--navy)]">
              Free to read and share with your school.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function ResourceCard({ resource }: { resource: PublicResource }) {
  const meta = KIND_META[resource.kind];
  const Icon = meta.icon;

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-[24px] border border-[rgba(4,15,75,0.07)] bg-white shadow-[0_16px_38px_rgba(11,24,77,0.06)]">
      {resource.kind === "video" ? (
        <VideoMedia resource={resource} />
      ) : resource.thumbnailUrl ? (
        <div className="aspect-video overflow-hidden bg-[#f1f5f9]">
          {/* eslint-disable-next-line @next/next/no-img-element -- staff-uploaded image from Supabase public storage */}
          <img
            src={resource.thumbnailUrl}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
          />
        </div>
      ) : (
        <div className={cn("relative flex aspect-video items-center justify-center overflow-hidden", meta.panel)}>
          <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full border-[22px] border-white/50" />
          <span
            className={cn(
              "relative flex h-[72px] w-[72px] items-center justify-center rounded-[22px] bg-white shadow-[0_14px_32px_rgba(11,24,77,0.08)] transition duration-300 group-hover:-rotate-3 group-hover:scale-105",
              meta.accent
            )}
          >
            <Icon className="h-8 w-8" aria-hidden="true" />
          </span>
        </div>
      )}

      <div className="flex flex-1 flex-col p-6 sm:p-7">
        <div className="flex items-center justify-between gap-3">
          <span className={cn("text-xs font-semibold uppercase tracking-[0.18em]", meta.accent)}>
            {resource.formatLabel}
          </span>
          <ResourceTags tags={resource.tags} limit={1} />
        </div>
        <h3
          className="mt-4 text-[1.5rem] font-normal leading-[1.15] text-[color:var(--navy)]"
          style={{ fontFamily: "var(--font-rozha-one), Georgia, serif" }}
        >
          {resource.title}
        </h3>
        {resource.description ? (
          <p className="mt-3 line-clamp-3 text-sm leading-7 text-[color:var(--text-soft)]">
            {resource.description}
          </p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center gap-4 pt-6">
          <ResourceActions resource={resource} />
        </div>
      </div>
    </article>
  );
}

function VideoMedia({ resource }: { resource: PublicResource }) {
  const [playing, setPlaying] = useState(false);

  if (resource.videoSrc) {
    return (
      <video
        controls
        playsInline
        preload="metadata"
        poster={resource.thumbnailUrl}
        src={resource.videoSrc}
        className="aspect-video w-full bg-[#0b184d]"
      >
        Your browser cannot play this video. Use the download link instead.
      </video>
    );
  }

  if (!resource.youtubeId) {
    return null;
  }

  if (playing) {
    const params = new URLSearchParams({ autoplay: "1", rel: "0" });
    if (resource.youtubeStart) params.set("start", String(resource.youtubeStart));
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${resource.youtubeId}?${params}`}
        title={resource.title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        className="aspect-video w-full border-0 bg-[#0b184d]"
      />
    );
  }

  // Load YouTube only when asked: a page of iframes is slow and sets cookies.
  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      aria-label={`Play video: ${resource.title}`}
      className="group/video relative block aspect-video w-full overflow-hidden bg-[#0b184d]"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnail (uploaded or YouTube) */}
      <img
        src={resource.thumbnailUrl ?? `https://i.ytimg.com/vi/${resource.youtubeId}/hqdefault.jpg`}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover opacity-90 transition duration-300 group-hover/video:scale-[1.03] group-hover/video:opacity-100"
      />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/95 text-[#df5032] shadow-[0_12px_30px_rgba(0,0,0,0.25)] transition group-hover/video:scale-110">
          <PlayCircle className="h-9 w-9" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

function ResourceTags({ tags, limit }: { tags: string[]; limit: number }) {
  if (tags.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {tags.slice(0, limit).map((tag) => (
        <span
          key={tag}
          className="rounded-full border border-[rgba(4,15,75,0.08)] bg-white/70 px-3 py-1.5 text-xs font-semibold text-[color:var(--text-muted)]"
        >
          {tag}
        </span>
      ))}
    </div>
  );
}

function ResourceActions({ resource, emphasis = false }: { resource: PublicResource; emphasis?: boolean }) {
  const primaryLabel =
    resource.kind === "video"
      ? resource.youtubeId
        ? "Watch on YouTube"
        : "Open video"
      : resource.kind === "link"
        ? "Read article"
        : `Open ${resource.formatLabel === "PDF" ? "PDF" : "document"}`;

  // Uploaded videos already play inline; the download link is the useful action.
  const showPrimary = !(resource.kind === "video" && resource.videoSrc);

  return (
    <>
      {showPrimary ? (
        <a
          href={resource.url}
          target="_blank"
          rel="noreferrer"
          className={
            emphasis
              ? "inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-[8px] bg-[color:var(--green)] px-4 py-[9px] text-[12px] font-semibold text-white shadow-[0_3px_10px_rgba(24,168,59,0.24)] transition hover:-translate-y-0.5 hover:bg-[#148f34]"
              : "inline-flex items-center gap-2 border-b border-[rgba(24,168,59,0.3)] pb-1.5 text-sm font-semibold text-[#117a2e] transition hover:border-[color:var(--green)] hover:text-[color:var(--green)]"
          }
        >
          {primaryLabel}
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </a>
      ) : null}
      {resource.downloadUrl ? (
        <a
          href={resource.downloadUrl}
          className="inline-flex items-center gap-2 border-b border-[rgba(4,15,75,0.15)] pb-1.5 text-sm font-semibold text-[color:var(--text-muted)] transition hover:border-[color:var(--navy)] hover:text-[color:var(--navy)]"
        >
          Download
          <Download className="h-4 w-4" aria-hidden="true" />
        </a>
      ) : null}
    </>
  );
}
