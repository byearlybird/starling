import {
  createGuard,
  createLayout,
  createPage,
  createRouter,
  redirect,
} from "@byearlybird/router/react";
import type { Session } from "@byearlybird/starling-client";
import { Account } from "./Account";
import { CenteredPage } from "./CenteredPage";
import { ErrorPage } from "./ErrorPage";
import { Login } from "./Login";
import { NotFound } from "./NotFound";
import { account } from "./sync";
import { Todos } from "./Todos";

// A session that ended can open every page: its todos are still here, and it can sign in again.
const requireAccount = createGuard<Session>(({ context }) => {
  if (context.kind === "signed-out") return redirect("/sign-in");
});

const signedInGoesHome = createGuard<Session>(({ context }) => {
  if (context.kind === "signed-in") return redirect("/");
});

const centeredLayout = createLayout({ component: CenteredPage });

export const router = createRouter({
  context: { get: () => account.session, subscribe: account.subscribe },
  notFound: NotFound,
  error: ErrorPage,

  routes: [
    requireAccount.wrap([
      createPage("/", { component: Todos }),
      createPage("/account", { component: Account }),
    ]),
    signedInGoesHome.wrap([
      centeredLayout.wrap([createPage("/sign-in", { component: Login })]),
    ]),
  ],
});
