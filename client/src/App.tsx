import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { ClientsListPage } from "@/pages/clients/ClientsListPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { HomePage } from "@/pages/HomePage";
import { WelcomePage } from "@/pages/WelcomePage";
import { ToolboxUsageTracker } from "@/pages/toolbox/components/ToolboxUsageTracker";

/**
 * Découpage par route.
 *
 * Tout partait auparavant dans un seul fichier de ~3 Mo : ouvrir la liste des clients
 * téléchargeait aussi les analyseurs de la Toolbox, le rendu Markdown des procédures et le
 * moteur de diagramme. Chaque écran ne charge désormais que son propre code.
 *
 * Exceptions volontairement gardées en statique : `HomePage` (premier écran : la rendre
 * paresseuse ajouterait une attente), `ClientsListPage` (écran le plus fréquent) et
 * `NotFoundPage`, trop petite pour valoir une requête. `ToolboxUsageTracker` n'est qu'un
 * enrobage de routes, il reste avec elles.
 *
 * Les pages sont des exports NOMMÉS : `lazy` attend un module dont le `default` est le
 * composant, d'où la projection explicite à chaque import.
 */
const ClientDetailPage = lazy(() => import("@/pages/clients/ClientDetailPage").then((m) => ({ default: m.ClientDetailPage })));
const EnvironnementFormPage = lazy(() => import("@/pages/clients/EnvironnementFormPage").then((m) => ({ default: m.EnvironnementFormPage })));
const FlowMatrixPage = lazy(() => import("@/pages/clients/flow-matrix/FlowMatrixPage").then((m) => ({ default: m.FlowMatrixPage })));
const AdminSettingsPage = lazy(() => import("@/pages/admin/AdminSettingsPage").then((m) => ({ default: m.AdminSettingsPage })));
const DashboardsPage = lazy(() => import("@/pages/admin/DashboardsPage").then((m) => ({ default: m.DashboardsPage })));
const SupervisionPage = lazy(() => import("@/pages/SupervisionPage").then((m) => ({ default: m.SupervisionPage })));
const ProceduresPage = lazy(() => import("@/pages/procedures/ProceduresPage").then((m) => ({ default: m.ProceduresPage })));
const AdminSolutionsListPage = lazy(() => import("@/pages/admin/AdminSolutionsListPage").then((m) => ({ default: m.AdminSolutionsListPage })));
const AdminSolutionFormPage = lazy(() => import("@/pages/admin/AdminSolutionFormPage").then((m) => ({ default: m.AdminSolutionFormPage })));
const PacksPage = lazy(() => import("@/pages/admin/PacksPage").then((m) => ({ default: m.PacksPage })));
const AdminAuthMethodsListPage = lazy(() => import("@/pages/admin/AdminAuthMethodsListPage").then((m) => ({ default: m.AdminAuthMethodsListPage })));
const AdminAuthMethodFormPage = lazy(() => import("@/pages/admin/AdminAuthMethodFormPage").then((m) => ({ default: m.AdminAuthMethodFormPage })));
const AdminFlowMatrixTemplatesPage = lazy(() => import("@/pages/admin/flow-matrix-templates/AdminFlowMatrixTemplatesPage").then((m) => ({ default: m.AdminFlowMatrixTemplatesPage })));
const FlowMatrixTemplatePage = lazy(() => import("@/pages/admin/flow-matrix-templates/FlowMatrixTemplatePage").then((m) => ({ default: m.FlowMatrixTemplatePage })));
const AdminImportExportPage = lazy(() => import("@/pages/admin/AdminImportExportPage").then((m) => ({ default: m.AdminImportExportPage })));
const ApiCatalogPage = lazy(() => import("@/pages/admin/ApiCatalogPage").then((m) => ({ default: m.ApiCatalogPage })));
const ApiCapabilitiesPage = lazy(() => import("@/pages/admin/ApiCapabilitiesPage").then((m) => ({ default: m.ApiCapabilitiesPage })));
const ToolboxIndexPage = lazy(() => import("@/pages/toolbox/ToolboxIndexPage").then((m) => ({ default: m.ToolboxIndexPage })));
const ToolboxBrandingPage = lazy(() => import("@/pages/toolbox/ToolboxBrandingPage").then((m) => ({ default: m.ToolboxBrandingPage })));
const ToolboxFormatPage = lazy(() => import("@/pages/toolbox/ToolboxFormatPage").then((m) => ({ default: m.ToolboxFormatPage })));
const ToolboxCsvConvertPage = lazy(() => import("@/pages/toolbox/ToolboxCsvConvertPage").then((m) => ({ default: m.ToolboxCsvConvertPage })));
const ToolboxJsonPathPage = lazy(() => import("@/pages/toolbox/ToolboxJsonPathPage").then((m) => ({ default: m.ToolboxJsonPathPage })));
const ToolboxDataQualityPage = lazy(() => import("@/pages/toolbox/ToolboxDataQualityPage").then((m) => ({ default: m.ToolboxDataQualityPage })));
const ToolboxComparePage = lazy(() => import("@/pages/toolbox/ToolboxComparePage").then((m) => ({ default: m.ToolboxComparePage })));
const GuidePage = lazy(() => import("@/pages/GuidePage").then((m) => ({ default: m.GuidePage })));
const AssistantPage = lazy(() => import("@/pages/admin/AssistantPage").then((m) => ({ default: m.AssistantPage })));
const SchedulesVisualizerPage = lazy(() => import("@/pages/visualizers/SchedulesVisualizerPage").then((m) => ({ default: m.SchedulesVisualizerPage })));
const IscIdentityVisualizerPage = lazy(() => import("@/pages/visualizers/IscIdentityVisualizerPage").then((m) => ({ default: m.IscIdentityVisualizerPage })));
const ComparatorPage = lazy(() => import("@/pages/comparator/ComparatorPage").then((m) => ({ default: m.ComparatorPage })));
const BulkOperationsPage = lazy(() => import("@/pages/bulk/BulkOperationsPage").then((m) => ({ default: m.BulkOperationsPage })));
const SpecificationsPage = lazy(() => import("@/pages/specifications/SpecificationsPage").then((m) => ({ default: m.SpecificationsPage })));
const NewSpecificationPage = lazy(() => import("@/pages/specifications/NewSpecificationPage").then((m) => ({ default: m.NewSpecificationPage })));
const SpecificationPage = lazy(() => import("@/pages/specifications/SpecificationPage").then((m) => ({ default: m.SpecificationPage })));

