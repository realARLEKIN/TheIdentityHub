import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/asyncHandler";
import {
  DEFAULT_BULK_CONCURRENCY,
  DEFAULT_CONFIRM_METHODS,
  DEFAULT_MAX_ITERATION_ITEMS,
  DEFAULT_PAGE_SIZE,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_SUPERVISION_CONCURRENCY,
  DEFAULT_UI_CONTRAST,
  updateAppSettingsSchema,
} from "../schemas/appSettings.schema";
import { parseConfirmMethods, SETTINGS_ID } from "../services/appSettings.service";

export const appSettingsRouter = Router();

type SettingsRow = {
  id: string;
  primaryColor: string;
  uiContrast: string;
  logo: string | null;
  confirmMethods: string;
  maxIterationItems: number;
  defaultPageSize: number;
  supervisionConcurrency: number;
  bulkConcurrency: number;
  packRegistryUrl: string | null;
  updatedAt: Date;
};

/**
 * `confirmMethods` est stocké en JSON sérialisé (SQLite n'a pas de type Json) mais exposé
 * en tableau : le client n'a pas à connaître le détail de stockage.
 */
function toDto(settings: SettingsRow) {
  return { ...settings, confirmMethods: parseConfirmMethods(settings.confirmMethods) };
}

async function getOrCreateSettings() {
  return prisma.appSettings.upsert({
    where: { id: SETTINGS_ID },
    update: {},
    create: { id: SETTINGS_ID, primaryColor: DEFAULT_PRIMARY_COLOR },
  });
}

appSettingsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(toDto(await getOrCreateSettings()));
  })
);

appSettingsRouter.patch(
  "/",
  asyncHandler(async (req, res) => {
    const { confirmMethods, ...rest } = updateAppSettingsSchema.parse(req.body);
    await getOrCreateSettings();
    const settings = await prisma.appSettings.update({
      where: { id: SETTINGS_ID },
      data: {
        ...rest,
        ...(confirmMethods !== undefined ? { confirmMethods: JSON.stringify(confirmMethods) } : {}),
      },
    });
    res.json(toDto(settings));
  })
);

appSettingsRouter.post(
  "/reset",
  asyncHandler(async (req, res) => {
    const defaults = {
      primaryColor: DEFAULT_PRIMARY_COLOR,
      uiContrast: DEFAULT_UI_CONTRAST,
      logo: null,
      confirmMethods: JSON.stringify(DEFAULT_CONFIRM_METHODS),
      maxIterationItems: DEFAULT_MAX_ITERATION_ITEMS,
      defaultPageSize: DEFAULT_PAGE_SIZE,
      supervisionConcurrency: DEFAULT_SUPERVISION_CONCURRENCY,
      bulkConcurrency: DEFAULT_BULK_CONCURRENCY,
    };
    const settings = await prisma.appSettings.upsert({
      where: { id: SETTINGS_ID },
      update: defaults,
      create: { id: SETTINGS_ID, ...defaults },
    });
    res.json(toDto(settings));
  })
);
