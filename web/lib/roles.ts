import type { RoleMeta, RoleSlug } from "./types";

export const ROLES: RoleMeta[] = [
  {
    slug: "genai",
    label: "GenAI",
    shortLabel: "GenAI",
    fullLabel: "GenAI / AI Engineering",
    description: "LLM, RAG, agentic AI & machine learning roles",
    accent: "#FF304F",
    accentSoft: "rgba(255, 48, 79, 0.16)",
    blurb: "Generative AI, LLM, RAG and applied ML roles across India.",
  },
  {
    slug: "data",
    label: "Data Engineer",
    shortLabel: "Data",
    fullLabel: "Data Engineering",
    description: "PySpark, Databricks, ETL & cloud data platforms",
    accent: "#287BFF",
    accentSoft: "rgba(40, 123, 255, 0.16)",
    blurb: "Data engineering, pipelines, lakehouse and analytics roles.",
  },
  {
    slug: "uiux",
    label: "UI/UX",
    shortLabel: "UI/UX",
    fullLabel: "UI / UX Design",
    description: "Product, UX, UI & interaction design roles",
    accent: "#FFFFFF",
    accentSoft: "rgba(255, 255, 255, 0.12)",
    blurb: "Product design, UX research and interaction design roles.",
    pausedByDefault: true,
  },
  {
    slug: "ba",
    label: "Business Analyst",
    shortLabel: "BA",
    fullLabel: "Business Analyst",
    description: "Requirements, BRD/FRD, SQL, UAT & Agile delivery",
    accent: "#8B5CF6",
    accentSoft: "rgba(139, 92, 246, 0.16)",
    blurb:
      "Business Analyst roles covering requirements, BRD/FRD, UAT and Agile delivery. Fresher, entry-level and 1–3 year roles are ranked first; senior roles stay available below.",
  },
  {
    slug: "sde",
    label: "SDE",
    shortLabel: "SDE",
    fullLabel: "Software Development Engineer",
    description: "Backend, full-stack, API & cloud engineering",
    accent: "#22C55E",
    accentSoft: "rgba(34, 197, 94, 0.16)",
    blurb:
      "Software engineering roles — backend, full-stack, API and cloud — ranked by match to a .NET, Python, React and Azure profile.",
    pausedByDefault: true,
  },
  {
    slug: "comms",
    label: "Communications",
    shortLabel: "Comms",
    fullLabel: "Communications",
    description: "Internal, corporate, external comms, MarComm & PR",
    accent: "#D4A72C",
    accentSoft: "rgba(212, 167, 44, 0.16)",
    blurb:
      "Internal, corporate and external communications, marketing communications and PR. Roles at product companies, remote or hybrid work and the 4–10 year band rank first.",
  },
];

export const DEFAULT_ROLE: RoleSlug = "genai";

/** Paused before the owner's switch has saved anything (see lib/tracks.ts). */
export const DEFAULT_PAUSED: RoleSlug[] = ROLES.filter((role) => role.pausedByDefault).map((role) => role.slug);

export function getRole(slug: RoleSlug): RoleMeta {
  return ROLES.find((r) => r.slug === slug) ?? ROLES[0];
}
