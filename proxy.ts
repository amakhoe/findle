import { clerkMiddleware } from "@clerk/nextjs/server";

// O proxy só disponibiliza a sessão do Clerk. A proteção é feita em cada
// página, Server Action e Route Handler (lib/auth.ts) e, por último, pelo
// RLS no Supabase.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
