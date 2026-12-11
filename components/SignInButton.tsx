"use client";

import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { ReactNode } from "react";

/**
 * A reusable sign-in button that triggers LinkedIn OAuth directly.
 *
 * Drop-in replacement for `<Link href="/login">` or `<button onClick={...}>` anywhere
 * a sign-in action is needed. Accepts `className` and `children` so it can match any
 * visual style without duplicating the sign-in logic.
 *
 * `toLogin` (server-decided, while the payment-gateway reviewer login is on)
 * opens the /login chooser instead, so the reviewer form can be found. Only the
 * request-time home page sets it; static pages (blog) leave it off - see Footer.
 */
export default function SignInButton({
  children,
  className,
  toLogin = false,
}: {
  children: ReactNode;
  className?: string;
  toLogin?: boolean;
}) {
  const router = useRouter();
  return (
    <button
      onClick={() => (toLogin ? router.push("/login") : signIn("linkedin", { callbackUrl: "/dashboard" }))}
      className={className}
    >
      {children}
    </button>
  );
}
