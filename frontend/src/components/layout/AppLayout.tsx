import { cookies } from "next/headers"
import { ReportProblem } from "@/components/ReportProblem"
import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getOrganization, getGroups, getFavoritePatients } from "@/lib/api"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { AppSidebar } from "./AppSidebar"
import { MobileTabBar } from "./MobileTabBar"
import { PatientSectionSwitcher } from "./PatientSectionSwitcher"
import { PatientMiniHeader } from "./PatientMiniHeader"
import { AppFooter } from "./AppFooter"
import { DocumentRunStatus } from "./DocumentRunStatus"
import { GettingStarted } from "@/components/getting-started/GettingStarted"

export async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  let orgName = "OpenAvisio"
  // ADR 046: a household hides the organisation machinery it will never use.
  let isHousehold = false
  try {
    const org = await getOrganization()
    orgName = org?.name ?? orgName
    isHousehold = org?.is_household ?? false
  } catch {}

  // a hosted Deployment is run by the operator: the customer's admin sees invitations and the audit log
  const hosted = process.env.HOSTED_SETUP === "true"

  const user = session?.user;

  let hasGroups = false
  try { hasGroups = (await getGroups()).length > 0 } catch {}

  let favorites: { id: string; given_name: string; family_name: string }[] = []
  try {
    favorites = await getFavoritePatients()
  } catch (e) {
    // The cookie is valid but the backend no longer knows the session (account
    // gone, database reset). Until the access token expired that showed "server
    // could not be reached" on every page; it means "log in again".
    if (String(e).includes("API error 401")) redirect("/login?error=SessionExpired")
  }

  // SidebarProvider writes the collapsed state to a cookie but never read it
  // back, so every navigation re-rendered the sidebar expanded.
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false"

  return (
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar orgName={orgName} userRole={user?.role} userName={user?.name ?? undefined} hasGroups={hasGroups} isHousehold={isHousehold} hosted={hosted} favorites={favorites} />
      <SidebarInset>
        {/* No chrome header — the collapse toggle now lives in the sidebar
            itself, and on mobile the bottom nav is the sole navigation (ADR 030) */}
        {/* flex column so the footer sits on the bottom edge of short pages
            instead of floating right underneath the content */}
        <div className="flex flex-1 min-h-0 flex-col overflow-y-auto">
          <div className="flex-1 p-4 sm:p-6 lg:px-8 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-6">
            {/* wide, but capped - full width ran away on wide monitors (#80) */}
            <div className="mx-auto max-w-[1200px] space-y-6">
              <PatientMiniHeader />
              <PatientSectionSwitcher />
              <DocumentRunStatus />
              {process.env.DEMO_MODE !== "true" && <GettingStarted />}
              {children}
            </div>
          </div>

          {/* ADR 046: a household's name is not who runs the instance */}
          <AppFooter orgName={isHousehold ? undefined : orgName} />
        </div>
      </SidebarInset>
      <ReportProblem />
      <MobileTabBar userRole={user?.role} userName={user?.name ?? undefined} hasGroups={hasGroups} isHousehold={isHousehold} hosted={hosted} favorites={favorites} />
    </SidebarProvider>
  )
}
