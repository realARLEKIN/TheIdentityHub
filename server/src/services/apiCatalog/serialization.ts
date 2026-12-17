import type { ApiCapability, ApiRequest } from "@prisma/client";
import { HttpError } from "../../lib/httpError";
import {
  extractionSchema,
  paginationSchema,
  requestHeaderSchema,
  requestParamSchema,
  requestQueryParamSchema,
  sequenceStepSchema,
  type ApiRequestDefinition,
  type SequenceStep,
} from "../../schemas/apiCatalog.schema";
import { z } from "zod";
import { parseCapabilityContract } from "./validation";

/**
 * Conversion entre la persistance (objets complexes sérialisés en String, convention
 * SQLite du projet) et la forme exposée par l'API / consommée par le moteur d'exécution.
 */

function parseOrThrow<S extends z.ZodTypeAny>(schema: S, raw: string, field: string): z.infer<S> {
  try {
    return schema.parse(JSON.parse(raw));
  } catch {
    throw new HttpError(500, `Field "${field}" of this API request cannot be read from the database`);
  }
}

export function capabilityToApi(
  capability: ApiCapability & { _count?: { requests: number; sequences: number } }
) {
  const { contract, _count, ...rest } = capability;
  return {
    ...rest,
    contract: parseCapabilityContract(contract),
    // Une capability peut être implémentée par une requête unitaire OU une séquence : les deux comptent.
    ...(_count ? { requestCount: _count.requests + _count.sequences } : {}),
  };
}

/**
 * Définition telle que stockée, `requiresConfirmation` exclu : la valeur en base est
 * tri-état (`null` = suivre la config globale) et ne devient un booléen qu'après résolution
 * à l'exécution. Le type force donc chaque appelant à faire cette résolution explicitement,
 * plutôt que de laisser passer un `null` là où un booléen est attendu.
 */
export function requestToDefinition(request: ApiRequest): Omit<ApiRequestDefinition, "requiresConfirmation"> {
  return {
    name: request.name,
    method: request.method as ApiRequestDefinition["method"],
    pathTemplate: request.pathTemplate,
    headers: parseOrThrow(z.array(requestHeaderSchema), request.headers, "headers"),
    queryParams: parseOrThrow(z.array(requestQueryParamSchema), request.queryParams, "queryParams"),
    bodyType: request.bodyType as ApiRequestDefinition["bodyType"],
    bodyTemplate: request.bodyTemplate,
    params: parseOrThrow(z.array(requestParamSchema), request.params, "params"),
    pagination: parseOrThrow(paginationSchema, request.pagination, "pagination"),
    extraction: parseOrThrow(extractionSchema, request.extraction, "extraction"),
    expectedStatus: request.expectedStatus,
  };
}

/** Étapes d'une séquence, désérialisées depuis la colonne JSON `steps`. */
export function parseSequenceSteps(raw: string): SequenceStep[] {
  return parseOrThrow(z.array(sequenceStepSchema), raw, "steps");
}

type SequenceRow = {
  id: string;
  solutionId: string;
  capabilityId: string | null;
  name: string;
  description: string | null;
  position: number;
  steps: string;
  createdAt: Date;
  updatedAt: Date;
  capability?: ApiCapability | null;
};

export function sequenceToApi(sequence: SequenceRow) {
  const { steps, capability, ...rest } = sequence;
  return {
    ...rest,
    steps: parseSequenceSteps(steps),
    ...(capability !== undefined ? { capability: capability ? capabilityToApi(capability) : null } : {}),
  };
}

export function requestToApi(request: ApiRequest & { capability?: ApiCapability | null }) {
  const { headers, queryParams, params, pagination, extraction, capability, ...rest } = request;
  return {
    ...rest,
    headers: parseOrThrow(z.array(requestHeaderSchema), headers, "headers"),
    queryParams: parseOrThrow(z.array(requestQueryParamSchema), queryParams, "queryParams"),
    params: parseOrThrow(z.array(requestParamSchema), params, "params"),
    pagination: parseOrThrow(paginationSchema, pagination, "pagination"),
    extraction: parseOrThrow(extractionSchema, extraction, "extraction"),
    ...(capability !== undefined ? { capability: capability ? capabilityToApi(capability) : null } : {}),
  };
}
