import { NextAuthOptions } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import LinkedInProvider from "next-auth/providers/linkedin";
import { prisma } from "@/lib/prisma";
import { linkedInDisplayName, syncLinkedInProfile } from "@/lib/linkedin";
import { isLifetimeFreeEmail, ensureLifetimeSubscription } from "@/lib/subscription-check";
import { reviewLoginProviders } from "@/lib/review-login";

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as NextAuthOptions["adapter"],
  providers: [
    LinkedInProvider({
      clientId: process.env.LINKEDIN_CLIENT_ID!,
      clientSecret: process.env.LINKEDIN_CLIENT_SECRET!,
      client: { token_endpoint_auth_method: "client_secret_post" },
      wellKnown:
        "https://www.linkedin.com/oauth/.well-known/openid-configuration",
      // Added w_member_social for auto-posting capability
      authorization: { params: { scope: "openid profile email w_member_social" } },
      profile(profile) {
        return {
          id: profile.sub,
          name: linkedInDisplayName(profile),
          email: profile.email,
          image: profile.picture,
          // Note: linkedinId is set via syncLinkedInProfile in signIn callback
        };
      },
    }),
    // Razorpay's website review needs a username + password. Empty unless both
    // REVIEW_LOGIN_* env vars are set - see lib/review-login.ts. The callbacks
    // below need nothing extra for it: signIn's LinkedIn work is provider-gated,
    // and authorize() creates the Subscription row before jwt runs, so the
    // Free-plan row created there is never written for the reviewer.
    ...reviewLoginProviders(),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "linkedin") {
        // Repair a name stored as "Priya undefined" before single names were
        // handled. The name is only written at the first sign-in otherwise.
        if (profile && user.name && /\bundefined\b/.test(user.name)) {
          try {
            await prisma.user.updateMany({
              where: { id: user.id, name: user.name },
              data: { name: linkedInDisplayName(profile) },
            });
          } catch (err) {
            console.error("LinkedIn name repair failed:", err);
          }
        }

        // Persist the freshly-issued OAuth tokens on every sign-in. NextAuth's
        // adapter only writes account tokens when an account is FIRST linked, so
        // without this an existing user's stored access_token is never updated on
        // re-login. Because this LinkedIn app receives no refresh_token, once the
        // saved token is revoked or expires the stale token just stayed in the DB -
        // so even "sign out / sign in" couldn't recover. updateMany targets the
        // unique (provider, providerAccountId) row: a no-op for brand-new accounts
        // (the adapter writes those) and a token refresh for returning users.
        if (account.access_token && account.providerAccountId) {
          try {
            await prisma.account.updateMany({
              where: {
                provider: "linkedin",
                providerAccountId: account.providerAccountId,
              },
              data: {
                access_token: account.access_token,
                expires_at:
                  typeof account.expires_at === "number" ? account.expires_at : null,
                token_type: account.token_type ?? null,
                scope: account.scope ?? null,
                id_token: account.id_token ?? null,
                // LinkedIn only returns a refresh_token for MDP-approved apps; keep
                // the existing value when none comes back instead of nulling it.
                ...(account.refresh_token ? { refresh_token: account.refresh_token } : {}),
              },
            });
          } catch (err) {
            console.error("LinkedIn token persist failed:", err);
          }
        }

        // Sync LinkedIn profile data
        if (account.access_token) {
          try {
            await syncLinkedInProfile(user.id, account.access_token);
          } catch (err) {
            console.error("LinkedIn profile sync failed:", err);
          }
        }
      }
      return true;
    },
    async jwt({ token, user }) {
      // Set uid on initial sign-in
      if (user) {
        token.uid = user.id;
      }
      // Always fetch fresh data from DB so role/subscription changes take effect immediately
      const uid = (token.uid as string) ?? user?.id;
      let deleted = false;
      if (uid) {
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: uid },
            include: { subscription: true },
          });

          // The account is gone (deleted here, on another device, or by an admin).
          if (!dbUser) {
            deleted = true;
          }

          if (dbUser) {
            // ── Lifetime free subscription for qualifying email domains ──
            // @testriq.com and @cinutedigital.com users get permanent free access.
            // This runs on every JWT refresh, so even existing users are auto-upgraded.
            if (isLifetimeFreeEmail(dbUser.email)) {
              const wasUpgraded = await ensureLifetimeSubscription(uid);
              if (wasUpgraded) {
                // Re-fetch subscription after upgrade
                dbUser.subscription = await prisma.subscription.findUnique({
                  where: { userId: uid },
                });
              }
            }
            // ── End lifetime free check ──

            // Auto-create the Free plan row if missing (normal users only).
            // There is no trial: a new account starts on the Free plan, with
            // no end date. The row is what holds the 30-day post counter.
            if (dbUser && !dbUser.subscription) {
              try {
                dbUser.subscription = await prisma.subscription.upsert({
                  where: { userId: uid },
                  create: {
                    userId: uid,
                    status: "free",
                    currency: "INR",
                  },
                  update: {},
                });
                console.log(`Created Free plan row for user ${uid} in JWT callback`);
              } catch (err) {
                console.error("Failed to upsert the Free plan row in JWT:", err);
              }
            }

            token.uid = uid;
            token.role = dbUser?.role ?? "user";
            token.onboardingCompleted = dbUser?.onboardingCompleted ?? false;
            token.subscriptionStatus = dbUser?.subscription?.status ?? "none";
            token.trialEnd = dbUser?.subscription?.trialEnd?.toISOString() ?? null;
            // Lets a reader of the cookie apply the same period-end rule as the
            // DB guards (lib/entitlement.ts) instead of trusting "active" forever.
            token.currentPeriodEnd = dbUser?.subscription?.currentPeriodEnd?.toISOString() ?? null;
          }
        } catch (err) {
          console.error("JWT callback DB fetch error:", err);
        }
      }
      // A deleted account's cookie used to keep a session with no user id
      // (encode() overwrites the exp: 0 that was meant to end it). Pages read
      // that as signed in, the dashboard threw, and the browser was stuck
      // between the 500 page and redirects until its cookies were cleared.
      // Throwing here makes NextAuth drop the session and clear its cookie
      // (core/routes/session.js), so the browser is simply signed out.
      if (deleted) throw new Error("UserNotFound: this account no longer exists");
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.uid as string;
        session.user.role = (token.role as string) ?? "user";
        session.user.onboardingCompleted = token.onboardingCompleted as boolean;
        session.user.subscriptionStatus = token.subscriptionStatus as string;
        session.user.trialEnd = (token.trialEnd as string | null) ?? null;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  // JWT strategy: allows middleware to read token claims without DB hit
  // maxAge: 24 hours - forces re-authentication daily for security
  session: { strategy: "jwt", maxAge: 24 * 60 * 60 },
};

// Extend next-auth types
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      onboardingCompleted?: boolean;
      subscriptionStatus?: string;
      trialEnd?: string | null;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: string;
    onboardingCompleted?: boolean;
    subscriptionStatus?: string;
    trialEnd?: string | null;
    currentPeriodEnd?: string | null;
  }
}
