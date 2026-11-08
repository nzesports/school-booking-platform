"use client";

import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  Download,
  Eye,
  ExternalLink,
  FileText,
  Globe2,
  Grid2X2,
  ImageIcon,
  LayoutList,
  Link2,
  LockKeyhole,
  LoaderCircle,
  PackageOpen,
  PencilLine,
  Play,
  Plus,
  Presentation,
  Search,
  Sparkles,
  Tags,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { TrainingPackResourcePicker, RemoveFromTrainingPackButton } from "@/components/dashboard/training-pack-resource-picker";
import { BookingDialogShell } from "@/components/site/booking-dialog-shell";
import { Button } from "@/components/ui/button";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { SecondaryTabs } from "@/components/ui/secondary-tabs";
import type { ResourceAudience } from "@/lib/domain/types";
import type {
  ResourceCategory,
  ResourceRecord,
  TrainingPackRecord
} from "@/lib/services/portal";
import { cn, formatDate } from "@/lib/utils";
import { RESOURCE_UPLOAD_MAX_MB, RESOURCE_VIDEO_UPLOAD_MAX_MB, resourceUploadLimitMb } from "@/lib/resource-upload";
import { prepareResourceThumbnailUploadAction, prepareResourceUploadAction } from "@/app/portal/actions";
import { uploadResourceWithProgress } from "@/lib/resource-upload-client";

const PAGE_SIZE = 8;

type ResourceSaveResult = { error?: string; redirectTo?: string };
type ResourceSaveAction = (formData: FormData) => Promise<ResourceSaveResult>;

type ResourceStatus = "published" | "draft" | "archived";
export type ResourceWorkspaceMode = "training" | "materials";
export type MaterialsView = "materials" | "website";
type NewResourceDefaults = {
  category?: ResourceCategory;
  trainingPackId?: string;
  presentationTypeId?: string;
};

const statusMeta: Record<ResourceStatus, { label: string; className: string; dotClassName: string }> = {
  published: {
    label: "Published",
    className: "bg-[#eaf8ee] text-[#117a2e]",
    dotClassName: "bg-[#18a83b]"
  },
  draft: {
    label: "Draft",
    className: "bg-[#fff5df] text-[#9a5a00]",
    dotClassName: "bg-[#e8a13c]"
  },
  archived: {
    label: "Archived",
    className: "bg-[#f1f5f9] text-[#64748b]",
    dotClassName: "bg-[#94a3b8]"
  }
};

const typeMeta: Record<
  string,
  { label: string; chipClassName: string; tileClassName: string; icon: typeof FileText }
> = {
  slide_deck: {
    label: "Presentation",
    chipClassName: "bg-[#d7f2e4] text-[#047857]",
    tileClassName: "bg-[#e8f8f0] text-[#0d9463]",
    icon: Presentation
  },
  presentation: {
    label: "Presentation",
    chipClassName: "bg-[#d7f2e4] text-[#047857]",
    tileClassName: "bg-[#e8f8f0] text-[#0d9463]",
    icon: Presentation
  },
  poster: {
    label: "Poster",
    chipClassName: "bg-[#ede9fe] text-[#6d28d9]",
    tileClassName: "bg-[#f1edfd] text-[#7c3aed]",
    icon: ImageIcon
  },
  flyer: {
    label: "Flyer",
    chipClassName: "bg-[#fff3df] text-[#9a5a00]",
    tileClassName: "bg-[#fff5df] text-[#a45c00]",
    icon: FileText
  },
  guide: {
    label: "Guide",
    chipClassName: "bg-[#dbeafe] text-[#1d4ed8]",
    tileClassName: "bg-[#e8f1fd] text-[#2563eb]",
    icon: FileText
  },
  ppt: {
    label: "Presentation",
    chipClassName: "bg-[#d7f2e4] text-[#047857]",
    tileClassName: "bg-[#e8f8f0] text-[#0d9463]",
    icon: Presentation
  },
  pptx: {
    label: "Presentation",
    chipClassName: "bg-[#d7f2e4] text-[#047857]",
    tileClassName: "bg-[#e8f8f0] text-[#0d9463]",
    icon: Presentation
  },
  script: {
    label: "Script",
    chipClassName: "bg-[#dbeafe] text-[#1d4ed8]",
    tileClassName: "bg-[#e8f1fd] text-[#2563eb]",
    icon: FileText
  },
  pdf: {
    label: "PDF",
    chipClassName: "bg-[#ede9fe] text-[#6d28d9]",
    tileClassName: "bg-[#f1edfd] text-[#7c3aed]",
    icon: FileText
  },
  document: {
    label: "Document",
    chipClassName: "bg-[#e8f1fd] text-[#1d4ed8]",
    tileClassName: "bg-[#e8f1fd] text-[#2563eb]",
    icon: FileText
  },
  docx: {
    label: "Word document",
    chipClassName: "bg-[#e8f1fd] text-[#1d4ed8]",
    tileClassName: "bg-[#e8f1fd] text-[#2563eb]",
    icon: FileText
  },
  youtube: {
    label: "YouTube",
    chipClassName: "bg-[#fdecec] text-[#b3372e]",
    tileClassName: "bg-[#fdecec] text-[#dc2626]",
    icon: Play
  },
  video: {
    label: "Video",
    chipClassName: "bg-[#fdecec] text-[#b3372e]",
    tileClassName: "bg-[#fdecec] text-[#dc2626]",
    icon: Play
  },
  link: {
    label: "Link",
    chipClassName: "bg-[#e8f1fd] text-[#1d4ed8]",
    tileClassName: "bg-[#e8f1fd] text-[#2563eb]",
    icon: ExternalLink
  },
  image: {
    label: "Image",
    chipClassName: "bg-[#f1f5f9] text-[#475569]",
    tileClassName: "bg-[#f1f5f9] text-[#64748b]",
    icon: ImageIcon
  },
  worksheet: {
    label: "Worksheet",
    chipClassName: "bg-[#f1f5f9] text-[#475569]",
    tileClassName: "bg-[#f1f5f9] text-[#64748b]",
    icon: FileText
  },
  file: {
    label: "File",
    chipClassName: "bg-[#f1f5f9] text-[#475569]",
    tileClassName: "bg-[#f1f5f9] text-[#64748b]",
    icon: FileText
  }
};

const audienceLabels: Record<string, string> = {
  public: "Public website",
  ambassador: "Ambassadors",
  school: "Schools",
  staff: "Staff"
};

const audienceOptions: Array<{
  value: ResourceAudience;
  label: string;
  detail: string;
  icon: typeof Globe2;
}> = [
  { value: "ambassador", label: "Ambassadors", detail: "Signed-in ambassador portal", icon: LockKeyhole },
  { value: "school", label: "Schools", detail: "Signed-in school portal", icon: Presentation }
];

const sharingOptions = [
  {
    value: "internal" as const,
    label: "Internal",
    detail: "NZ Esports use only. Do not share with schools.",
    icon: LockKeyhole
  },
  {
    value: "public" as const,
    label: "Public",
    detail: "Approved for ambassadors and staff to share with schools.",
    icon: Globe2
  }
];

function metaForType(type: string) {
  return typeMeta[type] ?? typeMeta.file;
}

function statusOf(resource: ResourceRecord): ResourceStatus {
  if (!resource.isActive) {
    return "draft";
  }

  return resource.isCurrent ? "published" : "archived";
}

function ResourcePlacementNote({ resource, className }: { resource: ResourceRecord; className: string }) {
  if (resource.category === "resource") {
    return resource.audiences.includes("public") ? (
      <p className={cn(className, "text-xs font-semibold text-[#6941c6]")}>
        {resource.isFeatured ? "★ Featured · " : null}
        {statusOf(resource) === "published" ? "On the public website" : "Public website · not live until published"}
        {resource.presentationTitle ? ` · ${resource.presentationTitle}` : null}
      </p>
    ) : (
      <p className={cn(className, "text-xs font-semibold text-[color:var(--text-soft)]")}>
        Portal only · not on the public website
        {resource.presentationTitle ? ` · ${resource.presentationTitle}` : null}
      </p>
    );
  }

  if (resource.presentationTitle) {
    return (
      <p className={cn(className, "text-xs font-semibold text-[#117a2e]")}>
        {resource.category === "training"
          ? "Training pack"
          : resource.category === "presentation_material"
            ? "Presentation materials"
            : "Linked presentation"}
        {" · "}{resource.presentationTitle}
      </p>
    );
  }

  // General training is a valid placement, not a missing link.
  if (resource.category === "training") {
    const packCount = resource.trainingPackIds?.length ?? 0;
    return (
      <p className={cn(className, "text-xs font-semibold text-[color:var(--text-soft)]")}>
        General training
        {packCount > 0 ? ` · Used in ${packCount} training ${packCount === 1 ? "pack" : "packs"}` : null}
      </p>
    );
  }

  if (resource.category === "presentation_material") {
    return (
      <p className={cn(className, "text-xs font-semibold text-[#9a5a00]")}>
        No presentation linked
      </p>
    );
  }

  return null;
}

