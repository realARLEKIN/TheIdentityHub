import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import "./index.css";
import "./i18n";
import App from "./App.tsx";
import { queryClient } from "./lib/queryClient";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { BrandingProvider } from "@/components/BrandingProvider";

/*
 * Routeur « de données » avec une seule route attrape-tout qui rend <App /> et ses <Routes>
 * habituelles : l'arborescence ne change pas, mais `useBlocker` devient disponible (garde
 * « modifications non enregistrées » des formulaires), ce que <BrowserRouter> ne permet pas.
 */
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <TooltipProvider>
        <App />
        <Toaster />
      </TooltipProvider>
    ),
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/*
       * Thème clair/sombre : `next-themes` était déjà une dépendance (consommée par le
       * Toaster via `useTheme`) mais sans Provider — les jetons `.dark` d'index.css
       * n'étaient donc jamais activés. `attribute="class"` pose `.dark` sur <html>, ce
       * que ciblent `@custom-variant dark` et le bloc `.dark`. Le choix est propre au
       * poste (localStorage), pas une préférence d'application partagée en base :
       * deux personnes sur le même exe portable ne se l'imposent pas mutuellement.
       */}
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        <BrandingProvider>
          <RouterProvider router={router} />
        </BrandingProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>
);