export default function App() {
  return (
    <Routes>
      {/* Premier lancement : hors coquille, sans barre latérale. */}
      <Route path="/welcome" element={<WelcomePage />} />
      <Route element={<AppShell />}>
        {/* Accueil en statique : c'est le premier écran, le rendre paresseux ajouterait une attente. */}
        <Route path="/" element={<HomePage />} />
        <Route path="/guide" element={<GuidePage />} />

        <Route path="/clients" element={<ClientsListPage />} />
        <Route path="/clients/:clientId" element={<ClientDetailPage />} />
        {/* Pas de route `/environments/new` : la création se fait en modale depuis la
            fiche client. Seule l'édition garde une page (et donc une URL partageable). */}
        <Route path="/clients/:clientId/environments/:environmentId" element={<EnvironnementFormPage />} />
        <Route path="/clients/:clientId/flow-matrices/:matrixId" element={<FlowMatrixPage />} />

        <Route path="/admin/settings" element={<AdminSettingsPage />} />
        <Route path="/visualizers/isc-identity" element={<IscIdentityVisualizerPage />} />
        <Route path="/visualizers/schedules" element={<SchedulesVisualizerPage />} />
        <Route path="/comparator" element={<ComparatorPage />} />
        <Route path="/admin/assistant" element={<AssistantPage />} />
        <Route path="/admin/dashboards" element={<DashboardsPage />} />
        <Route path="/supervision" element={<SupervisionPage />} />
        <Route path="/specifications" element={<SpecificationsPage />} />
        <Route path="/specifications/new" element={<NewSpecificationPage />} />
        <Route path="/specifications/:specificationId" element={<SpecificationPage />} />
        <Route path="/procedures" element={<ProceduresPage />} />
        <Route path="/bulk-operations" element={<BulkOperationsPage />} />
        <Route path="/toolbox" element={<ToolboxIndexPage />} />
        <Route
          path="/toolbox/branding"
          element={
            <ToolboxUsageTracker>
              <ToolboxBrandingPage />
            </ToolboxUsageTracker>
          }
        />
        <Route
          path="/toolbox/format"
          element={
            <ToolboxUsageTracker>
              <ToolboxFormatPage />
            </ToolboxUsageTracker>
          }
        />
        <Route
          path="/toolbox/csv"
          element={
            <ToolboxUsageTracker>
              <ToolboxCsvConvertPage />
            </ToolboxUsageTracker>
          }
        />
        <Route
          path="/toolbox/json-path"
          element={
            <ToolboxUsageTracker>
              <ToolboxJsonPathPage />
            </ToolboxUsageTracker>
          }
        />
        <Route
          path="/toolbox/data-quality"
          element={
            <ToolboxUsageTracker>
              <ToolboxDataQualityPage />
            </ToolboxUsageTracker>
          }
        />
        <Route
          path="/toolbox/compare"
          element={
            <ToolboxUsageTracker>
              <ToolboxComparePage />
            </ToolboxUsageTracker>
          }
        />
        <Route path="/admin/solutions" element={<AdminSolutionsListPage />} />
        <Route path="/admin/solutions/new" element={<AdminSolutionFormPage />} />
        <Route path="/admin/solutions/:solutionId" element={<AdminSolutionFormPage />} />
        <Route path="/admin/packs" element={<PacksPage />} />
        <Route path="/admin/auth-methods" element={<AdminAuthMethodsListPage />} />
        <Route path="/admin/auth-methods/new" element={<AdminAuthMethodFormPage />} />
        <Route path="/admin/auth-methods/:authMethodId" element={<AdminAuthMethodFormPage />} />
        <Route path="/admin/api-catalog" element={<ApiCatalogPage />} />
        <Route path="/admin/api-capabilities" element={<ApiCapabilitiesPage />} />
        <Route path="/admin/flow-matrix-templates" element={<AdminFlowMatrixTemplatesPage />} />
        <Route path="/admin/flow-matrix-templates/:templateId" element={<FlowMatrixTemplatePage />} />
        <Route path="/admin/import-export" element={<AdminImportExportPage />} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
