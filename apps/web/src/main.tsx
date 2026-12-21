import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AppShell, NotFound, RouteError } from "./components/shell.tsx";
import { PageLoader } from "./components/ui.tsx";

const HomePage = lazy(() => import("./pages/home.tsx"));
const TournamentPage = lazy(() => import("./pages/tournament.tsx"));
const NewMatchPage = lazy(() => import("./pages/new-match.tsx"));
const MatchPage = lazy(() => import("./pages/match.tsx"));
const ScorerPage = lazy(() => import("./pages/scorer.tsx"));
const OverlayPage = lazy(() => import("./pages/overlay.tsx"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: true },
  },
});

const page = (element: React.ReactNode) => <Suspense fallback={<PageLoader />}>{element}</Suspense>;

const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: page(<HomePage />) },
      { path: "t/:slug", element: page(<TournamentPage />) },
      { path: "t/:slug/new", element: page(<NewMatchPage />) },
      { path: "m/:id", element: page(<MatchPage />) },
      { path: "*", element: <NotFound /> },
    ],
  },
  // Full-screen surfaces without the site chrome.
  { path: "m/:id/score", element: page(<ScorerPage />), errorElement: <RouteError /> },
  { path: "m/:id/overlay", element: page(<OverlayPage />) },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
