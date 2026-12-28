import {
  createGuard,
  createRouter,
  pending,
  redirect,
} from "@byearlybird/router/react";
import { ErrorPage } from "./routes/error";
import { NotFound } from "./routes/not-found";
import { resetPage } from "./routes/reset-password";
import { signInPage } from "./routes/sign-in";
import { userPage } from "./routes/user";
import { usersIndexPage } from "./routes/users-index";
import { usersLayout } from "./routes/users-layout";
import { $session, type Session } from "./session";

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
    resetPage.at("/admin/reset"),
    sessionKnown.wrap([
      signedOutOnly.wrap([signInPage.at("/admin/sign-in")]),
      signedInOnly.wrap([
        usersLayout.wrap([
          usersIndexPage.at("/admin"),
          userPage.at("/admin/users/:id"),
        ]),
      ]),
    ]),
  ],
});
