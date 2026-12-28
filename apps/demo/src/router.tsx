import { createRouter, redirect } from "@starling/router";
import { atom } from "nanostores";
import { Account } from "./Account";
import { CenteredPage } from "./CenteredPage";
import { ErrorPage } from "./ErrorPage";
import { Login } from "./Login";
import { NotFound } from "./NotFound";
import { account } from "./sync";
import { Todos } from "./Todos";

// The router takes its context as a store.
const $session = atom(account.session);
account.subscribe(() => $session.set(account.session));

export const router = createRouter({
  context: $session,
  notFound: NotFound,
  error: ErrorPage,

  // A session that ended can open every page: its todos are still here, and it can sign in again.
  routes: (route) => [
    route("", {
      guard: ({ context }) => {
        if (context.kind === "signed-out") return redirect("/sign-in");
      },
      children: (route) => [
        route("/", { component: Todos }),
        route("/account", { component: Account }),
      ],
    }),
    route("", {
      component: CenteredPage,
      children: (route) => [
        route("/sign-in", {
          guard: ({ context }) => {
            if (context.kind === "signed-in") return redirect("/");
          },
          component: Login,
        }),
      ],
    }),
  ],
});
