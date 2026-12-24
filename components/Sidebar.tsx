"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutDashboard,
  Calendar,
  FileText,
  BarChart3,
  Mail,
  Settings,
  LifeBuoy,
  LogOut,
  Loader2,
  Shield,
  Moon,
  Sun,
  Menu,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ProfileCompletionRing from "@/components/ProfileCompletionRing";
import { useTheme } from "@/components/ThemeProvider";
import { usePlan } from "@/components/PlanProvider";
import { openUpgradeDialog } from "@/lib/pro-gate";

const navItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/calendar", label: "Content Calendar", icon: Calendar },
  { href: "/posts", label: "Posts", icon: FileText },
  // pro: a Content Pro page. A Free account still opens it (the page explains
  // the plan), so the link is only tagged, never disabled.
  { href: "/analytics", label: "Analytics", icon: BarChart3, pro: true },
  { href: "/newsletter", label: "Newsletter", icon: Mail, pro: true },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/support", label: "Help & Support", icon: LifeBuoy },
];

interface SidebarProps {
  user: {
    name?: string | null;
    email?: string | null;
    image?: string | null;
    role?: string;
  };
  /** Unread, unexpired admin replies - badged on the Support link. */
  supportUnread?: number;
  /** 0-100 from assessProfile(), drawn as a ring around the avatar. */
  profileCompletion?: number;
}

