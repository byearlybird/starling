import {
  createGuard,
  createRouter,
  pending,
  redirect,
} from "@byearlybird/router/react";
import { BASE_PATH } from "./base-path";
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

export const router = createRouter({
  base: BASE_PATH,
  context: $session,
  notFound: NotFound,
  error: ErrorPage,

  routes: [
    // For users, so it needs no admin session, and its path doesn't say "admin".
    resetPage.at("/auth/reset"),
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
