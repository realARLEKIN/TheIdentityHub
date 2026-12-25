import type { TemplateContenu } from "@/lib/types";

/** Miroir de server/src/schemas/specification.schema.ts. */
export type PointStatus = "toConfirm" | "confirmed" | "read";
export type Point = { status: PointStatus; question: string; owner: string };
export type SpecCluster = Point & { id: string; name: string; count: number; addresses: string };
export type SpecAttribute = Point & { id: string; name: string; values: Record<string, string>; rule: string; example: string; platform: string };
export type SpecificationContent = {
  architecture: { clusters: SpecCluster[]; flows: Record<string, Point> };
  identityModel: { types: { id: string; name: string }[]; attributes: SpecAttribute[] };
};
export type SpecLanguage = "en" | "fr";
export type SpecificationSummary = {
  id: string;
  clientId: string;
  client: { id: string; name: string; logo: string | null };
  matrixId: string | null;
  matrix: { id: string; classification: string } | null;
  platform: "isc";
  language: SpecLanguage;
  createdAt: string;
  updatedAt: string;
};
export type Specification = SpecificationSummary & { content: SpecificationContent };

/** Proposition à la création : contenu, matrice de flux et état de chaque flux (même ordre que `matrix.connections`). */
export type SpecificationDraft = { content: SpecificationContent; matrix: TemplateContenu; flowPoints: Point[] };

/** Miroir de TenantFacts (server/src/services/specifications/tenantFacts.ts). */
export type TenantFacts = {
  classification: string;
  tenantName: string;
  host: string;
  failed: string[];
  clusters: { name: string; appliances: { name: string; address: string }[] }[];
  sources: { name: string; type: string; cluster: string | null; file: boolean; endpoints: { host: string; port: string; protocol: string; iqService?: boolean }[] }[];
  profiles: { id: string; name: string; source: string }[];
  attributes: { key: string; name: string; rules: Record<string, { steps: { key: string; params: Record<string, string | number> }[]; nested: boolean; transform?: string; rule?: string }> }[];
  transforms: number;
  customRules: string[];
};

export const point = (status: PointStatus, question = ""): Point => ({ status, question, owner: "" });
