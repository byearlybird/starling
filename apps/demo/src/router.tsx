import { createGuard, createRouter, redirect } from "@byearlybird/router/react";
import type { Session } from "@byearlybird/starling-client";
import { accountPage } from "./routes/account";
import { ErrorPage } from "./routes/error";
import { NotFound } from "./routes/not-found";
import { signInPage } from "./routes/sign-in";
import { todosPage } from "./routes/todos";
import { account } from "./sync";

// A session that ended can open every page: its todos are still here, and it can sign in again.
const requireAccount = createGuard<Session>(({ context }) => {
  if (context.kind === "signed-out") return redirect("/sign-in");
});

const signedInGoesHome = createGuard<Session>(({ context }) => {
  if (context.kind === "signed-in") return redirect("/");
});

export const router = createRouter({
  context: { get: () => account.session, subscribe: account.subscribe },
  notFound: NotFound,
  error: ErrorPage,

  routes: [
    requireAccount.wrap([todosPage.at("/"), accountPage.at("/account")]),
    signedInGoesHome.wrap([signInPage.at("/sign-in")]),
  ],
});
