import { lazy, Suspense, useEffect } from "react";
import { useAccountStore } from "../store/account";
import { Landing } from "./Landing";

// Each page loads its own code: the landing page shouldn't download the 3D app (three.js, the
// splat renderer, MapLibre) before it can show a word.
const App = lazy(() => import("../App"));
const ComparePage = lazy(() => import("./ComparePage").then((m) => ({ default: m.ComparePage })));
const ReportPage = lazy(() => import("./ReportPage").then((m) => ({ default: m.ReportPage })));
const SettingsPage = lazy(() =>
  import("./SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const ResetPage = lazy(() => import("./SettingsPage").then((m) => ({ default: m.ResetPage })));
const PacketPage = lazy(() => import("./PacketPage").then((m) => ({ default: m.PacketPage })));
const DirectoryPage = lazy(() =>
  import("../market/DirectoryPage").then((m) => ({ default: m.DirectoryPage })),
);
const PersonPage = lazy(() =>
  import("../market/DirectoryPage").then((m) => ({ default: m.PersonPage })),
);
const ListingsPage = lazy(() =>
  import("../market/ListingsPage").then((m) => ({ default: m.ListingsPage })),
);
const ListingPage = lazy(() =>
  import("../market/ListingsPage").then((m) => ({ default: m.ListingPage })),
);
const MessagesPage = lazy(() =>
  import("../market/MessagesPage").then((m) => ({ default: m.MessagesPage })),
);
const AdminReportsPage = lazy(() =>
  import("../market/Report").then((m) => ({ default: m.AdminReportsPage })),
);
const ProjectsPage = lazy(() =>
  import("../market/ProjectsPage").then((m) => ({ default: m.ProjectsPage })),
);
const ProjectPage = lazy(() =>
  import("../market/ProjectsPage").then((m) => ({ default: m.ProjectPage })),
);
const ProjectForm = lazy(() =>
  import("../market/ProjectsPage").then((m) => ({ default: m.ProjectForm })),
);
const ListingForm = lazy(() =>
  import("../market/ListingsPage").then((m) => ({ default: m.ListingForm })),
);

function Loading() {
  return (
    <div className="flex h-full items-center justify-center font-serif text-xl text-muted">
      Havenland
    </div>
  );
}

/**
 * A tiny router: / is the landing page, /app the app, /report/<siteId> a land report,
 * /packet/<siteId> the permit-prep drawing set,
 * /compare the site comparison, /settings the account and preferences (/reset?token=… a new
 * password from an emailed link), /listings places for
 * sale (/listings/new, /listings/<id>, /listings/<id>/edit), /directory the people (and
 * /directory/<id>), /messages the inbox (and /messages/<id>), /projects the projects to bid
 * on (/projects/new, /projects/<id>). Old links to /#site=<id> still open the app.
 */
export function Router() {
  // Settings apply on every page (a report opened in its own tab too); a change of units
  // redraws the page, since numbers are formatted as they render.
  const loaded = useAccountStore((s) => s.loaded);
  const units = useAccountStore((s) => s.settings.units);
  useEffect(() => {
    if (!loaded) void useAccountStore.getState().load();
  }, [loaded]);
  const path = window.location.pathname;
  const report = path.match(/^\/report\/([\w-]+)/);
  const packet = path.match(/^\/packet\/([\w-]+)/);
  const thread = path.match(/^\/messages\/([\w-]+)/);
  const projectId = path.match(/^\/projects\/([\w-]+)/);
  const person = path.match(/^\/directory\/([\w-]+)/);
  const listingEdit = path.match(/^\/listings\/([\w-]+)\/edit/);
  const listing = path.match(/^\/listings\/([\w-]+)/);
  if (path === "/" && !window.location.hash.includes("site=")) return <Landing />;
  return (
    <Suspense fallback={<Loading />} key={units}>
      {report ? (
        <ReportPage siteId={report[1]} />
      ) : packet ? (
        <PacketPage siteId={packet[1]} />
      ) : path.startsWith("/reset") ? (
        <ResetPage />
      ) : path.startsWith("/settings") || path.startsWith("/account") ? (
        <SettingsPage />
      ) : path.startsWith("/compare") ? (
        <ComparePage />
      ) : path.startsWith("/admin/reports") ? (
        <AdminReportsPage />
      ) : thread ? (
        <MessagesPage id={thread[1]} />
      ) : path.startsWith("/messages") ? (
        <MessagesPage />
      ) : projectId && projectId[1] === "new" ? (
        <ProjectForm />
      ) : projectId ? (
        <ProjectPage id={projectId[1]} />
      ) : path.startsWith("/projects") ? (
        <ProjectsPage />
      ) : person ? (
        <PersonPage id={person[1]} />
      ) : path.startsWith("/directory") ? (
        <DirectoryPage />
      ) : listingEdit ? (
        <ListingForm editId={listingEdit[1]} />
      ) : listing && listing[1] === "new" ? (
        <ListingForm />
      ) : listing ? (
        <ListingPage id={listing[1]} />
      ) : path.startsWith("/listings") ? (
        <ListingsPage />
      ) : (
        <App />
      )}
    </Suspense>
  );
}
