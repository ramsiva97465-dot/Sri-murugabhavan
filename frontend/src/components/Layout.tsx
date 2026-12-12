import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3,
  Boxes,
  Calendar,
  CalendarHeart,
  ChevronRight,
  Home,
  LayoutGrid,
  Lock,
  LogOut,
  Receipt,
  Settings,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TamilCalendarModal } from './TamilCalendarModal';

interface NavItem {
  to: string;
  label: string;
  matchPaths?: string[];
}

const DESKTOP_PRIMARY_ITEMS: NavItem[] = [
  { to: '/', label: 'Home' },
  { to: '/expenses', label: 'Expenses' },
  {
    to: '/staff-attendance',
    label: 'Attendance',
    matchPaths: ['/staff-attendance', '/staff', '/attendance'],
  },
];

interface MoreNavItem extends NavItem {
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

const MORE_GROUPS: Array<{ title: string; items: MoreNavItem[] }> = [
  {
    title: 'Operations & Kitchen · சமையல் & செயல்பாடு',
    items: [
      {
        to: '/functions',
        label: 'Function Orders · விசேஷ ஆர்டர்',
        subtitle: 'Bookings, events & catering',
        icon: CalendarHeart,
      },
      {
        to: '/stock',
        label: 'Stock & Inventory · சரக்கு & இருப்பு',
        subtitle: 'பொருட்கள் & இருப்பு விவரம்',
        icon: Boxes,
      },
      {
        to: '/meals',
        label: 'Meal Menu · உணவு வகைகள்',
        subtitle: 'Breakfast, lunch & dinner items',
        icon: UtensilsCrossed,
        matchPaths: ['/meals', '/recipes-meals'],
      },
    ],
  },
  {
    title: 'Finance & Reports · கணக்கு & அறிக்கை',
    items: [
      {
        to: '/closing',
        label: 'Daily Closing · தினசரி கணக்கு',
        subtitle: 'வருவாய் கணக்கு & session closing',
        icon: Lock,
      },
      {
        to: '/reports',
        label: 'Reports · அறிக்கைகள்',
        subtitle: 'Daily, weekly & monthly',
        icon: BarChart3,
      },
    ],
  },
  {
    title: 'System · அமைப்புகள்',
    items: [
      {
        to: '/settings',
        label: 'Settings · அமைப்புகள்',
        subtitle: 'Restaurant, WhatsApp & categories',
        icon: Settings,
      },
    ],
  },
];

const MORE_ITEMS: NavItem[] = MORE_GROUPS.flatMap((g) => g.items);

const MOBILE_PRIMARY_TABS: Array<{
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/staff-attendance', label: 'Attendance', icon: Users },
];

const MOBILE_PRIMARY_PATHS = new Set(MOBILE_PRIMARY_TABS.map((t) => t.to));

function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.to === '/') return pathname === '/';
  const paths = item.matchPaths ?? [item.to];
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function Layout() {
  const { auth, logout } = useAuth();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [moreOpen]);

  const isMoreActive = !MOBILE_PRIMARY_PATHS.has(location.pathname);

  return (
    <div className="flex min-h-screen bg-ember-bg text-ember-text">
      {/* Mobile clean top app bar */}
      <header className="no-print fixed inset-x-0 top-0 z-30 flex h-[60px] items-center justify-between border-b border-ember-primary-hover bg-ember-primary px-4 pt-[env(safe-area-inset-top)] lg:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-ember-primary ring-2 ring-ember-cream/80">
            <img
              src="/muruga-emblem.jpg"
              alt="Sri Murugabhavan emblem"
              className="h-full w-full scale-[1.26] object-cover"
            />
          </div>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[15px] font-semibold tracking-tight text-white">
              {auth?.restaurant.name ?? 'Sri Murugabhavan'}
            </p>
            {auth?.restaurant.tamilName && (
              <p className="truncate text-[11px] font-medium text-ember-cream">
                {auth.restaurant.tamilName}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCalendarOpen(true)}
            aria-label="Open Tamil and Veg Rush Calendar"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/25 active:scale-95"
          >
            <Calendar className="h-3 w-3 shrink-0 text-ember-cream" />
            <span>
              {new Date().toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </span>
          </button>
        </div>
      </header>

      {/* Desktop Sidebar (simple flat list matching bottom nav + 9 More items) */}
      <aside className="no-print hidden w-60 shrink-0 flex-col border-r border-ember-border bg-ember-card lg:flex">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-ember-primary ring-2 ring-ember-border">
            <img
              src="/muruga-emblem.jpg"
              alt="Sri Murugabhavan emblem"
              className="h-full w-full scale-[1.26] object-cover"
            />
          </div>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-base font-semibold tracking-tight text-ember-text">
              {auth?.restaurant.name ?? 'Sri Murugabhavan'}
            </p>
            {auth?.restaurant.tamilName && (
              <p className="truncate text-[11px] font-medium text-ember-primary">
                {auth.restaurant.tamilName}
              </p>
            )}
          </div>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2" aria-label="Main navigation">
          <div className="space-y-0.5">
            {DESKTOP_PRIMARY_ITEMS.map((item) => {
              const active = isNavItemActive(location.pathname, item);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={`flex items-center rounded-lg px-3 py-2 text-sm transition-colors ${
                    active
                      ? 'bg-ember-cream/80 font-semibold text-ember-primary'
                      : 'font-medium text-ember-text hover:bg-ember-cream/40'
                  }`}
                >
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>

          <div className="space-y-0.5 border-t border-ember-border/70 pt-4">
            {MORE_ITEMS.map((item) => {
              const active = isNavItemActive(location.pathname, item);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={`flex items-center rounded-lg px-3 py-2 text-sm transition-colors ${
                    active
                      ? 'bg-ember-cream/80 font-semibold text-ember-primary'
                      : 'font-medium text-ember-muted hover:bg-ember-cream/40 hover:text-ember-text'
                  }`}
                >
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>

        <div className="border-t border-ember-border/80 px-4 py-4">
          <p className="truncate text-xs font-medium text-ember-text">{auth?.owner.fullName}</p>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-ember-muted hover:text-ember-primary"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="w-full min-w-0 flex-1 overflow-x-hidden bg-ember-bg px-4 pb-[calc(5.75rem+env(safe-area-inset-bottom))] pt-[calc(4.5rem+env(safe-area-inset-top))] sm:px-6 lg:px-8 lg:pb-12 lg:pt-6">
        <div className="no-print mb-6 hidden items-center justify-between border-b border-ember-border pb-3 lg:flex">
          <div className="flex items-center gap-2 text-xs font-semibold text-ember-muted">
            <span className="inline-block h-2 w-2 rounded-full bg-ember-success" />
            <span>{auth?.restaurant.name ?? 'Sri Murugabhavan'} Operations Console</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCalendarOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ember-border bg-ember-card px-2.5 py-1 text-xs font-medium text-ember-muted transition-colors hover:border-ember-primary/40 hover:text-ember-primary"
            >
              <Calendar className="h-3.5 w-3.5 text-ember-primary" />
              <span>
                {new Date().toLocaleDateString('en-IN', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}
              </span>
            </button>
          </div>
        </div>
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar (5 items: Home, Food, Expenses, Attendance, More) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-ember-border/80 bg-ember-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:hidden"
      >
        <div className="grid grid-cols-4 px-1 py-1">
          {MOBILE_PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === '/'}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  `flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] transition-colors ${
                    isActive
                      ? 'font-semibold text-ember-primary'
                      : 'font-medium text-ember-muted hover:text-ember-text'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                        isActive ? 'bg-ember-cream/80 text-ember-primary' : ''
                      }`}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" />
                    </span>
                    <span className="truncate">{tab.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-label="Open more modules"
            aria-expanded={moreOpen}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] transition-colors ${
              isMoreActive || moreOpen
                ? 'font-semibold text-ember-primary'
                : 'font-medium text-ember-muted hover:text-ember-text'
            }`}
          >
            <span
              className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                isMoreActive || moreOpen ? 'bg-ember-cream/80 text-ember-primary' : ''
              }`}
            >
              <LayoutGrid className="h-[18px] w-[18px] shrink-0" />
            </span>
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Full-Width Menu (9 simple destinations, z-[60] above banners/toasts) */}
      {moreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="More pages"
          className="no-print pointer-events-auto fixed inset-0 z-[60] flex flex-col bg-ember-bg lg:hidden"
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-ember-border/80 bg-ember-card px-4 pt-[env(safe-area-inset-top)]">
            <span className="text-base font-semibold text-ember-text">More</span>
            <button
              type="button"
              onClick={() => setMoreOpen(false)}
              aria-label="Close menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ember-muted hover:bg-ember-cream/40"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-4">
            {MORE_GROUPS.map((group) => (
              <div key={group.title} className="space-y-2">
                <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-ember-muted">
                  {group.title}
                </p>
                <div className="card-surface divide-y divide-ember-border/60 overflow-hidden rounded-2xl">
                  {group.items.map((item) => {
                    const active = isNavItemActive(location.pathname, item);
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={`mobile-more-${item.to}`}
                        to={item.to}
                        onClick={() => setMoreOpen(false)}
                        className={`flex min-h-[56px] items-center justify-between gap-3 px-3.5 py-2.5 transition-colors ${
                          active
                            ? 'bg-ember-cream/60 text-ember-primary'
                            : 'text-ember-text hover:bg-ember-cream/30'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              active
                                ? 'bg-ember-primary text-white'
                                : 'bg-[#FAF7F2] text-ember-primary'
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`truncate text-sm ${
                                active ? 'font-semibold text-ember-primary' : 'font-semibold text-ember-text'
                              }`}
                            >
                              {item.label}
                            </p>
                            <p className="truncate text-xs text-ember-muted">{item.subtitle}</p>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-ember-muted/70" />
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="pt-1">
              <button
                type="button"
                onClick={() => void logout()}
                className="btn-secondary w-full"
              >
                <LogOut className="h-4 w-4 text-ember-secondary" />
                <span>Sign Out ({auth?.owner.fullName ?? 'Owner'})</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <TamilCalendarModal open={calendarOpen} onClose={() => setCalendarOpen(false)} />
    </div>
  );
}
