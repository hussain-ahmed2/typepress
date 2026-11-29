/**
 * Dashboard Layout — Auth-protected shell for all admin pages.
 *
 * Uses shadcn Sidebar primitives for responsive navigation and a top header
 * trigger. AuthGuard prevents protected content flash by rendering children
 * only after session bootstrap confirms an authenticated user.
 */
import { AuthGuard } from "@/components/auth_guard";
import { AppSidebar } from "@/components/app_sidebar";
import { Separator } from "@/components/ui/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mx-2 h-4 shrink-0 data-vertical:self-center"
            />
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="truncate text-sm font-medium text-foreground">
                Admin
              </span>
            </div>
          </header>
          <div className="flex-1 p-8">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </AuthGuard>
  );
}
