import {
  createGuard,
  createPage,
  createRouter,
  pending,
  redirect,
} from "@byearlybird/router/react";
import { ErrorPage } from "./ErrorPage";
import { NotFound } from "./NotFound";
import { resetPage } from "./ResetPassword";
import { $session, type Session } from "./session";
import { SignIn } from "./SignIn";
import { userDatabasePage, userPage } from "./UserPage";
import { NoUserOpen, usersLayout } from "./UsersLayout";

const sessionKnown = createGuard<Session>(({ context }) => {
  if (context.kind === "loading") return pending();
  if (context.kind === "failed") throw context.error;
});

const signedOutOnly = createGuard<Session>(({ context }) => {
  if (context.kind === "signed-in") return redirect("/admin");
});

const signedInOnly = createGuard<Session>(({ context }) => {
  if (context.kind === "signed-out") return redirect("/admin/sign-in");
});

/** The app that serves the dashboard keeps every path outside `/admin` for itself. */
export const router = createRouter({
  context: $session,
  notFound: NotFound,
  error: ErrorPage,

  routes: [
    // For users, so it needs no admin session.
    resetPage,
    sessionKnown.wrap([
      signedOutOnly.wrap([createPage("/admin/sign-in", { component: SignIn })]),
      signedInOnly.wrap([
        usersLayout.wrap([
          createPage("/admin", { component: NoUserOpen }),
          userPage,
          userDatabasePage,
        ]),
      ]),
    ]),
  ],
});
