/**
 * AppSidebar — Dashboard navigation using shadcn/ui Sidebar primitives.
 *
 * Keeps the existing nav structure while using semantic sidebar tokens,
 * Lucide icons, and accessible active/focus states.
 */
"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  FileText,
  MessageSquare,
  Paintbrush,
  Image,
  Tags,
  Menu,
  Users,
  Settings,
  Store,
  LogOut,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useAppDispatch } from "@/lib/store";
import { logout_user } from "@/lib/slices/user_slice";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** Primary admin navigation items; order and routes are preserved. */
const nav_items: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/content", label: "Content", icon: FileText },
  { href: "/comments", label: "Comments", icon: MessageSquare },
  { href: "/builder", label: "Builder", icon: Paintbrush },
  { href: "/media", label: "Media", icon: Image },
  { href: "/taxonomy", label: "Taxonomy", icon: Tags },
  { href: "/menus", label: "Menus", icon: Menu },
  { href: "/users", label: "Users", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/marketplace", label: "Marketplace", icon: Store },
];

export function AppSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { setOpenMobile } = useSidebar();
  const [is_logging_out, set_is_logging_out] = useState(false);

  /** Log out on server, clear client auth state, then return to login. */
  async function handle_logout(): Promise<void> {
    set_is_logging_out(true);
    try {
      await dispatch(logout_user()).unwrap();
    } catch {
      // Reducer clears local auth state on rejection; still redirect to login.
    } finally {
      setOpenMobile(false);
      set_is_logging_out(false);
      router.replace("/login");
    }
  }

  return (
    <Sidebar collapsible="icon" aria-label="Main navigation">
      <SidebarHeader>
        <div className="px-2 py-2 group-data-[collapsible=icon]:px-0">
          <h1 className="text-xl font-bold text-sidebar-foreground group-data-[collapsible=icon]:hidden">
            Typepress
          </h1>
          <p className="text-sm text-sidebar-primary group-data-[collapsible=icon]:hidden">
            Admin Panel
          </p>
          <span className="hidden size-8 items-center justify-center rounded-md bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground group-data-[collapsible=icon]:inline-flex">
            T
          </span>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {nav_items.map((item) => {
                const is_active =
                  pathname === item.href ||
                  (item.href !== "/" && pathname.startsWith(item.href));
                const Icon = item.icon;

                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      render={<Link href={item.href} />}
                      isActive={is_active}
                      tooltip={item.label}
                      aria-current={is_active ? "page" : undefined}
                      onClick={() => setOpenMobile(false)}
                      className="focus-visible:ring-ring/50"
                    >
                      <Icon aria-hidden="true" />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              type="button"
              onClick={() => {
                void handle_logout();
              }}
              disabled={is_logging_out}
              tooltip="Logout"
              aria-label="Log out"
              className="focus-visible:ring-ring/50"
            >
              <LogOut aria-hidden="true" />
              <span>{is_logging_out ? "Logging out..." : "Logout"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
