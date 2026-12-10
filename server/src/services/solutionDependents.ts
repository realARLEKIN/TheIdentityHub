import { prisma } from "../lib/prisma";

/**
 * Ce qu'emporte la suppression de ces solutions : les environnements (supprimés explicitement)
 * et le catalogue, effacé en cascade par la base. Sert au 409 des routes DELETE.
 */
export async function compterDependantsSolutions(solutionIds: string[]) {
  const where = { solutionId: { in: solutionIds } };
  const [environments, apiRequests, apiSequences, dashboards, procedures, comparatorTypes] = await Promise.all([
    prisma.environment.count({ where }),
    prisma.apiRequest.count({ where }),
    prisma.apiSequence.count({ where }),
    prisma.dashboard.count({ where }),
    prisma.procedure.count({ where }),
    prisma.comparatorType.count({ where }),
  ]);
  return { environments, apiRequests, apiSequences, dashboards, procedures, comparatorTypes };
}

export function aDesDependants(dependants: Record<string, number>): boolean {
  return Object.values(dependants).some((n) => n > 0);
}