function VisibilityBadge({ resource }: { resource: ResourceRecord }) {
  // Anything on the public website is Public, even older rows saved as Internal.
  const isPublic = resource.sharingScope === "public" || resource.audiences.includes("public");

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        isPublic ? "bg-[#e8f1fd] text-[#1e4fae]" : "bg-[#f1edfd] text-[#6941c6]"
      )}
    >
      {isPublic ? <Globe2 className="h-3.5 w-3.5" /> : <LockKeyhole className="h-3.5 w-3.5" />}
      {isPublic ? "Public" : "Internal"}
    </span>
  );
}

function attachedFileName(storagePath: string) {
  const encodedName = storagePath.split("/").at(-1) ?? storagePath;

  try {
    return decodeURIComponent(encodedName).replace(/-[0-9a-f]{8}(?=\.[^.]+$)/i, "");
  } catch {
    return encodedName;
  }
}

function formatUpdatedDate(iso?: string) {
  if (!iso) {
    return "—";
  }

  return formatDate(iso);
}

function previewUrlFor(resource: ResourceRecord) {
  if (resource.youtubeUrl) {
    return resource.youtubeUrl;
  }

  if (resource.storagePath) {
    return `/portal/download/${encodeURIComponent(resource.id)}`;
  }

  return resource.externalUrl ?? resource.downloadUrl ?? null;
}

function downloadUrlFor(resource: ResourceRecord) {
  if (!resource.storagePath) {
    return null;
  }

  return `/portal/download/${encodeURIComponent(resource.id)}?download=1`;
}

