import type { Metadata } from "next";

import {
  PublicResourceLibrary,
  type PublicResourceFilter
} from "@/components/site/public-resource-library";
import { listPublicResources } from "@/lib/services/public-resources";

export const metadata: Metadata = {
  title: "Resources | NZ Esports School Presentations",
  description:
    "Guides, videos and practical resources for schools, educators, parents and esports communities."
};

const FILTER_VALUES = new Set<PublicResourceFilter>(["all", "videos", "documents", "links"]);

export default async function ResourcesPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resources, resolvedSearchParams] = await Promise.all([listPublicResources(), searchParams]);
  const requestedType = resolvedSearchParams.type;
  const initialFilter =
    typeof requestedType === "string" && FILTER_VALUES.has(requestedType as PublicResourceFilter)
      ? (requestedType as PublicResourceFilter)
      : "all";

  return (
    <main>
      <section className="public-band relative overflow-hidden bg-[linear-gradient(135deg,#e5f7eb_0%,#f7fbff_52%,#eaf5fb_100%)]">
        <div className="pointer-events-none absolute -left-24 top-4 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(71,201,106,0.18),transparent_68%)]" />
        <div className="pointer-events-none absolute -right-20 bottom-[-9rem] h-96 w-96 rounded-full bg-[radial-gradient(circle,rgba(175,213,237,0.5),transparent_68%)]" />
        <div className="site-shell relative">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[color:var(--green)]">
            Resource library
          </p>
          <h1 className="mt-4 max-w-[1240px] text-5xl leading-[0.98] text-[color:var(--navy)] md:text-6xl xl:text-7xl">
            <span className="block md:whitespace-nowrap">Practical esports resources</span>
            <span className="block md:whitespace-nowrap">for schools and communities.</span>
          </h1>
          <p className="mt-7 max-w-3xl text-lg leading-8 text-[color:var(--text-soft)]">
            Useful guides, short videos and expert articles to help schools build stronger esports
            programmes, support healthier gaming and open up conversations about student pathways.
          </p>
        </div>
      </section>

      <PublicResourceLibrary resources={resources} initialFilter={initialFilter} />
    </main>
  );
}