export default function Sidebar({ user, supportUnread = 0, profileCompletion = 100 }: SidebarProps) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  // From the dashboard layout's PlanProvider. Everything plan-related below is
  // drawn for a Free account only; on Content Pro the sidebar is unchanged.
  const { isFree } = usePlan();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // Below lg the sidebar is a drawer behind a menu button in a top bar; a
  // 288px column left a phone about 90px for the page itself.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  // A link in the drawer navigates: close it so the new page is visible.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // Escape closes the drawer, but answers the sign-out confirmation first
  // when that is on top of it.
  useEffect(() => {
    if (!drawerOpen || confirmSignOut) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen, confirmSignOut]);

  useEffect(() => {
    if (!drawerOpen) return;
    // Grown past lg (a tablet rotated): the column is back, so the drawer goes.
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => {
      if (wide.matches) setDrawerOpen(false);
    };
    wide.addEventListener("change", onWide);
    // The page behind must not scroll under the open drawer.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const button = menuButton.current;
    return () => {
      wide.removeEventListener("change", onWide);
      document.body.style.overflow = prev;
      // Back to the button that opened it, as a dialog should.
      if (button && !wide.matches) button.focus();
    };
  }, [drawerOpen]);

  // Escape closes the confirmation, but not while the sign-out is already in
  // flight - dismissing it then would leave the page looking signed in.
  useEffect(() => {
    if (!confirmSignOut) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !signingOut) setConfirmSignOut(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmSignOut, signingOut]);

  // The same contents serve the desktop column and the phone drawer.
  const contents = (
    <>
      {/* Logo */}
      <div className="flex h-20 flex-shrink-0 items-center justify-center border-b border-edge-soft px-4">
        <Link href="/dashboard" className="ring-focus flex items-center rounded-control">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {/* Width-driven so the mark scales with the sidebar rather than being
              pinned to a height. */}
          <img src="/logo.png" alt="Kruti.io" className="h-auto w-[168px]" />
        </Link>
      </div>

      {/* User */}
      <div className="border-b border-edge-soft px-3 py-2.5">
        <div className="flex items-center gap-3 rounded-control px-2 py-1">
          <ProfileCompletionRing
            src={user.image}
            name={user.name}
            percent={profileCompletion}
            size={44}
          />
          <div className="flex-1 min-w-0">
            <p className="truncate text-[14.5px] font-semibold text-text">{user.name}</p>
            <p className="truncate text-[12.5px] text-text-3">{user.email}</p>
            {/* The ring alone shows there is something left; this says how much
                and goes straight to the screen that fixes it. */}
            {profileCompletion >= 100 ? (
              <p className="mt-0.5 text-[11.5px] font-semibold text-ok">Profile complete</p>
            ) : (
              <Link
                href="/onboarding"
                className="mt-0.5 inline-block text-[11.5px] font-semibold text-brand hover:underline"
              >
                Profile {profileCompletion}% - finish it
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-3">
        {navItems.map((item) => {
          const active =
            item.href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "ring-focus relative flex h-10 items-center gap-3 rounded-control px-3 text-[13.5px] font-medium transition-colors",
                active
                  ? "bg-brand-tint text-brand"
                  : "text-text-2 hover:bg-card-muted hover:text-text"
              )}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-brand"
                />
              )}
              <item.icon className="h-[17px] w-[17px] flex-shrink-0" />
              {item.label}
              {isFree && item.pro && (
                <span className="ml-auto rounded-full bg-brand-tint px-1.5 py-0.5 text-[10px] font-bold text-brand">
                  Pro
                </span>
              )}
              {item.href === "/support" && supportUnread > 0 && (
                <span className="nums ml-auto min-w-[18px] rounded-full bg-brand px-1.5 py-0.5 text-center text-[10px] font-bold text-white">
                  {supportUnread}
                </span>
              )}
            </Link>
          );
        })}

        {/* Admin link */}
        {user.role === "admin" && (
          <>
            <div className="my-2 border-t border-edge-soft" />
            <Link
              href="/admin"
              className={cn(
                "ring-focus flex h-10 items-center gap-3 rounded-control px-3 text-[13.5px] font-medium transition-colors",
                pathname.startsWith("/admin")
                  ? "bg-bad-tint text-bad"
                  : "text-text-2 hover:bg-card-muted hover:text-text"
              )}
            >
              <Shield className="h-[17px] w-[17px] flex-shrink-0" />
              Admin Panel
            </Link>
          </>
        )}
      </nav>

      {/* Free plan only: which plan this is, and the way to Content Pro. */}
      {isFree && (
        <div className="flex-shrink-0 border-t border-edge-soft px-3 py-2.5">
          <div className="rounded-control bg-card-muted px-3 py-2.5">
            <p className="text-[12.5px] font-semibold text-text">Free plan</p>
            <button
              type="button"
              onClick={() => {
                // Close the phone drawer first: left open under the dialog, one
                // Escape would close both and leave page scrolling locked.
                setDrawerOpen(false);
                openUpgradeDialog();
              }}
              className="ring-focus mt-2 flex h-9 w-full items-center justify-center rounded-control bg-brand px-3 text-[13px] font-semibold text-white transition-colors hover:bg-brand-hover"
            >
              Upgrade to Content Pro
            </button>
          </div>
        </div>
      )}

      {/* Bottom section: Dark mode + Sign out */}
      <div className="flex-shrink-0 space-y-1 border-t border-edge-soft px-3 py-2.5">
        <button
          onClick={toggleTheme}
          className="ring-focus flex h-10 w-full items-center gap-3 rounded-control px-3 text-[13.5px] font-medium text-text-2 transition-colors hover:bg-card-muted hover:text-text"
        >
          {theme === "dark" ? <Sun className="h-[17px] w-[17px]" /> : <Moon className="h-[17px] w-[17px]" />}
          {theme === "dark" ? "Light Mode" : "Dark Mode"}
        </button>
        <button
          onClick={() => setConfirmSignOut(true)}
          className="ring-focus flex h-10 w-full items-center gap-3 rounded-control px-3 text-[13.5px] font-medium text-text-2 transition-colors hover:bg-card-muted hover:text-text"
        >
          <LogOut className="h-[17px] w-[17px]" />
          Sign Out
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Phone and tablet: a top bar with the menu button. */}
      <header className="flex h-14 flex-shrink-0 items-center justify-between border-b border-edge bg-card px-4 lg:hidden">
        <Link href="/dashboard" className="ring-focus flex items-center rounded-control">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Kruti.io" className="h-auto w-[120px]" />
        </Link>
        <button
          ref={menuButton}
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open menu"
          aria-expanded={drawerOpen}
          aria-controls="app-drawer"
          className="ring-focus flex h-10 items-center gap-2 rounded-control border border-edge px-3 text-[13.5px] font-medium text-text-2 transition-colors hover:bg-card-muted hover:text-text"
        >
          <Menu className="h-[18px] w-[18px]" />
          Menu
        </button>
      </header>

      {/* Desktop: the fixed column. */}
      <aside className="hidden w-[288px] flex-shrink-0 flex-col border-r border-edge bg-card lg:flex">
        {contents}
      </aside>

      {drawerOpen && (
        <div
          className="fixed inset-0 z-[70] lg:hidden"
          role="presentation"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside
            id="app-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="relative flex h-full w-[288px] max-w-[85vw] flex-col border-r border-edge bg-card shadow-lift-lg"
            // A link to the page already open (Posts while on a filtered Posts
            // view) does not change the path, so close on any link tap too.
            onClick={(e) => {
              if ((e.target as Element).closest("a")) setDrawerOpen(false);
            }}
          >
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              autoFocus
              className="ring-focus absolute right-2 top-2 z-10 rounded-control p-2 text-text-3 transition-colors hover:bg-card-muted hover:text-text"
            >
              <X className="h-5 w-5" />
            </button>
            {contents}
          </aside>
        </div>
      )}

      {/* Signing out took one click and there is no undo - LinkedIn is the only
          way back in. */}
      {confirmSignOut && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
          onClick={() => !signingOut && setConfirmSignOut(false)}
          role="presentation"
        >
          <div
            className="w-full max-w-sm space-y-4 rounded-card bg-card p-6 shadow-lift-lg"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="signout-title"
          >
            <h3 id="signout-title" className="font-display text-lg font-bold text-text">
              Sign out of Kruti?
            </h3>
            <p className="text-sm leading-relaxed text-text-2">
              Anything you have saved stays where it is. You will need to sign in with
              LinkedIn again to get back in.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmSignOut(false)}
                className="ring-focus h-9 rounded-control border border-edge px-4 text-sm font-medium text-text-2 transition-colors hover:border-brand-edge hover:text-text"
              >
                Stay signed in
              </button>
              <button
                onClick={() => {
                  setSigningOut(true);
                  signOut({ callbackUrl: "/" });
                }}
                disabled={signingOut}
                className="ring-focus flex h-9 items-center gap-2 rounded-control bg-bad px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-70"
              >
                {signingOut && <Loader2 className="h-4 w-4 animate-spin" />}
                {signingOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
