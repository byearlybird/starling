import { createRouter, pending, redirect } from "@sync/router";
import { Account } from "./Account";
import { ErrorPage } from "./ErrorPage";
import { Login } from "./Login";
import { NotFound } from "./NotFound";
import { CenteredPage } from "./CenteredPage";
import { $session } from "./session";

export const router = createRouter({
  context: $session,
  notFound: NotFound,
  error: ErrorPage,

  routes: (route) => [
    route("", {
      guard: ({ context }) => {
        if (context.kind === "loading") return pending();
        if (context.kind === "failed") throw context.error;
      },
      component: CenteredPage,
      children: (route) => [
        route("/", {
          guard: ({ context }) => {
            if (context.kind === "signed-out") return redirect("/sign-in");
          },
          component: Account,
        }),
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
