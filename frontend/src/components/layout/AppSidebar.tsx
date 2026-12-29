"use client"

import {
  Home,
  Users,
  UsersRound,
  Shield,
  LogOut,
  Sun,
  Moon,
  Contrast,
  Settings,
  UserCog,
  Building2,
  UserPlus,
  ClipboardList,
  ScrollText,
  Bot,
  BadgeCheck,
  MonitorDot,
  Building,
  Share2,
  Star,
  ChevronsLeft,
  ChevronsRight,
  HeartHandshake,
  ChevronRight,
  ChevronsUpDown,
  User,
  UserRound,
  MessageCircleWarning,
} from "lucide-react"
import Image from "next/image"
import { usePathname } from "next/navigation"
import Link from "next/link"
import { Fragment, useEffect, useState } from "react"
import { PATIENT_SECTION_GROUPS, UNGROUPED_PATIENT_SECTIONS, sectionOf } from "@/lib/patientSections"
import { getPatient } from "@/lib/api"
import { useTheme } from "next-themes"
import { DocumentRunBadge } from "./DocumentRunStatus"
import { openProblemReport } from "@/components/ReportProblem"
import { useHighContrast } from "@/components/providers/HighContrastProvider"
import { signOut } from "next-auth/react"
import { useTranslations } from "next-intl"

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
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"

interface AppSidebarProps {
  orgName: string
  userRole?: string
  userName?: string
  hasGroups?: boolean
  isHousehold?: boolean
  hosted?: boolean
  favorites?: { id: string; given_name: string; family_name: string }[]
}

