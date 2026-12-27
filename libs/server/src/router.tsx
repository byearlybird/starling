import { createRouter, pending, redirect } from "@sync/router";
import { api } from "./client";
import { ErrorPage } from "./ErrorPage";
import { NotFound } from "./NotFound";
import { readReset, ResetPassword } from "./ResetPassword";
import { $session } from "./session";
import { SignIn } from "./SignIn";
import { UserPage } from "./UserPage";
import { NoUserOpen, UsersLayout } from "./UsersLayout";

export const router = createRouter({
  context: $session,
  notFound: NotFound,
  error: ErrorPage,

  routes: (route) => [
    // The app that serves the dashboard keeps every other path for itself.
    route("/admin", {
      children: (route) => [
        // For users, so it needs no admin session.
        route("/reset", { loader: readReset, component: ResetPassword }),
        route("", {
          guard: ({ context }) => {
            if (context.kind === "loading") return pending();
            if (context.kind === "failed") throw context.error;
          },
          children: (route) => [
            route("/sign-in", {
              guard: ({ context }) => {
                if (context.kind === "signed-in") return redirect("/admin");
              },
              component: SignIn,
            }),

            route("", {
              guard: ({ context }) => {
                if (context.kind === "signed-out") return redirect("/admin/sign-in");
              },
              children: (route) => [
                route("", {
                  loader: async () => (await api.admin.users.list()).users,
                  component: UsersLayout,
                  children: (route) => [
                    route("/", { component: NoUserOpen }),
                    route("/users/:id", {
                      search: ({ collection }) => ({ collection }),
                      loader: ({ params }) => api.admin.users.read(params),
                      component: UserPage,
                    }),
                    route("/users/:id/databases/:database", {
                      search: ({ collection }) => ({ collection }),
                      loader: ({ params }) => api.admin.users.read(params),
                      component: UserPage,
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  ],
});
