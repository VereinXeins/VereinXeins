import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, createRoute, createRouter, Outlet, redirect, type RouterHistory } from "@tanstack/react-router";

import type { Tenant } from "../api/gen";
import { getSetupStatusOptions } from "../api/gen/@tanstack/react-query.gen";
import { AuditPage } from "../features/audit/AuditPage";
import { AreasPage } from "../features/areas/AreasPage";
import { ChangePasswordPage } from "../features/auth/ChangePasswordPage";
import { LoginPage } from "../features/auth/LoginPage";
import { meQueryOptions } from "../features/auth/session";
import { SetupPage } from "../features/auth/SetupPage";
import { ChannelsPage } from "../features/channels/ChannelsPage";
import { MicrosoftReturnPage } from "../features/channels/MicrosoftReturnPage";
import { DepartmentPage } from "../features/departments/DepartmentPage";
import { DepartmentsPage } from "../features/departments/DepartmentsPage";
import { canSeeMembers } from "../features/members/access";
import { canSeeChannelsPage } from "../features/channels/access";
import { MembersPage } from "../features/members/MembersPage";
import { PlatformAuditPage } from "../features/platform/PlatformAuditPage";
import { startsWithSetup } from "../features/setup/firstVisit";
import { validateSetupSearch } from "../features/setup/stepSearch";
import { StatusPage } from "../features/platform/StatusPage";
import { TenantAppFunctionsPage } from "../features/platform/TenantAppFunctionsPage";
import { TenantsPage } from "../features/platform/TenantsPage";
import { ProfilePage } from "../features/profile/ProfilePage";
import { UsersPage } from "../features/users/UsersPage";
import { RouteError } from "./RouteError";
import { canCreateSurveys, canSeeSurveys } from "../appfunctions/surveys/access";
import { parseAnswerSearch, parseSurveyFilters } from "../appfunctions/surveys/filters";
import { PublicSurveyPage } from "../appfunctions/surveys/PublicSurveyPage";
import { EditSurveyPage, NewSurveyPage } from "../appfunctions/surveys/SurveyEditorPage";
import { SurveyPage } from "../appfunctions/surveys/SurveyPage";
import { SurveysPage } from "../appfunctions/surveys/SurveysPage";
import { canSeeTasks } from "../appfunctions/tasks/access";
import { cardKey } from "../appfunctions/tasks/cardLink";
import { parseTaskFilters } from "../appfunctions/tasks/filters";
import { PrivatePage } from "../appfunctions/tasks/PrivatePage";
import { TasksPage } from "../appfunctions/tasks/TasksPage";
import { canSeeProcesses, parseRunFilters } from "../processes/access";
import { can } from "../shared/permissions";
import { ProcessRunPage } from "../processes/ProcessRunPage";
import { ProcessRunsPage } from "../processes/ProcessRunsPage";
import { AppShell } from "./AppShell";
import { ClubSetupPage } from "./ClubSetupPage";
import { DashboardPage } from "./DashboardPage";
import { HomePage } from "./HomePage";
import { parseMyWorkFilters, seesOwnWork } from "./myWork";
import { MyWorkPage } from "./MyWorkPage";
import { TenantOutlet } from "./TenantOutlet";

type RouterContext = { queryClient: QueryClient };

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  // The card whose window is open, on whatever page.
  validateSearch: ({ karte }: Record<string, unknown>): { karte?: string } => ({ karte: typeof karte === "string" ? karte : undefined }),
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/einrichtung",
  component: SetupPage,
  beforeLoad: async ({ context }) => {
    const status = await context.queryClient.fetchQuery(getSetupStatusOptions());
    if (!status.required) {
      throw redirect({ to: "/" });
    }
  },
});

// A link to the login page must not be able to send people to another website afterwards.
export function isOwnPath(value: unknown): value is string {
  return typeof value === "string" && /^\/(?![/\\])/.test(value);
}

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/anmelden",
  component: LoginPage,
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    isOwnPath(search.redirect) ? { redirect: search.redirect } : {},
  beforeLoad: async ({ context, search }) => {
    if (await context.queryClient.ensureQueryData(meQueryOptions)) {
      throw redirect({ to: search.redirect ?? "/" });
    }
  },
});

const authedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "authed",
  component: AppShell,
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (!me) {
      const status = await context.queryClient.fetchQuery(getSetupStatusOptions());
      if (status.required) {
        throw redirect({ to: "/einrichtung" });
      }
      throw redirect({ to: "/anmelden", search: { redirect: location.href } });
    }
    if (me.user.mustChangePassword && location.pathname !== "/passwort") {
      throw redirect({ to: "/passwort" });
    }
    return { me };
  },
});

const tenantRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: "/vereine/$tenantId",
  beforeLoad: ({ context, params }) => {
    const tenant = context.me.tenants.find((t) => t.id === params.tenantId);
    if (!tenant) {
      throw redirect({ to: "/" });
    }
    return { tenant };
  },
  component: TenantOutlet,
});

const platformRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: "/betrieb",
  beforeLoad: ({ context }) => {
    if (!context.me.user.operator) {
      throw redirect({ to: "/" });
    }
  },
});

const platformAppFunctionsRoute = createRoute({
  getParentRoute: () => platformRoute,
  path: "/app-funktionen",
  component: TenantAppFunctionsPage,
  validateSearch: (search: Record<string, unknown>): { verein?: string } => (typeof search.verein === "string" ? { verein: search.verein } : {}),
});

const onlyIf =
  (allowed: (tenant: Tenant) => boolean) =>
  ({ context }: { context: { tenant: Tenant } }) => {
    if (!allowed(context.tenant)) {
      throw redirect({ to: "/" });
    }
  };