export function ResourcesWorkspace({
  resources,
  presentations,
  action,
  packs = [],
  createPackAction,
  deletePackAction,
  returnTo,
  mode,
  initialTrainingView = "packs",
  initialTrainingPackId,
  initialMaterialsView = "materials",
  initialEditorOpen = false
}: {
  resources: ResourceRecord[];
  presentations: Array<{ id: string; title: string }>;
  action: ResourceSaveAction;
  packs?: TrainingPackRecord[];
  createPackAction?: (formData: FormData) => void | Promise<void>;
  deletePackAction?: (formData: FormData) => void | Promise<void>;
  returnTo: string;
  mode: ResourceWorkspaceMode;
  initialTrainingView?: "packs" | "general";
  initialTrainingPackId?: string;
  initialMaterialsView?: MaterialsView;
  initialEditorOpen?: boolean;
}) {
  const isTraining = mode === "training";
  const [materialsView, setMaterialsView] = useState<MaterialsView>(initialMaterialsView);
  const isWebsiteView = !isTraining && materialsView === "website";
  const lockedCategory: ResourceCategory = isTraining
    ? "training"
    : isWebsiteView
      ? "resource"
      : "presentation_material";
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [presentationFilter, setPresentationFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | ResourceStatus>("all");
  const [sortBy, setSortBy] = useState<"updated" | "title">("updated");
  const [view, setView] = useState<"list" | "grid">("list");
  const [page, setPage] = useState(1);
  const [editorResource, setEditorResource] = useState<ResourceRecord | null | "new">(
    initialEditorOpen ? "new" : null
  );
  const [newResourceDefaults, setNewResourceDefaults] = useState<NewResourceDefaults>({});
  const [trainingView, setTrainingView] = useState<"packs" | "general">(
    initialTrainingPackId ? "packs" : initialTrainingView
  );
  const [selectedPackId, setSelectedPackId] = useState<string | null>(
    initialTrainingPackId ?? null
  );
  const [packEditorOpen, setPackEditorOpen] = useState(false);
  const [resourcePickerPack, setResourcePickerPack] = useState<TrainingPackRecord | null>(null);
  const [packPendingDeletion, setPackPendingDeletion] =
    useState<TrainingPackRecord | null>(null);
  const router = useRouter();

  const closeEditor = () => {
    setEditorResource(null);

    if (initialEditorOpen) {
      router.replace(returnTo, { scroll: false });
    }
  };

  const scopedResources = useMemo(() => {
    if (!isTraining) return resources.filter((resource) => resource.category === lockedCategory);
    // Shared pack links do not change the resource's original library placement.
    if (trainingView === "general") return resources.filter((resource) => resource.category === "training" && !resource.trainingPackId);
    return resources.filter((resource) => selectedPackId && resource.trainingPackIds?.includes(selectedPackId));
  }, [isTraining, lockedCategory, resources, selectedPackId, trainingView]);

  const stats = useMemo(() => {
    const total = scopedResources.length;
    const published = scopedResources.filter((resource) => statusOf(resource) === "published").length;
    const drafts = scopedResources.filter((resource) => statusOf(resource) === "draft").length;
    const archived = scopedResources.filter((resource) => statusOf(resource) === "archived").length;
    const pct = (count: number) => (total > 0 ? `${((count / total) * 100).toFixed(1)}% of total` : "—");

    return { total, published, drafts, archived, pct };
  }, [scopedResources]);

  const typeOptions = useMemo(
    () => Array.from(new Set(scopedResources.map((resource) => resource.type))).sort(),
    [scopedResources]
  );

  const trainingPacks = useMemo(() => packs.map((pack) => {
    const items = resources.filter((resource) => resource.trainingPackIds?.includes(pack.id));
    return { pack, items, published: items.filter((resource) => statusOf(resource) === "published").length };
  }), [packs, resources]);

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const matches = scopedResources.filter((resource) => {
      const haystack = [
        resource.title,
        resource.description,
        resource.presentationTitle ?? "",
        resource.tags.join(" ")
      ]
        .join(" ")
        .toLowerCase();

      return (
        (!normalizedQuery || haystack.includes(normalizedQuery)) &&
        (typeFilter === "all" || resource.type === typeFilter) &&
        (isTraining || presentationFilter === "all" || resource.presentationTypeId === presentationFilter) &&
        (statusFilter === "all" || statusOf(resource) === statusFilter)
      );
    });

    if (sortBy === "title") {
      return [...matches].sort((a, b) => a.title.localeCompare(b.title));
    }

    return [...matches].sort(
      (a, b) => new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime()
    );
  }, [
    scopedResources,
    isTraining,
    query,
    typeFilter,
    presentationFilter,
    statusFilter,
    sortBy
  ]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageResources = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const resetPage = () => setPage(1);
  const openNewResource = (defaults: NewResourceDefaults = {}) => {
    setNewResourceDefaults(defaults);
    setEditorResource("new");
  };
  const viewTrainingPack = (packId: string) => {
    const isClosing = selectedPackId === packId;
    setTrainingView("packs");
    setSelectedPackId(isClosing ? null : packId);
    setQuery("");
    setTypeFilter("all");
    setStatusFilter("all");
    setPresentationFilter("all");
    setPage(1);
    window.requestAnimationFrame(() => {
      document
        .getElementById(isClosing ? "training-packs" : "training-library-scope")
        ?.scrollIntoView({ block: "start", behavior: isClosing ? "smooth" : "auto" });
    });
  };
  const selectedPack = trainingPacks.find(
    ({ pack }) => pack.id === selectedPackId
  );
  const generalTrainingCount = resources.filter(
    (resource) =>
      resource.category === "training" &&
      !resource.trainingPackId
  ).length;
  const showLibrary = !isTraining || trainingView === "general" || Boolean(selectedPack);
  const editorPackId =
    editorResource === "new"
      ? newResourceDefaults.trainingPackId
      : selectedPackId ?? editorResource?.trainingPackId;
  const editorReturnTo = isTraining
    ? `${returnTo}?view=${editorPackId ? "packs" : trainingView}${
        editorPackId ? `&pack=${encodeURIComponent(editorPackId)}` : ""
      }`
    : isWebsiteView
      ? `${returnTo}?view=website`
      : returnTo;

  return (
    <div className="grid gap-5">
      {isTraining ? (
        <SecondaryTabs
          ariaLabel="Training library sections"
          value={trainingView}
          onChange={(value) => {
            setTrainingView(value);
            setSelectedPackId(null);
            setPresentationFilter("all");
            setQuery("");
            setPage(1);
          }}
          items={[
            {
              value: "packs",
              label: "Presentation packs",
              icon: PackageOpen,
              count: trainingPacks.length
            },
            {
              value: "general",
              label: "General training",
              icon: FileText,
              count: generalTrainingCount
            }
          ]}
        />
      ) : (
        <SecondaryTabs
          ariaLabel="Materials library sections"
          value={materialsView}
          onChange={(value) => {
            setMaterialsView(value);
            setPresentationFilter("all");
            setTypeFilter("all");
            setStatusFilter("all");
            setQuery("");
            setPage(1);
          }}
          items={[
            {
              value: "materials",
              label: "Presentation materials",
              icon: Presentation,
              count: resources.filter((resource) => resource.category === "presentation_material").length
            },
            {
              value: "website",
              label: "Public website",
              icon: Globe2,
              count: resources.filter((resource) => resource.category === "resource").length
            }
          ]}
        />
      )}

      {/* -------------------------------------------- ambassador training packs */}
      {isTraining && trainingView === "packs" ? <section id="training-packs" className="scroll-mt-6 rounded-[26px] border border-[#cce8d3] bg-white/92 p-5 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#dff3e4] text-[#117a2e]">
              <PackageOpen className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-[#117a2e]">
                Ambassador training
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-[color:var(--navy)]">
                Build presentation packs
              </h2>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-full bg-white px-3.5 py-2 text-sm font-semibold text-[#117a2e] shadow-sm">
              {trainingPacks.filter((pack) => pack.published > 0).length}/{trainingPacks.length} packs published
            </span>
            {createPackAction ? (
              <Button
                type="button"
                onClick={() => setPackEditorOpen(true)}
                className="shadow-none"
              >
                <Plus className="h-4 w-4" /> Add pack
              </Button>
            ) : null}
          </div>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {trainingPacks.map(({ pack, items, published }) => (
            <article
              key={pack.id}
              className={cn(
                "flex min-h-[168px] flex-col rounded-[20px] border bg-white p-4 transition",
                selectedPackId === pack.id
                  ? "border-[#18a83b] shadow-[0_12px_30px_rgba(17,122,46,0.1)]"
                  : "border-[color:var(--border-soft)] hover:border-[#bfe6d2]"
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#eaf8ee] text-[#117a2e]">
                  <Presentation className="h-4.5 w-4.5" />
                </span>
                <div className="flex items-center gap-2">
                  {deletePackAction ? (
                    <Button
                      type="button"
                      variant="danger"
                      disabled={items.length > 0}
                      title={
                        items.length > 0
                          ? "Delete the resources in this pack before deleting the pack."
                          : `Delete the ${pack.title} training pack`
                      }
                      aria-label={`Delete ${pack.title} training pack`}
                      aria-haspopup="dialog"
                      onClick={() => setPackPendingDeletion(pack)}
                      className="border-[#f4b7b3] bg-[#fff7f6] text-[#c93b32] shadow-none hover:border-[#e88f88] hover:bg-[#fff0ee]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                  <span className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-semibold",
                    published > 0 ? "bg-[#eaf8ee] text-[#117a2e]" : "bg-[#f1f5f2] text-[#64748b]"
                  )}>
                    {published > 0 ? `${published} published` : "Empty pack"}
                  </span>
                </div>
              </div>
              <h3 className="mt-3 font-semibold text-[color:var(--navy)]">{pack.title}</h3>
              <p className="mt-1 text-sm text-[color:var(--text-soft)]">
                {items.length} {items.length === 1 ? "resource" : "resources"} in this training pack
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                <Button
                  type="button"
                  onClick={() => setResourcePickerPack(pack)}
                  className="shadow-none"
                >
                  <Plus className="h-3.5 w-3.5" /> Add to pack
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => viewTrainingPack(pack.id)}
                  aria-pressed={selectedPackId === pack.id}
                  className="border-[#bfe6d2] text-[#117a2e] shadow-none hover:bg-[#f0fbf5]"
                >
                  {selectedPackId === pack.id ? "Close pack" : "Open pack"}
                </Button>
              </div>
            </article>
          ))}
        </div>
      </section> : null}

      {showLibrary ? (
        <section
          className={cn(
            "grid scroll-mt-6 gap-0 overflow-hidden rounded-[26px] border bg-white/92 shadow-[0_14px_36px_rgba(11,24,77,0.05)]",
            isTraining ? "border-[#cce8d3]" : "border-[#d8c8f4]"
          )}
        >
      {isTraining ? (
        <div
          id="training-library-scope"
          className={cn(
            "scroll-mt-6 flex flex-wrap items-center justify-between gap-4 border border-[#cce8d3] bg-[#f4fbf6] p-5",
            "rounded-none border-x-0 border-t-0 px-5 py-4 md:px-6"
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-white text-[#117a2e] shadow-sm">
              {selectedPack ? <Presentation className="h-4.5 w-4.5" /> : <FileText className="h-4.5 w-4.5" />}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#117a2e]">
                {selectedPack ? "Selected presentation pack" : "General training"}
              </p>
              <h2 className="mt-1 text-xl font-semibold tracking-[-0.025em] text-[color:var(--navy)]">
                {selectedPack?.pack.title ?? "General training resources"}
              </h2>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedPack ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => viewTrainingPack(selectedPack.pack.id)}
                className="border-[#bfe6d2] bg-white text-[#117a2e] hover:bg-[#eaf8ee]"
              >
                <X className="h-4 w-4" />
                Close pack
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              onClick={() => selectedPack ? setResourcePickerPack(selectedPack.pack) : openNewResource({ category: "training" })}
              className="border-[#bfe6d2] bg-white text-[#117a2e] hover:bg-[#eaf8ee]"
            >
              <Plus className="h-4 w-4" />
              {selectedPack ? "Add to this pack" : "Add general resource"}
            </Button>
          </div>
        </div>
      ) : isWebsiteView ? (
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#d8c8f4] bg-[#f8f5ff] px-5 py-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-white text-[#6941c6] shadow-sm">
              <Globe2 className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6941c6]">
                Public website
              </p>
              <h2 className="mt-1 text-xl font-semibold tracking-[-0.025em] text-[color:var(--navy)]">
                Resources page library
              </h2>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => openNewResource({ category: "resource" })}
            className="border-[#d8c8f4] bg-white text-[#6941c6] hover:bg-[#f1edfd]"
          >
            <Plus className="h-4 w-4" />
            Add website resource
          </Button>
        </div>
      ) : null}

      <div className="grid gap-5 p-5 md:p-6">
      {/* ------------------------------------------------ stat tiles */}
      <div className={cn(
        "grid grid-cols-2 gap-4 xl:grid-cols-4",
        "gap-0 overflow-hidden rounded-[20px] border border-[color:var(--border-soft)] bg-white"
      )}>
        <StatTile
          icon={<FileText className="h-5 w-5" />}
          iconClassName="bg-[#e8f1fd] text-[#2563eb]"
          label="Total resources"
          value={String(stats.total)}
          hint="All time"
          connected
        />
        <StatTile
          icon={<CircleCheck className="h-5 w-5" />}
          iconClassName="bg-[#eaf8ee] text-[#117a2e]"
          label="Published"
          value={String(stats.published)}
          hint={stats.pct(stats.published)}
          connected
        />
        <StatTile
          icon={<PencilLine className="h-5 w-5" />}
          iconClassName="bg-[#fff5df] text-[#b7791f]"
          label="Drafts"
          value={String(stats.drafts)}
          hint={stats.pct(stats.drafts)}
          connected
        />
        <StatTile
          icon={<Clock3 className="h-5 w-5" />}
          iconClassName="bg-[#fdecec] text-[#b3372e]"
          label="Archived"
          value={String(stats.archived)}
          hint={stats.pct(stats.archived)}
          connected
        />
      </div>

      {/* ------------------------------------------------ toolbar */}
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-h-[36px] min-w-[240px] flex-1 items-center gap-2.5 rounded-[8px] border border-[color:var(--border-soft)] bg-white px-3 text-[12px] text-[color:var(--navy)]">
          <Search className="h-4 w-4 text-[color:var(--text-soft)]" />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              resetPage();
            }}
            placeholder="Search resources by title, description, or tags..."
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[color:var(--text-soft)]"
          />
        </label>

        {!isTraining ? (
          <ToolbarSelect
            label="Presentation"
            value={presentationFilter}
            onChange={(value) => {
              setPresentationFilter(value);
              resetPage();
            }}
            options={[
              { value: "all", label: "All presentations" },
              ...presentations.map((presentation) => ({
                value: presentation.id,
                label: presentation.title
              }))
            ]}
          />
        ) : null}
        <ToolbarSelect
          label="Type"
          value={typeFilter}
          onChange={(value) => {
            setTypeFilter(value);
            resetPage();
          }}
          options={[
            { value: "all", label: "All types" },
            ...typeOptions.map((type) => ({ value: type, label: metaForType(type).label }))
          ]}
        />
        <ToolbarSelect
          label="Status"
          value={statusFilter}
          onChange={(value) => {
            setStatusFilter(value as "all" | ResourceStatus);
            resetPage();
          }}
          options={[
            { value: "all", label: "All statuses" },
            { value: "published", label: "Published" },
            { value: "draft", label: "Draft" },
            { value: "archived", label: "Archived" }
          ]}
        />
        <ToolbarSelect
          label="Sort by"
          value={sortBy}
          onChange={(value) => setSortBy(value as "updated" | "title")}
          options={[
            { value: "updated", label: "Last updated" },
            { value: "title", label: "Title A–Z" }
          ]}
        />

        <div className="flex overflow-hidden rounded-[14px] border border-[color:var(--border-soft)] bg-white">
          <button
            type="button"
            aria-label="List view"
            onClick={() => setView("list")}
            className={cn(
              "flex h-[46px] w-12 items-center justify-center transition",
              view === "list" ? "bg-[#eaf8ee] text-[#117a2e]" : "text-[color:var(--text-soft)]"
            )}
          >
            <LayoutList className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Grid view"
            onClick={() => setView("grid")}
            className={cn(
              "flex h-[46px] w-12 items-center justify-center border-l border-[color:var(--border-soft)] transition",
              view === "grid" ? "bg-[#eaf8ee] text-[#117a2e]" : "text-[color:var(--text-soft)]"
            )}
          >
            <Grid2X2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* ------------------------------------------------ list / grid */}
      {view === "list" ? (
        <div className="overflow-hidden rounded-[24px] border border-[color:var(--border-soft)] bg-white/92">
          <div className="hidden grid-cols-[minmax(0,2.4fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,130px)] gap-4 border-b border-[color:var(--border-soft)] bg-[#f6f9fd] px-5 py-3 lg:grid">
            {["Resource", "Audience", "Type", "Status", "Last updated", "Actions"].map((label) => (
              <p
                key={label}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--text-soft)]"
              >
                {label}
              </p>
            ))}
          </div>

          {pageResources.map((resource, index) => {
            const meta = metaForType(resource.type);
            const status = statusMeta[statusOf(resource)];
            const Icon = meta.icon;

            return (
              <div
                key={resource.id}
                className={cn(
                  "grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,2.4fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,130px)] lg:items-center",
                  index > 0 && "border-t border-[color:var(--border-soft)]"
                )}
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <div
                    className={cn(
                      "flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]",
                      meta.tileClassName
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-[color:var(--navy)]">{resource.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-sm leading-5 text-[color:var(--text-soft)]">
                      {resource.description || "No description added yet."}
                    </p>
                    <ResourcePlacementNote resource={resource} className="mt-1" />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <VisibilityBadge resource={resource} />
                  {resource.audiences.filter((entry) => entry !== "staff").map((entry) => (
                    <span
                      key={entry}
                      className="rounded-full bg-[#eef2f8] px-2.5 py-1 text-xs font-semibold text-[color:var(--navy)]"
                    >
                      {audienceLabels[entry] ?? entry}
                    </span>
                  ))}
                </div>

                <div>
                  <span
                    className={cn(
                      "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold",
                      meta.chipClassName
                    )}
                  >
                    {meta.label}
                  </span>
                </div>

                <div>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
                      status.className
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", status.dotClassName)} />
                    {status.label}
                  </span>
                </div>

                <div className="text-sm text-[color:var(--navy)]">
                  <p>{formatUpdatedDate(resource.updatedAt)}</p>
                  {resource.createdByName ? (
                    <p className="text-xs text-[color:var(--text-soft)]">
                      by {resource.createdByName.split(" ")[0]}
                    </p>
                  ) : null}
                </div>

                <ResourceActions
                  resource={resource}
                  onEdit={() => setEditorResource(resource)}
                  packId={isTraining && trainingView === "packs" ? selectedPackId ?? undefined : undefined}
                />
              </div>
            );
          })}

          {pageResources.length === 0 ? (
            <p className="px-5 py-10 text-sm text-[color:var(--text-soft)]">
              No resources match those filters yet.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--border-soft)] bg-[#f6f9fd] px-5 py-3">
            <p className="text-sm text-[color:var(--text-soft)]">
              Showing {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1} to{" "}
              {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} resource
              {filtered.length === 1 ? "" : "s"}
            </p>
            <div className="flex items-center gap-1.5">
              <PageButton
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
                ariaLabel="Previous page"
              >
                <ChevronLeft className="h-4 w-4" />
              </PageButton>
              {Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => (
                <PageButton
                  key={pageNumber}
                  active={pageNumber === safePage}
                  onClick={() => setPage(pageNumber)}
                  ariaLabel={`Page ${pageNumber}`}
                >
                  {pageNumber}
                </PageButton>
              ))}
              <PageButton
                disabled={safePage >= pageCount}
                onClick={() => setPage(safePage + 1)}
                ariaLabel="Next page"
              >
                <ChevronRight className="h-4 w-4" />
              </PageButton>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {pageResources.map((resource) => {
            const meta = metaForType(resource.type);
            const status = statusMeta[statusOf(resource)];
            const Icon = meta.icon;

            return (
              <article
                key={resource.id}
                className="flex h-full flex-col rounded-[22px] border border-[color:var(--border-soft)] bg-white/92 p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={cn(
                      "flex h-11 w-11 items-center justify-center rounded-[12px]",
                      meta.tileClassName
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
                      status.className
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", status.dotClassName)} />
                    {status.label}
                  </span>
                </div>
                <p className="mt-3 font-semibold text-[color:var(--navy)]">{resource.title}</p>
                <p className="mt-1 line-clamp-2 text-sm leading-6 text-[color:var(--text-soft)]">
                  {resource.description || "No description added yet."}
                </p>
                <ResourcePlacementNote resource={resource} className="mt-2" />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", meta.chipClassName)}>
                    {meta.label}
                  </span>
                  <VisibilityBadge resource={resource} />
                  {resource.audiences.filter((entry) => entry !== "staff").map((entry) => (
                    <span
                      key={entry}
                      className="rounded-full bg-[#eef2f8] px-2.5 py-1 text-xs font-semibold text-[color:var(--navy)]"
                    >
                      {audienceLabels[entry] ?? entry}
                    </span>
                  ))}
                </div>
                <div className="mt-auto flex items-center justify-between gap-3 pt-4">
                  <span className="text-xs text-[color:var(--text-soft)]">
                    {formatUpdatedDate(resource.updatedAt)}
                  </span>
                  <ResourceActions
                    resource={resource}
                    onEdit={() => setEditorResource(resource)}
                  packId={isTraining && trainingView === "packs" ? selectedPackId ?? undefined : undefined}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}

      </div>
      </section>
      ) : null}

      {/* ------------------------------------------------ editor dialog */}
      {editorResource !== null ? (
        <ResourceEditorDialog
          resource={editorResource === "new" ? null : editorResource}
          defaultTrainingPackId={
            editorResource === "new" ? newResourceDefaults.trainingPackId : undefined
          }
          defaultPresentationTypeId={
            editorResource === "new" ? newResourceDefaults.presentationTypeId : undefined
          }
          packs={packs}
          presentations={presentations}
          action={action}
          returnTo={editorReturnTo}
          lockedCategory={editorResource !== "new" && editorResource ? editorResource.category : lockedCategory}
          onClose={closeEditor}
        />
      ) : null}
      {resourcePickerPack ? (
        <TrainingPackResourcePicker
          pack={resourcePickerPack}
          resources={resources}
          onClose={() => setResourcePickerPack(null)}
          onAdded={() => {
            setTrainingView("packs");
            setSelectedPackId(resourcePickerPack.id);
            setQuery("");
            setTypeFilter("all");
            setStatusFilter("all");
            setPresentationFilter("all");
            setPage(1);
          }}
          onUpload={() => {
            openNewResource({ category: "training", trainingPackId: resourcePickerPack.id, presentationTypeId: resourcePickerPack.presentationTypeId });
            setResourcePickerPack(null);
          }}
        />
      ) : null}
      {packEditorOpen && createPackAction ? (
        <TrainingPackEditorDialog
          action={createPackAction}
          presentations={presentations}
          returnTo={returnTo}
          onClose={() => setPackEditorOpen(false)}
        />
      ) : null}
      {packPendingDeletion && deletePackAction ? (
        <DeleteTrainingPackDialog
          pack={packPendingDeletion}
          action={deletePackAction}
          returnTo={returnTo}
          onClose={() => setPackPendingDeletion(null)}
        />
      ) : null}
    </div>
  );
}

function DeleteTrainingPackDialog({
  pack,
  action,
  returnTo,
  onClose
}: {
  pack: TrainingPackRecord;
  action: (formData: FormData) => void | Promise<void>;
  returnTo: string;
  onClose: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const isConfirmed = confirmation.trim().toLowerCase() === "delete";

  return createPortal(
    <BookingDialogShell
      kicker="Confirm deletion"
      title="Delete training pack?"
      onClose={onClose}
      maxWidthClassName="max-w-[560px]"
      overlayClassName="z-[90]"
      compact
    >
      <form
        action={action}
        className="mt-6 grid gap-5"
        onSubmit={(event) => {
          if (!isConfirmed) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="packId" value={pack.id} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <label className="grid gap-2 text-sm font-semibold text-[color:var(--navy)]">
          <span>
            Type <strong>delete</strong> to permanently remove this training pack; its linked presentation will remain unchanged.
          </span>
          <input
            name="confirmDelete"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off"
            autoFocus
            placeholder="delete"
            className="min-h-[36px] w-full rounded-[8px] border border-[color:var(--border-soft)] bg-white px-3 py-[9px] text-[12px] text-[color:var(--text-dark)] outline-none transition focus:border-[#d66a62] focus:ring-2 focus:ring-[rgba(201,59,50,0.1)]"
          />
        </label>
        <div className="flex items-center justify-end gap-3 border-t border-[color:var(--border-soft)] pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Keep pack
          </Button>
          <Button type="submit" variant="danger" disabled={!isConfirmed}>
            <Trash2 className="h-4 w-4" /> Delete pack
          </Button>
        </div>
      </form>
    </BookingDialogShell>,
    document.body
  );
}

function TrainingPackEditorDialog({
  action,
  presentations,
  returnTo,
  onClose
}: {
  action: (formData: FormData) => void | Promise<void>;
  presentations: Array<{ id: string; title: string }>;
  returnTo: string;
  onClose: () => void;
}) {
  const inputClassName =
    "min-h-[36px] w-full rounded-[8px] border border-[color:var(--border-soft)] bg-white px-3 py-[9px] text-[12px] text-[color:var(--text-dark)] outline-none transition focus:border-[color:rgba(24,168,59,0.34)] focus:ring-2 focus:ring-[rgba(24,168,59,0.1)]";

  return createPortal(
    <BookingDialogShell
      kicker="Ambassador training"
      title="Add a presentation pack"
      onClose={onClose}
      maxWidthClassName="max-w-[560px]"
      overlayClassName="z-[85]"
    >
      <form action={action} className="mt-6 grid gap-5">
        <input type="hidden" name="returnTo" value={returnTo} />
        <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
          Pack name *
          <input
            name="title"
            required
            minLength={2}
            autoFocus
            placeholder="e.g. Tournament organiser training"
            className={inputClassName}
          />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
          <span className="flex items-center gap-2">
            Linked presentation
            <InfoTooltip label="Linked presentation">
              Optional. Linking a presentation automatically associates new pack resources with it.
            </InfoTooltip>
          </span>
          <select name="presentationTypeId" defaultValue="" className={inputClassName}>
            <option value="">No linked presentation</option>
            {presentations.map((presentation) => (
              <option key={presentation.id} value={presentation.id}>
                {presentation.title}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center justify-end gap-3 border-t border-[color:var(--border-soft)] pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">
            <Plus className="h-4 w-4" /> Add pack
          </Button>
        </div>
      </form>
    </BookingDialogShell>,
    document.body
  );
}

function ResourceActions({
  resource,
  onEdit,
  packId
}: {
  resource: ResourceRecord;
  onEdit: () => void;
  packId?: string;
}) {
  const previewUrl = previewUrlFor(resource);
  const downloadUrl = downloadUrlFor(resource);
  const actionClassName =
    "flex h-9 w-9 items-center justify-center rounded-[10px] border border-[color:var(--border-soft)] bg-white text-[color:var(--text-soft)] transition hover:border-[rgba(4,15,75,0.24)] hover:text-[color:var(--navy)]";

  return (
    <div className="flex items-center gap-1.5">
      {packId ? <RemoveFromTrainingPackButton packId={packId} resource={resource} /> : null}
      <button
        type="button"
        title="Edit resource"
        aria-label={`Edit ${resource.title}`}
        onClick={onEdit}
        className={cn(actionClassName, "text-[color:var(--navy)]")}
      >
        <PencilLine className="h-4 w-4" />
      </button>
      {previewUrl ? (
        <a
          href={previewUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Preview resource"
          aria-label={`Preview ${resource.title}`}
          className={actionClassName}
        >
          <Eye className="h-4 w-4" />
        </a>
      ) : null}
      {downloadUrl ? (
        <a
          href={downloadUrl}
          title="Download resource"
          aria-label={`Download ${resource.title}`}
          className={actionClassName}
        >
          <Download className="h-4 w-4" />
        </a>
      ) : null}
    </div>
  );
}

function ResourceEditorDialog({
  resource,
  defaultTrainingPackId,
  defaultPresentationTypeId,
  packs,
  presentations,
  action,
  returnTo,
  lockedCategory,
  onClose
}: {
  resource: ResourceRecord | null;
  defaultTrainingPackId?: string;
  defaultPresentationTypeId?: string;
  packs: TrainingPackRecord[];
  presentations: Array<{ id: string; title: string }>;
  action: ResourceSaveAction;
  returnTo: string;
  lockedCategory: ResourceCategory;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const submitting = useRef(false);
  const uploadedFile = useRef<{ file: File; path: string } | null>(null);
  const uploadedThumbnail = useRef<{ file: File; path: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);
  const [removeThumbnail, setRemoveThumbnail] = useState(false);
  const [thumbnailPreview, setThumbnailPreview] = useState<string | null>(null);
  const [isFeatured, setIsFeatured] = useState(Boolean(resource?.isFeatured));
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [progressLabel, setProgressLabel] = useState("Saving resource…");
  const category = lockedCategory;
  const isWebsiteResource = category === "resource";
  const selectableInitialAudiences = (resource?.audiences ?? (isWebsiteResource ? ["public"] : ["ambassador"])).filter(
    (audience) =>
      (audience !== "public" || isWebsiteResource) &&
      audience !== "staff" &&
      (resource?.sharingScope === "public" || isWebsiteResource || audience !== "school")
  );
  const [resourceType, setResourceType] = useState(
    resource?.type ?? (lockedCategory === "presentation_material" ? "presentation" : "pdf")
  );
  const [presentationTypeId, setPresentationTypeId] = useState(
    resource?.presentationTypeId ?? defaultPresentationTypeId ?? ""
  );
  const [trainingPackId, setTrainingPackId] = useState(
    resource?.trainingPackId ?? defaultTrainingPackId ?? ""
  );
  const [audiences, setAudiences] = useState<ResourceAudience[]>(
    selectableInitialAudiences.length > 0 ? selectableInitialAudiences : ["ambassador"]
  );
  const [sharingScope, setSharingScope] = useState<"internal" | "public">(
    // Anything on the public website is Public by definition, including older
    // rows saved before the two settings were kept in step.
    isWebsiteResource && (!resource || resource.audiences.includes("public"))
      ? "public"
      : (resource?.sharingScope ?? "internal")
  );
  const showOnWebsite = isWebsiteResource && audiences.includes("public");

  // Closing or reloading the tab mid-upload would silently lose the file.
  useEffect(() => {
    if (!pending) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  useEffect(() => {
    return () => {
      if (thumbnailPreview) URL.revokeObjectURL(thumbnailPreview);
    };
  }, [thumbnailPreview]);
  const [resourceStatus, setResourceStatus] = useState<ResourceStatus>(
    resource ? statusOf(resource) : "published"
  );
  const selectedTrainingPack = packs.find((pack) => pack.id === trainingPackId);
  const isTrainingResource = category === "training";
  const requiresPresentation = category === "presentation_material";
  const inputClassName =
    "min-h-[36px] w-full rounded-[8px] border border-[color:var(--border-soft)] bg-white px-3 py-[9px] text-[12px] text-[color:var(--text-dark)] outline-none transition focus:border-[color:rgba(24,168,59,0.34)] focus:ring-2 focus:ring-[rgba(24,168,59,0.1)]";

  // Portalled to <body> so glassy card ancestors (backdrop-filter) can't trap
  // the fixed overlay inside their own bounds.
  return createPortal(
    <BookingDialogShell
      kicker={resource ? "Edit resource" : isTrainingResource ? "Add internal training" : isWebsiteResource ? "Public website" : "New resource"}
      title={
        resource
          ? resource.title
          : isTrainingResource && selectedTrainingPack
            ? `Add to ${selectedTrainingPack.title}`
            : isWebsiteResource
              ? "Add a website resource"
              : "Add a resource"
      }
      onClose={() => {
        if (submitting.current) return;
        onClose();
      }}
      // A stray click outside must never discard a half-filled form or upload.
      closeOnOverlayClick={false}
      maxWidthClassName="max-w-[1120px]"
      overlayClassName="z-[80]"
    >
      <form
        className="mt-7 grid gap-5"
        aria-busy={pending}
        onSubmit={(event) => {
          event.preventDefault();
          if (submitting.current) return;
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const formData = new FormData(event.currentTarget);
          if (submitter instanceof HTMLButtonElement && submitter.name) {
            formData.set(submitter.name, submitter.value);
          }
          const deleting = formData.get("intent") === "delete";
          const file = formData.get("file");
          const thumbnail = formData.get("thumbnail");
          if (!deleting && file instanceof File && file.size > resourceUploadLimitMb(file.name) * 1024 * 1024) {
            setSaveError(`This file is larger than ${resourceUploadLimitMb(file.name)} MB. Choose a smaller file and try again.`);
            return;
          }
          setSaveError(null);
          setUploadPercent(null);
          setProgressLabel(deleting ? "Deleting resource…" : file instanceof File && file.size > 0 ? "Uploading and saving…" : "Saving resource…");
          submitting.current = true;
          startTransition(async () => {
            try {
              if (!deleting && file instanceof File && file.size > 0) {
                if (uploadedFile.current?.file !== file) {
                  const prepared = await prepareResourceUploadAction({ name: file.name, size: file.size });
                  if (!prepared.upload) {
                    setSaveError(prepared.error || "Could not start the upload. Please try again.");
                    return;
                  }
                  const { path, signedUrl, contentType } = prepared.upload;
                  setUploadPercent(0);
                  setProgressLabel("Uploading file…");
                  try {
                    await uploadResourceWithProgress(signedUrl, file, contentType, (percent) => {
                      setUploadPercent(percent);
                      if (percent === 100) setProgressLabel("Upload transferred, waiting for storage…");
                    });
                  } catch (error) {
                    setSaveError(`Upload failed: ${error instanceof Error ? error.message : "Please retry."} Your entries are still here.`);
                    return;
                  }
                  uploadedFile.current = { file, path };
                }
                formData.set("uploadedStoragePath", uploadedFile.current.path);
              }
              if (!deleting && thumbnail instanceof File && thumbnail.size > 0) {
                if (uploadedThumbnail.current?.file !== thumbnail) {
                  setProgressLabel("Uploading thumbnail…");
                  const prepared = await prepareResourceThumbnailUploadAction({ name: thumbnail.name, size: thumbnail.size });
                  if (!prepared.upload) {
                    setSaveError(prepared.error || "Could not start the thumbnail upload. Please try again.");
                    return;
                  }
                  try {
                    await uploadResourceWithProgress(prepared.upload.signedUrl, thumbnail, prepared.upload.contentType, () => undefined);
                  } catch (error) {
                    setSaveError(`Thumbnail upload failed: ${error instanceof Error ? error.message : "Please retry."} Your entries are still here.`);
                    return;
                  }
                  uploadedThumbnail.current = { file: thumbnail, path: prepared.upload.path };
                }
                formData.set("uploadedThumbnailPath", uploadedThumbnail.current.path);
              }
              // Only metadata goes through the app server; file bytes go directly to storage.
              formData.delete("file");
              formData.delete("thumbnail");
              setProgressLabel(deleting ? "Deleting resource…" : "Saving resource…");
              const result = await action(formData);
              if (result.error) {
                setSaveError(result.error);
              } else if (result.redirectTo) {
                onClose();
                router.push(result.redirectTo);
              }
            } catch {
              setSaveError("The request could not be completed. Your entries and selected file are still here. Check your connection and try again. If your session has expired, sign in again in another tab first.");
            } finally {
              submitting.current = false;
            }
          });
        }}
      >
        <fieldset disabled={pending} className="grid min-w-0 gap-5">
        {resource?.id ? <input type="hidden" name="id" value={resource.id} /> : null}
        <input type="hidden" name="returnTo" value={returnTo} />
        <input type="hidden" name="category" value={category} />
        <input type="hidden" name="removeAttachment" value={removeAttachment ? "on" : ""} />
        {isWebsiteResource ? (
          <>
            <input type="hidden" name="removeThumbnail" value={removeThumbnail ? "on" : ""} />
            <input type="hidden" name="isFeatured" value={isFeatured ? "on" : ""} />
          </>
        ) : null}
        <input type="hidden" name="sharingScope" value={sharingScope} />
        <input type="hidden" name="isCurrent" value={resourceStatus === "archived" ? "" : "on"} />
        <input type="hidden" name="isActive" value={resourceStatus === "draft" ? "" : "on"} />

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[color:var(--border-soft)] bg-[#f8fafc] px-4 py-3">
          <p className="text-sm font-medium text-[color:var(--text-soft)]">
            {resource ? "Editing resource" : "New resource"}
          </p>
          <span className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
            statusMeta[resourceStatus].className
          )}>
            <span className={cn("h-1.5 w-1.5 rounded-full", statusMeta[resourceStatus].dotClassName)} />
            {statusMeta[resourceStatus].label}
          </span>
        </div>

        {resource?.trainingPackIds?.length ? <p className="text-sm text-[color:var(--text-soft)]">This resource is used in {resource.trainingPackIds.length} training {resource.trainingPackIds.length === 1 ? "pack" : "packs"}. Edits and draft status apply everywhere it is used. The Training pack field below only sets where it lives in the library; it does not add or remove pack links.</p> : null}
        <EditorSection icon={FileText} title="Resource details" subtitle="Name the resource clearly so it is easy to find later.">
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
              Title *
              <input name="title" required defaultValue={resource?.title ?? ""} className={inputClassName} />
            </label>
            <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
              Description
              <textarea
                name="description"
                defaultValue={resource?.description ?? ""}
                className={cn(inputClassName, "min-h-[88px] leading-6")}
              />
            </label>
          </div>
        </EditorSection>

        <div className="grid gap-5 lg:grid-cols-2">
          <EditorSection icon={PackageOpen} title="Library placement" subtitle="Choose where this item belongs and who can access it.">
            <div className="grid gap-4">
              {isWebsiteResource ? (
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-[15px] border px-3.5 py-3 transition",
                    showOnWebsite
                      ? "border-[#c4b0f0] bg-[#f8f5ff]"
                      : "border-[color:var(--border-soft)] bg-white hover:bg-[#f8fafc]"
                  )}
                >
                  <input
                    type="checkbox"
                    name="audiences"
                    value="public"
                    checked={showOnWebsite}
                    onChange={(event) => {
                      setAudiences((current) =>
                        event.target.checked
                          ? Array.from(new Set([...current, "public" as const]))
                          : current.filter((audience) => audience !== "public")
                      );
                      if (event.target.checked) setSharingScope("public");
                    }}
                    className="mt-0.5"
                  />
                  <Globe2 className="mt-0.5 h-4 w-4 shrink-0 text-[#6941c6]" />
                  <span>
                    <span className="block text-sm font-semibold text-[color:var(--navy)]">Show on public website</span>
                    <span className="mt-0.5 block text-xs font-normal leading-5 text-[color:var(--text-soft)]">
                      Anyone can view or download it on the Resources page once it is published. No sign-in needed.
                    </span>
                  </span>
                </label>
              ) : null}
              <fieldset className="grid gap-2">
                <legend className="text-sm font-semibold text-[color:var(--navy)]">
                  {isWebsiteResource ? "Also show in portals" : "Audiences *"}
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {audienceOptions.map((option) => {
                    const AudienceIcon = option.icon;
                    const checked = audiences.includes(option.value);
                    const disabled = option.value === "school" && sharingScope !== "public";

                    return (
                      <label
                        key={option.value}
                        className={cn(
                          "flex items-start gap-3 rounded-[15px] border px-3.5 py-3 transition",
                          disabled
                            ? "cursor-not-allowed border-[color:var(--border-soft)] bg-[#f8fafc] opacity-55"
                            : "cursor-pointer",
                          checked && !disabled
                            ? "border-[#9fd4ad] bg-[#f3faf5]"
                            : !disabled && "border-[color:var(--border-soft)] bg-white hover:bg-[#f8fafc]"
                        )}
                      >
                        <input
                          type="checkbox"
                          name="audiences"
                          value={option.value}
                          // A disabled checkbox never posts, so never render it
                          // checked — the submitted audiences must match what
                          // the user sees.
                          checked={checked && !disabled}
                          disabled={disabled}
                          onChange={(event) => {
                            setAudiences((current) =>
                              event.target.checked
                                ? Array.from(new Set([...current, option.value]))
                                : current.filter((audience) => audience !== option.value)
                            );
                          }}
                          className="mt-0.5"
                        />
                        <AudienceIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#117a2e]" />
                        <span>
                          <span className="block text-sm font-semibold text-[color:var(--navy)]">{option.label}</span>
                          <span className="mt-0.5 block text-xs font-normal leading-5 text-[color:var(--text-soft)]">{option.detail}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {audiences.length === 0 ? (
                  <p className="text-xs font-medium text-[#9d2424]">
                    {isWebsiteResource
                      ? "Tick Show on public website or choose a portal audience."
                      : "Select at least one audience."}
                  </p>
                ) : null}
                {sharingScope !== "public" ? (
                  <p className="text-xs font-medium leading-5 text-[color:var(--text-soft)]">
                    Schools can only be selected when the sharing permission is Public. Switching
                    to Internal removes Schools from the audiences.
                  </p>
                ) : null}
              </fieldset>
              <fieldset className="grid gap-2">
                <legend className="text-sm font-semibold text-[color:var(--navy)]">Sharing permission *</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {sharingOptions.map((option) => {
                    const SharingIcon = option.icon;
                    const checked = sharingScope === option.value;
                    const disabled = showOnWebsite && option.value === "internal";

                    return (
                      <label
                        key={option.value}
                        className={cn(
                          "flex items-start gap-3 rounded-[15px] border px-3.5 py-3 transition",
                          disabled
                            ? "cursor-not-allowed border-[color:var(--border-soft)] bg-[#f8fafc] opacity-55"
                            : "cursor-pointer",
                          checked
                            ? "border-[#9fd4ad] bg-[#f3faf5]"
                            : !disabled && "border-[color:var(--border-soft)] bg-white hover:bg-[#f8fafc]"
                        )}
                      >
                        <input
                          type="radio"
                          name="sharingScopeChoice"
                          value={option.value}
                          checked={checked}
                          disabled={disabled}
                          onChange={() => {
                            setSharingScope(option.value);

                            if (option.value === "internal") {
                              setAudiences((current) => current.filter((audience) => audience !== "school"));
                            }
                          }}
                          className="mt-0.5"
                        />
                        <SharingIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#117a2e]" />
                        <span>
                          <span className="block text-sm font-semibold text-[color:var(--navy)]">{option.label}</span>
                          <span className="mt-0.5 block text-xs font-normal leading-5 text-[color:var(--text-soft)]">{option.detail}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {showOnWebsite ? (
                  <p className="text-xs font-medium leading-5 text-[color:var(--text-soft)]">
                    Resources on the public website are always Public.
                  </p>
                ) : null}
              </fieldset>
              {isTrainingResource ? (
                <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
                  Training pack
                  <select
                    name="trainingPackId"
                    value={trainingPackId}
                    onChange={(event) => {
                      const nextPackId = event.target.value;
                      const nextPack = packs.find((pack) => pack.id === nextPackId);
                      setTrainingPackId(nextPackId);
                      setPresentationTypeId(nextPack?.presentationTypeId ?? "");
                    }}
                    className={inputClassName}
                  >
                    <option value="">General training</option>
                    {packs.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {pack.title}
                      </option>
                    ))}
                  </select>
                  <input type="hidden" name="presentationTypeId" value={presentationTypeId} />
                </label>
              ) : (
                <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
                  {requiresPresentation ? "Presentation *" : "Linked presentation (optional)"}
                  <select
                    name="presentationTypeId"
                    required={requiresPresentation}
                    value={presentationTypeId}
                    onChange={(event) => setPresentationTypeId(event.target.value)}
                    className={inputClassName}
                  >
                    <option value="">{requiresPresentation ? "Choose a presentation" : "No presentation"}</option>
                    {presentations.map((presentation) => (
                      <option key={presentation.id} value={presentation.id}>
                        {presentation.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
                <span className="inline-flex items-center gap-2"><Tags className="h-4 w-4 text-[color:var(--text-soft)]" /> Tags</span>
                <input
                  name="tags"
                  defaultValue={resource?.tags.join(", ") ?? ""}
                  placeholder="wellbeing, parents, year-9"
                  className={inputClassName}
                />
              </label>
            </div>
          </EditorSection>

          <EditorSection icon={FileText} title="Format and version" subtitle="Identify the item type independently from its file or link.">
            <div className="grid gap-4">
              <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
                {category === "presentation_material" ? "Material type" : "Resource type"}
                <select
                  name="resourceType"
                  value={resourceType}
                  onChange={(event) => setResourceType(event.target.value)}
                  className={inputClassName}
                >
                  {category === "presentation_material" ? (
                    <>
                      <option value="presentation">Presentation</option>
                      <option value="poster">Poster</option>
                      <option value="flyer">Flyer</option>
                      <option value="guide">Guide</option>
                    </>
                  ) : (
                    <>
                      <option value="pdf">PDF</option>
                      <option value="slide_deck">Presentation / slide deck</option>
                      <option value="pptx">PPTX</option>
                      <option value="script">Script</option>
                      <option value="document">Document</option>
                      <option value="docx">Word document</option>
                      <option value="worksheet">Worksheet</option>
                      <option value="image">Image</option>
                      <option value="youtube">YouTube</option>
                      <option value="video">Video</option>
                      <option value="link">External link</option>
                      <option value="file">Downloadable file</option>
                    </>
                  )}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
                Version label
                <input
                  name="versionLabel"
                  defaultValue={resource?.versionLabel ?? ""}
                  placeholder="v2026.07"
                  className={inputClassName}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
                Publishing status
                <select
                  value={resourceStatus}
                  onChange={(event) => setResourceStatus(event.target.value as ResourceStatus)}
                  className={inputClassName}
                >
                  <option value="published">Published — visible to selected audiences</option>
                  <option value="draft">Draft — Staff and Super Admin only</option>
                  <option value="archived">Archived — Staff and Super Admin only</option>
                </select>
              </label>
            </div>
          </EditorSection>
        </div>

        {isWebsiteResource ? (
          <EditorSection icon={Globe2} title="Website display" subtitle="How this resource looks on the public Resources page.">
            <div className="grid gap-4 lg:grid-cols-2">
              <label
                className={cn(
                  "flex cursor-pointer items-start gap-3 self-start rounded-[15px] border px-3.5 py-3 transition",
                  isFeatured
                    ? "border-[#9fd4ad] bg-[#f3faf5]"
                    : "border-[color:var(--border-soft)] bg-white hover:bg-[#f8fafc]"
                )}
              >
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(event) => setIsFeatured(event.target.checked)}
                  className="mt-0.5"
                />
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#117a2e]" />
                <span>
                  <span className="block text-sm font-semibold text-[color:var(--navy)]">Feature on the Resources page</span>
                  <span className="mt-0.5 block text-xs font-normal leading-5 text-[color:var(--text-soft)]">
                    Shows this resource as the large featured piece at the top of the page. Only one resource can be
                    featured, so this replaces the current one.
                    {isFeatured && !showOnWebsite ? " It only appears once Show on public website is ticked." : ""}
                  </span>
                </span>
              </label>

              <div className="grid min-w-0 gap-2">
                <label className="grid min-w-0 gap-2 text-sm font-semibold text-[color:var(--navy)]">
                  Thumbnail image
                  <input
                    type="file"
                    name="thumbnail"
                    accept=".png,.jpg,.jpeg,.webp"
                    onChange={(event) => {
                      const chosen = event.target.files?.[0];
                      setThumbnailPreview(chosen ? URL.createObjectURL(chosen) : null);
                      if (chosen) setRemoveThumbnail(false);
                    }}
                    className={cn(inputClassName, "min-w-0 max-w-full cursor-pointer overflow-hidden border-dashed bg-[#f8fbf9] py-3 file:mr-3 file:rounded-[10px] file:border-0 file:bg-[#eaf8ee] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#117a2e]")}
                  />
                  <span className="text-xs font-normal leading-5 text-[color:var(--text-muted)]">
                    JPG, PNG or WebP up to 10 MB. A landscape image (16:9, e.g. 1600 × 900) fits best. Without one, the
                    card shows an icon or the YouTube thumbnail.
                  </span>
                </label>
                {thumbnailPreview || (resource?.thumbnailUrl && !removeThumbnail) ? (
                  <div className="flex items-center gap-3 rounded-[14px] border border-[#cce8d3] bg-[#f3faf5] p-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element -- local preview or Supabase public URL */}
                    <img
                      src={thumbnailPreview ?? resource?.thumbnailUrl}
                      alt=""
                      className="aspect-video w-28 shrink-0 rounded-[10px] object-cover"
                    />
                    <span className="min-w-0 flex-1 text-xs font-semibold text-[color:var(--navy)]">
                      {thumbnailPreview ? "New thumbnail, saved when you publish" : "Current thumbnail"}
                    </span>
                    {!thumbnailPreview ? (
                      <Button type="button" variant="danger" onClick={() => setRemoveThumbnail(true)}>
                        <Trash2 className="h-4 w-4" /> Remove
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                {removeThumbnail && !thumbnailPreview ? (
                  <p className="text-sm text-[color:var(--text-soft)]">
                    Thumbnail will be removed when you save.
                    <button type="button" onClick={() => setRemoveThumbnail(false)} className="ml-2 underline">Undo</button>
                  </p>
                ) : null}
              </div>
            </div>
          </EditorSection>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-2">
          <EditorSection icon={Upload} title="Upload a file" subtitle="Documents and media are stored securely with the resource.">
            <div className="grid min-w-0 gap-2">
              <label className="grid min-w-0 gap-2 text-sm font-semibold text-[color:var(--navy)]">
                File
                <input
                  type="file"
                  name="file"
                  accept=".pdf,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.mp4,.mov,.webm,.xlsx,.zip"
                  className={cn(inputClassName, "min-w-0 max-w-full cursor-pointer overflow-hidden border-dashed bg-[#f8fbf9] py-3 file:mr-3 file:rounded-[10px] file:border-0 file:bg-[#eaf8ee] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#117a2e]")}
                />
                <span className="text-xs font-normal leading-5 text-[color:var(--text-muted)]">
                  Videos (MP4, MOV, WebM) up to {RESOURCE_VIDEO_UPLOAD_MAX_MB} MB. PDF, Office documents, images, text, or archive files up to {RESOURCE_UPLOAD_MAX_MB} MB.
                </span>
              </label>
              {removeAttachment ? (
                <p className="text-sm text-[color:var(--text-soft)]">
                  Attachment will be removed when you save. You can choose a replacement above.
                  <button type="button" onClick={() => setRemoveAttachment(false)} className="ml-2 underline">Undo</button>
                </p>
              ) : null}
              {resource?.storagePath && !removeAttachment ? (
                <div className="flex w-full max-w-full items-center justify-between gap-3 overflow-hidden rounded-[14px] border border-[#cce8d3] bg-[#f3faf5] px-3 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
                    <FileText className="h-4 w-4 shrink-0 text-[#117a2e]" />
                    <div className="min-w-0 flex-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-[#117a2e]">Attached file</span>
                      <span className="block max-w-full truncate text-xs font-semibold text-[color:var(--navy)]" title={attachedFileName(resource.storagePath)}>{attachedFileName(resource.storagePath)}</span>
                    </div>
                  </div>
                  <a
                    href={`/portal/download/${encodeURIComponent(resource.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border border-[#bfe6d2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#117a2e] transition hover:bg-[#eaf8ee]"
                  >
                    <Eye className="h-3.5 w-3.5" /> View
                  </a>
                  <Button type="button" variant="danger" onClick={() => setRemoveAttachment(true)}>
                    <Trash2 className="h-4 w-4" /> Remove attachment
                  </Button>
                </div>
              ) : null}
            </div>
          </EditorSection>

          <EditorSection icon={Link2} title="External links" subtitle="Use these when the resource lives elsewhere online.">
            <div className="grid gap-4">
              <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
                External download URL
                <input
                  name="externalUrl"
                  type="url"
                  defaultValue={resource?.externalUrl ?? ""}
                  placeholder="https://..."
                  className={inputClassName}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-semibold text-[color:var(--navy)]">
                YouTube URL
                <input
                  name="youtubeUrl"
                  type="url"
                  defaultValue={resource?.youtubeUrl ?? ""}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className={inputClassName}
                />
              </label>
            </div>
          </EditorSection>
        </div>

        {saveError ? (
          <p role="alert" className="rounded-[14px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {saveError}
          </p>
        ) : null}
        {pending ? (
          <div className="space-y-2">
            <p role="status" className="flex items-center gap-2 text-sm font-semibold text-[#117a2e]">
              <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
              {progressLabel} Please keep this window open.
            </p>
            {uploadPercent !== null ? (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-600">
                  <span>File transfer</span>
                  <span>{uploadPercent}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Resource file upload"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={uploadPercent}
                  className="h-2 overflow-hidden rounded-full bg-slate-200"
                >
                  <div className="h-full rounded-full bg-[#117a2e] transition-[width]" style={{ width: `${uploadPercent}%` }} />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--border-soft)] pt-4">
          <div>
            {resource ? (
              <Button
                type="submit"
                name="intent"
                value="delete"
                formNoValidate
                variant="danger"
                onClick={(event) => {
                  if (
                    !window.confirm(
                      `Delete “${resource.title}”? This permanently removes the resource and its uploaded file.`
                    )
                  ) {
                    event.preventDefault();
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                Delete resource
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              name="lifecycle"
              value="draft"
              disabled={audiences.length === 0}
              variant="secondary"
              title="Save this resource as a draft visible only to Staff and Super Admin"
              className="border-[#ecd59f] bg-[#fffaf0] text-[#9a5a00] hover:bg-[#fff5df]"
            >
              <PencilLine className="h-4 w-4" />
              {resourceStatus === "draft" ? "Save draft" : "Save as draft"}
            </Button>
            {resourceStatus === "archived" ? (
              <Button
                type="submit"
                name="lifecycle"
                value="archived"
                disabled={audiences.length === 0}
                variant="secondary"
              >
                <Clock3 className="h-4 w-4" />
                Save to archive
              </Button>
            ) : null}
            <Button
              type="submit"
              name="lifecycle"
              value="published"
              disabled={audiences.length === 0}
              className="border-[#117a2e] bg-[#117a2e] text-white shadow-[0_3px_10px_rgba(17,122,46,0.22)] hover:border-[#0d6726] hover:bg-[#0d6726]"
            >
              {pending ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CircleCheck className="h-4 w-4" />}
              {resource
                ? resourceStatus === "published"
                  ? "Publish changes"
                  : "Publish"
                : isTrainingResource
                  ? "Publish to training"
                  : isWebsiteResource
                    ? showOnWebsite
                      ? "Publish to website"
                      : "Publish resource"
                    : "Publish material"}
            </Button>
          </div>
        </div>
        </fieldset>
      </form>
    </BookingDialogShell>,
    document.body
  );
}

function EditorSection({
  icon: Icon,
  title,
  subtitle,
  children
}: {
  icon: typeof FileText;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-[22px] border border-[color:var(--border-soft)] bg-white/90 p-4 md:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#eaf8ee] text-[#117a2e]">
          <Icon className="h-4.5 w-4.5" />
        </span>
        <h3 className="flex min-h-10 items-center gap-2 font-semibold text-[color:var(--navy)]">
          {title}
          <InfoTooltip label={title}>{subtitle}</InfoTooltip>
        </h3>
      </div>
      {children}
    </section>
  );
}

function StatTile({
  icon,
  iconClassName,
  label,
  value,
  hint,
  connected = false
}: {
  icon: ReactNode;
  iconClassName: string;
  label: string;
  value: string;
  hint: string;
  connected?: boolean;
}) {
  return (
    <div className={cn(
      "flex items-center gap-4 bg-white/92 p-5",
      connected
        ? "border-b border-[color:var(--border-soft)] even:border-l xl:border-b-0 xl:border-l xl:first:border-l-0"
        : "rounded-[22px] border border-[color:var(--border-soft)]"
    )}>
      <div className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", iconClassName)}>
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--text-soft)]">{label}</p>
        <p className="text-2xl font-semibold tracking-[-0.03em] text-[color:var(--navy)]">{value}</p>
        <p className="text-xs text-[color:var(--text-soft)]">{hint}</p>
      </div>
    </div>
  );
}

function ToolbarSelect({
  label,
  value,
  onChange,
  options
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="grid gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--text-soft)]">
        {label}
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-[36px] rounded-[8px] border border-[color:var(--border-soft)] bg-white px-3 text-[12px] font-semibold text-[color:var(--navy)] outline-none"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function PageButton({
  children,
  onClick,
  active = false,
  disabled = false,
  ariaLabel
}: {
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[8px] border px-2.5 text-[12px] font-semibold transition",
        active
          ? "border-[#2563eb] bg-[#2563eb] text-white"
          : "border-[color:var(--border-soft)] bg-white text-[color:var(--navy)] disabled:opacity-40"
      )}
    >
      {children}
    </button>
  );
}