export function AppSidebar({ orgName, userRole, userName, hasGroups, isHousehold, hosted, favorites = [] }: AppSidebarProps) {
  const t = useTranslations("Nav")
  const tp = useTranslations("Patient")
  const pathname = usePathname()
  const { state, toggleSidebar } = useSidebar()
  const collapsed = state === "collapsed"
  const { resolvedTheme, setTheme } = useTheme()
  const { highContrast, toggle: toggleHighContrast } = useHighContrast()

  // Contextual patient nav (#77): while inside /patients/[id]/… show that
  // patient's sections above the global nav. Name is fetched client-side.
  const patientMatch = pathname.match(/^\/patients\/([^/]+)(?:\/|$)/)
  const patientId = patientMatch && patientMatch[1] !== "new" ? patientMatch[1] : null
  const [patientName, setPatientName] = useState<string | null>(null)
  useEffect(() => {
    if (!patientId) { setPatientName(null); return }
    let active = true
    getPatient(patientId)
      .then((p) => { if (active) setPatientName(`${p.given_name} ${p.family_name}`) })
      .catch(() => {})
    return () => { active = false }
  }, [patientId])

  // ADR 046: in a household there are no Groups, no Sharing Purposes and no
  // user management. Invitations stay — that is how the other parent gets in.
  const canShare = (userRole === "admin" || userRole === "manager") && !isHousehold && !hosted
  const showGroups = (canShare || hasGroups) && !isHousehold
  const navMain = [
    { href: "/", label: t("Home"), icon: Home, color: "text-teal-600 dark:text-teal-400" },
    { href: "/patients", label: t("Patients"), icon: Users, color: "text-amber-600 dark:text-amber-400" },
    ...(isHousehold && userRole === "admin" ? [{ href: "/family", label: t("Family"), icon: HeartHandshake, color: "text-rose-600 dark:text-rose-400" }] : []),
    ...(showGroups ? [{ href: "/group", label: t("Group"), icon: UsersRound, color: "text-sky-600 dark:text-sky-400" }] : []),
    ...(canShare ? [{ href: "/admin/sharing", label: t("DataSharing"), icon: Share2, color: "text-emerald-600 dark:text-emerald-400" }] : []),
    { href: "/settings", label: t("Settings"), icon: Settings, color: "text-slate-500 dark:text-slate-400" },
  ]

  const allAdminItems = [
    { href: "/admin/system", label: t("System"), icon: MonitorDot, color: "text-cyan-600 dark:text-cyan-400" },
    { href: "/admin/organization", label: t("Organization"), icon: Building, color: "text-indigo-600 dark:text-indigo-400" },
    ...(isHousehold ? [] : [
      { href: "/admin/users", label: t("Users"), icon: UserCog, color: "text-amber-600 dark:text-amber-400" },
      { href: "/admin/groups", label: t("Groups"), icon: Building2, color: "text-sky-600 dark:text-sky-400" },
    ]),
    { href: "/admin/invitations", label: t("Invitations"), icon: UserPlus, color: "text-emerald-600 dark:text-emerald-400" },
    { href: "/admin/audit", label: t("AuditLog"), icon: ClipboardList, color: "text-violet-600 dark:text-violet-400" },
    { href: "/admin/logs", label: t("Logs"), icon: ScrollText, color: "text-slate-500 dark:text-slate-400" },
    { href: "/admin/ollama", label: t("Ollama"), icon: Bot, color: "text-fuchsia-600 dark:text-fuchsia-400" },
    { href: "/admin/license", label: t("License"), icon: BadgeCheck, color: "text-lime-600 dark:text-lime-400" },
    { href: "/admin/data-governance", label: t("DataGovernance"), icon: Shield, color: "text-rose-600 dark:text-rose-400" },
  ]

  // ADR 052: a household's own pages live on "Familie"; what is left is the server, which on hosted is the operator's
  const familyPages = ["/admin/invitations", "/admin/audit"]
  const adminItems = isHousehold
    ? (hosted ? [] : allAdminItems.filter((i) => !familyPages.includes(i.href)))
    : hosted ? allAdminItems.filter((i) => familyPages.includes(i.href)) : allAdminItems

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href)

  // Azure-DevOps-style hubs: a coloured row that opens on a click — it takes
  // you to its first page — and lists its pages in grey beneath. Only the hub
  // you are in is open, so the menu stays short. Collapsed to icons the same
  // rows remain, as icons.
  type Hub = {
    key: string
    label: string
    Icon: typeof Home
    color: string
    pages: { href: string; label: string; Icon: typeof Home; badge?: boolean }[]
  }
  const hub = ({ key, label, Icon, color, pages }: Hub) => {
    const open = pages.some((p) => pathname.startsWith(p.href))
    const hasBadge = patientId && pages.some((p) => p.badge)
    return (
      <Fragment key={key}>
        <SidebarMenuItem>
          <SidebarMenuButton asChild tooltip={label} className={open ? "font-medium" : undefined}>
            <Link href={pages[0].href} aria-expanded={open} className="relative">
              <Icon className={color} />
              <span className="flex-1 truncate group-data-[collapsible=icon]/sidebar:hidden">{label}</span>
              {/* shut, the hub stands in for its Documents row */}
              {!open && hasBadge && <DocumentRunBadge patientId={patientId} dot={collapsed} />}
              <ChevronRight className={`text-sidebar-foreground/50 transition-transform group-data-[collapsible=icon]/sidebar:hidden ${open ? "rotate-90" : ""}`} />
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
        {open && (
          <li>
            <ul className="flex flex-col gap-1 rounded-md bg-sidebar-accent/40 py-1 pl-3 group-data-[collapsible=icon]/sidebar:pl-0">
              {pages.map((p) => (
                <SidebarMenuItem key={p.href}>
                  <SidebarMenuButton asChild isActive={pathname.startsWith(p.href)} tooltip={p.label} className="h-8">
                    <Link href={p.href} className="relative">
                      <p.Icon className="text-sidebar-foreground/60" />
                      <span className="flex-1 truncate group-data-[collapsible=icon]/sidebar:hidden">{p.label}</span>
                      {p.badge && patientId && <DocumentRunBadge patientId={patientId} dot={collapsed} />}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </ul>
          </li>
        )}
      </Fragment>
    )
  }

  const patientHubs: Hub[] = patientId
    ? PATIENT_SECTION_GROUPS.map((g) => ({
        key: g.key,
        label: t(g.key),
        Icon: g.Icon,
        color: g.color,
        pages: g.segments.map(sectionOf).map((sec) => ({
          href: `/patients/${patientId}/${sec.segment}`,
          label: tp(sec.key),
          Icon: sec.Icon,
          badge: sec.segment === "documents",
        })),
      }))
    : []
  const adminHub: Hub = {
    key: "admin",
    label: t(isHousehold ? "Server" : "Admin"),
    Icon: Shield,
    color: "text-rose-600 dark:text-rose-400",
    pages: adminItems.map((i) => ({ href: i.href, label: i.label, Icon: i.icon })),
  }

  const [userMenu, setUserMenu] = useState(false)

  return (
    <Sidebar collapsible="icon">
      {/* Brand header. The signet is square; collapsed, bound it by width so it
          fits the 3rem rail. */}
      <SidebarHeader>
        <div className="flex items-center gap-3 px-2 py-1.5 group-data-[collapsible=icon]/sidebar:px-0 group-data-[collapsible=icon]/sidebar:justify-center">
          <Image
            src="/logo.svg"
            alt="OpenAvisio"
            width={32}
            height={32}
            className="h-8 w-auto shrink-0 group-data-[collapsible=icon]/sidebar:h-auto group-data-[collapsible=icon]/sidebar:w-9 dark:hidden"
          />
          <Image
            src="/logo-dark.svg"
            alt="OpenAvisio"
            width={32}
            height={32}
            className="hidden h-8 w-auto shrink-0 group-data-[collapsible=icon]/sidebar:h-auto group-data-[collapsible=icon]/sidebar:w-9 dark:block"
          />
          <div className="grid flex-1 leading-tight group-data-[collapsible=icon]/sidebar:hidden">
            <span className="truncate text-sm font-semibold">{orgName}</span>
            <span className="truncate text-xs text-sidebar-foreground/60">{t("HealthPortal")}</span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        {/* Main nav */}
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {navMain.map((item) => (
                <Fragment key={item.href}>
                  {/* Settings is housekeeping, not a place you work — set it apart.
                      In an <li>: a <ul> may only contain <li>, and a bare <div> made
                      the browser hoist it out of the list. The DOM then differed from
                      the server HTML — hydration failed (React #418), the client
                      router died, and only every second click navigated. */}
                  {item.href === "/settings" && (
                    <li aria-hidden className="py-1">
                      <SidebarSeparator />
                    </li>
                  )}

                  <SidebarMenuItem>
                    <SidebarMenuButton asChild isActive={isActive(item.href)} tooltip={item.label}>
                      <Link href={item.href}>
                        <item.icon className={item.color} />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  {/* The patient you are in, then its hubs (#77). All of these
                      are <li> in the menu's <ul>: anything else gets hoisted out
                      by the browser, the DOM stops matching the server HTML,
                      hydration fails (React #418) and the client router never
                      takes over — only every second click navigated. */}
                  {item.href === "/patients" && patientId && (
                    <>
                      <SidebarMenuItem>
                        <SidebarMenuButton asChild isActive={pathname === `/patients/${patientId}`} tooltip={patientName ?? tp("Details")}>
                          <Link href={`/patients/${patientId}`}>
                            <UserRound className="text-sidebar-foreground/60" />
                            <span className="truncate font-medium">{patientName ?? tp("Details")}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      {UNGROUPED_PATIENT_SECTIONS.map((sec) => {
                        const href = `/patients/${patientId}/${sec.segment}`
                        return (
                          <SidebarMenuItem key={sec.segment}>
                            <SidebarMenuButton asChild isActive={pathname.startsWith(href)} tooltip={tp(sec.key)}>
                              <Link href={href}>
                                <sec.Icon className={sec.tint.replace(/bg-\S+\s/, "")} />
                                <span className="truncate group-data-[collapsible=icon]/sidebar:hidden">{tp(sec.key)}</span>
                              </Link>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        )
                      })}
                      {patientHubs.map(hub)}
                      <li aria-hidden className="py-1">
                        <SidebarSeparator />
                      </li>
                    </>
                  )}
                </Fragment>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {favorites.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>
              <Star className="mr-1.5 size-3 text-amber-500" fill="currentColor" />
              {t("Favorites")}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {favorites.map((p) => (
                  <SidebarMenuItem key={p.id}>
                    <SidebarMenuButton asChild isActive={isActive(`/patients/${p.id}`)} tooltip={`${p.given_name} ${p.family_name}`}>
                      <Link href={`/patients/${p.id}`}>
                        <Star className="text-amber-500" fill="currentColor" />
                        <span>{p.given_name} {p.family_name}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {/* Admin section */}
        {userRole === "admin" && adminItems.length > 0 && (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>{hub(adminHub)}</SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}
      </SidebarContent>

      {/* Footer */}
      <SidebarFooter>
        <SidebarSeparator />
        <SidebarMenu>
          {/* Azure-DevOps style: collapse sits at the bottom of the bar, as the
              last menu row — not floating in the content area beside it. */}
          <SidebarMenuItem>
            <SidebarMenuButton onClick={toggleSidebar} tooltip={t("Expand")}>
              {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
              <span>{t("Collapse")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {/* Theme, contrast and sign-out sit behind the user row: things you
              reach for once a week do not each need a line of their own. */}
          <SidebarMenuItem
            className="relative"
            onKeyDown={(e) => { if (e.key === "Escape") setUserMenu(false) }}
          >
            {userMenu && (
              <>
                {/* backdrop catches outside clicks */}
                <div className="fixed inset-0 z-40" onClick={() => setUserMenu(false)} />
                <div
                  role="menu"
                  aria-label={t("UserMenu")}
                  className="absolute bottom-full left-0 z-50 mb-1 w-56 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
                  onClick={() => setUserMenu(false)}
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-accent"
                    onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                  >
                    {/* both rendered, the class on <html> picks one: a branch on
                        resolvedTheme broke hydration in dark mode */}
                    <Sun className="hidden size-4 dark:block" />
                    <Moon className="size-4 dark:hidden" />
                    <span className="hidden dark:inline">{t("LightMode")}</span>
                    <span className="dark:hidden">{t("DarkMode")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-accent"
                    onClick={toggleHighContrast}
                  >
                    <Contrast className="size-4" />
                    <span>{highContrast ? t("StandardContrast") : t("HighContrast")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-accent"
                    onClick={() => openProblemReport()}
                  >
                    <MessageCircleWarning className="size-4" />
                    <span>{t("ReportProblem")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md p-2 text-left text-sm text-destructive hover:bg-destructive/10"
                    onClick={() => signOut({ callbackUrl: "/login" })}
                  >
                    <LogOut className="size-4" />
                    <span>{t("Logout")}</span>
                  </button>
                </div>
              </>
            )}
            <SidebarMenuButton
              aria-haspopup="menu"
              aria-expanded={userMenu}
              aria-label={t("UserMenu")}
              onClick={() => setUserMenu((o) => !o)}
              className="group-data-[collapsible=icon]/sidebar:px-0.5"
            >
              <Avatar className="size-7 shrink-0">
                <AvatarFallback className="text-xs bg-sidebar-accent text-sidebar-accent-foreground">
                  {userName ? userName.charAt(0).toUpperCase() : <User className="size-4" />}
                </AvatarFallback>
              </Avatar>
              <span className="flex-1 truncate text-xs text-sidebar-foreground/70 group-data-[collapsible=icon]/sidebar:hidden">{userName || t("UserMenu")}</span>
              <ChevronsUpDown className="text-sidebar-foreground/50 group-data-[collapsible=icon]/sidebar:hidden" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