const adminOnly = onlyIf((tenant) => tenant.admin);

const routeTree = rootRoute.addChildren([
  setupRoute,
  loginRoute,
  createRoute({ getParentRoute: () => rootRoute, path: "/umfrage/$tenantId", component: PublicSurveyPage }),
  authedRoute.addChildren([
    createRoute({ getParentRoute: () => authedRoute, path: "/", component: HomePage }),
    createRoute({
      getParentRoute: () => authedRoute,
      path: "/meine-aufgaben",
      component: MyWorkPage,
      validateSearch: parseMyWorkFilters,
      beforeLoad: ({ context }) => {
        if (!seesOwnWork(context.me.tenants)) {
          throw redirect({ to: "/" });
        }
      },
    }),
    createRoute({ getParentRoute: () => authedRoute, path: "/passwort", component: ChangePasswordPage }),
    createRoute({ getParentRoute: () => authedRoute, path: "/privat", component: PrivatePage, validateSearch: parseTaskFilters }),
    createRoute({
      getParentRoute: () => authedRoute,
      path: "/privat/$taskId",
      beforeLoad: ({ context: { me }, params }) => {
        throw redirect({ to: "/privat", search: { karte: me.privateTenantId && cardKey(me.privateTenantId, params.taskId) } });
      },
    }),
    createRoute({ getParentRoute: () => authedRoute, path: "/profil", component: ProfilePage }),
    createRoute({ getParentRoute: () => authedRoute, path: "/postfach/microsoft", component: MicrosoftReturnPage }),
    tenantRoute.addChildren([
      createRoute({
        getParentRoute: () => tenantRoute,
        path: "/uebersicht",
        component: DashboardPage,
        beforeLoad: async ({ context, params }) => {
          if (await startsWithSetup(context.queryClient, context.me, context.tenant)) {
            throw redirect({ to: "/vereine/$tenantId/einrichtung", params });
          }
        },
      }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/einrichtung", component: ClubSetupPage, validateSearch: validateSetupSearch, beforeLoad: adminOnly }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/bereiche", component: AreasPage }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/mitglieder", component: MembersPage, beforeLoad: onlyIf(canSeeMembers) }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/umfragen", component: SurveysPage, beforeLoad: onlyIf(canSeeSurveys), validateSearch: parseSurveyFilters }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/umfragen/neu", component: NewSurveyPage, beforeLoad: onlyIf((t) => canSeeSurveys(t) && canCreateSurveys(t)) }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/umfragen/$surveyId/bearbeiten", component: EditSurveyPage, beforeLoad: onlyIf((t) => canSeeSurveys(t) && canCreateSurveys(t)) }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/umfragen/$surveyId", component: SurveyPage, beforeLoad: onlyIf(canSeeSurveys), validateSearch: parseAnswerSearch }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/aufgaben", component: TasksPage, beforeLoad: onlyIf(canSeeTasks), validateSearch: parseTaskFilters }),
      createRoute({
        getParentRoute: () => tenantRoute,
        path: "/aufgaben/alle",
        validateSearch: parseTaskFilters,
        beforeLoad: ({ params, search }) => {
          throw redirect({ to: "/vereine/$tenantId/aufgaben", params, search: parseTaskFilters({ ...search, ansicht: "liste" }) });
        },
      }),
      createRoute({
        getParentRoute: () => tenantRoute,
        path: "/aufgaben/$taskId",
        beforeLoad: ({ params: { tenantId, taskId } }) => {
          throw redirect({ to: "/vereine/$tenantId/aufgaben", params: { tenantId }, search: { karte: cardKey(tenantId, taskId) } });
        },
      }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/prozesse", component: ProcessRunsPage, beforeLoad: onlyIf(canSeeProcesses), validateSearch: parseRunFilters }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/prozesse/$runId", component: ProcessRunPage, beforeLoad: onlyIf(canSeeProcesses) }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/konten", component: UsersPage, beforeLoad: adminOnly }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/ressorts", component: DepartmentsPage, beforeLoad: adminOnly }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/ressorts/$department", component: DepartmentPage, beforeLoad: adminOnly }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/kanaele", component: ChannelsPage, beforeLoad: onlyIf(canSeeChannelsPage) }),
      createRoute({ getParentRoute: () => tenantRoute, path: "/protokoll", component: AuditPage, beforeLoad: onlyIf((t) => can(t, "audit.read")) }),
    ]),
    platformRoute.addChildren([
      createRoute({
        getParentRoute: () => platformRoute,
        path: "/",
        beforeLoad: () => {
          throw redirect({ to: "/betrieb/vereine" });
        },
      }),
      createRoute({ getParentRoute: () => platformRoute, path: "/vereine", component: TenantsPage }),
      platformAppFunctionsRoute,
      createRoute({ getParentRoute: () => platformRoute, path: "/protokoll", component: PlatformAuditPage }),
      createRoute({ getParentRoute: () => platformRoute, path: "/status", component: StatusPage }),
    ]),
  ]),
]);

export function createAppRouter(queryClient: QueryClient, history?: RouterHistory) {
  let closesCard = false;
  const router = createRouter({
    routeTree,
    history,
    context: { queryClient },
    defaultPreload: "intent",
    // The page behind the window of a card has not moved. Restoring would put it to the top if it was scrolled before the router began to watch.
    scrollRestoration: () => !closesCard,
    defaultErrorComponent: RouteError,
  });
  router.subscribe("onBeforeLoad", ({ fromLocation: from, toLocation: to }) => {
    const karte = (search: { karte?: string }) => search.karte;
    closesCard = from?.pathname === to.pathname && !!karte(from.search) && !karte(to.search);
  });
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
