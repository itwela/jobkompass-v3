import { convexAuthNextjsMiddleware } from "@convex-dev/auth/nextjs/server";
 
export default convexAuthNextjsMiddleware();

export const config = {
  // Runs middleware on all routes except static assets and the Gmail OAuth
  // routes. /api/gmail/oauth must be excluded because convexAuthNextjsMiddleware
  // intercepts any GET request carrying a ?code= param (Accept: text/html),
  // treats it as its own OAuth/magic-link code exchange, strips the code, and
  // redirects — which ate Google's authorization code before the Gmail callback
  // could run (gmail_error=missing_code) and cleared the session cookies.
  // /api/auth/signin and /api/auth/callback are excluded for the same reason:
  // they are forwarded to the Convex backend (see rewrites in next.config.ts)
  // so Google sign-in runs on this domain, and Google's ?code= must reach the
  // backend untouched. POST /api/auth itself stays with this middleware.
  matcher: [
    "/((?!.*\\..*|_next|api/gmail/oauth|api/auth/signin|api/auth/callback).*)",
    "/",
    "/api/((?!gmail/oauth|auth/signin|auth/callback).*)",
    "/trpc(.*)",
  ],
};
