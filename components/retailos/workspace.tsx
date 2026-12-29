import { useEffect, useState } from 'react';
import {
  ShoppingBasket,
  UserCog,
  LayoutDashboard,
  CircleDollarSign,
  Clock3,
  WalletCards,
  Settings2,
  ShoppingCart,
  PackageOpen,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Menu,
  type LucideIcon,
} from 'lucide-react';
import type { UserProfile } from '@/lib/backend/contracts';
import { Button, PageHeader, cn } from './controls';
import Notifications from './notifications';
import Approvals from './approvals';
import Products from './products';
import Team from './team';
import Accounts from './accounts';
import Creditors from './creditors';
import Overview from './overview';
import Pos from './pos';
import Settings from './settings';
import { collection, limit, onSnapshot, query, where, orderBy } from 'firebase/firestore';
import { command, db } from '@/lib/firebase';

type ViewKey = 'overview' | 'pos' | 'products' | 'creditors' | 'accounts' | 'approvals' | 'team' | 'settings';
type Icon = LucideIcon;

type NavItem = { key: ViewKey; label: string; icon: Icon; badge?: number };
const ownerNav: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'WORKSPACE',
    items: [
      { key: 'overview', label: 'Overview', icon: LayoutDashboard },
      { key: 'pos', label: 'Point of Sale', icon: ShoppingCart },
    ],
  },
  {
    label: 'BUSINESS',
    items: [
      { key: 'products', label: 'Products & Inventory', icon: PackageOpen },
      { key: 'creditors', label: 'Creditors', icon: WalletCards },
      { key: 'accounts', label: 'Accounts', icon: CircleDollarSign },
    ],
  },
  {
    label: 'ADMINISTRATION',
    items: [
      { key: 'approvals', label: 'Approvals', icon: Clock3 },
      { key: 'team', label: 'Team', icon: UserCog },
      { key: 'settings', label: 'Settings', icon: Settings2 },
    ],
  },
];
const workerNav: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'WORKSPACE',
    items: [
      { key: 'pos', label: 'Point of Sale', icon: ShoppingCart },
      { key: 'products', label: 'Products', icon: PackageOpen },
    ],
  },
];
const viewMeta: Record<ViewKey, { title: string; eyebrow: string; description: string }> = {
  overview: {
    title: 'Business overview',
    eyebrow: 'Star Enterprise',
    description: 'A focused view of today’s performance at Main Branch.',
  },
  pos: {
    title: 'Point of Sale',
    eyebrow: 'Star Enterprise',
    description: 'Fast, focused checkout for every customer.',
  },
  products: {
    title: 'Products & Inventory',
    eyebrow: 'Business',
    description: 'Manage products, stock and additions from one workspace.',
  },
  creditors: {
    title: 'Creditors',
    eyebrow: 'Business',
    description: 'Track people and businesses Star Enterprise owes.',
  },
  accounts: {
    title: 'Accounts',
    eyebrow: 'Business',
    description: 'Simple financial visibility without unnecessary accounting complexity.',
  },
  approvals: {
    title: 'Approvals',
    eyebrow: 'Administration',
    description: 'Review worker requests before they affect official records.',
  },
  team: {
    title: 'Team',
    eyebrow: 'Administration',
    description: 'Manage the Star Enterprise team with two clear roles.',
  },
  settings: { title: 'Settings', eyebrow: 'Administration', description: 'Configure business preferences.' },
};

function Sidebar({
  name,
  role,
  active,
  collapsed,
  mobileOpen,
  pendingCount,
  onNavigate,
  onToggle,
}: {
  name: string;
  role: 'Business Owner' | 'Worker';
  active: ViewKey;
  collapsed: boolean;
  mobileOpen: boolean;
  pendingCount: number;
  onNavigate: (view: ViewKey) => void;
  onToggle: () => void;
}) {
  const groups =
    role === 'Business Owner'
      ? ownerNav.map((group) => ({
          ...group,
          items: group.items.map((item) =>
            item.key === 'approvals' ? { ...item, badge: pendingCount } : item,
          ),
        }))
      : workerNav;
  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-40 flex w-[238px] flex-col border-r border-[#e1e9df] bg-[#f6f9f4] transition-transform duration-200 lg:static lg:translate-x-0',
        collapsed ? 'lg:w-[76px]' : '',
        mobileOpen ? 'translate-x-0' : 'invisible -translate-x-full lg:visible',
      )}
    >
      <div className="flex h-[65px] items-center gap-3 border-b border-[#e2e9e0] px-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#174A24] text-[#A3E635]">
          <ShoppingBasket size={17} />
        </span>
        {!collapsed && (
          <div className="min-w-0">
            <div className="text-[15px] font-bold tracking-[-0.03em] text-[#174A24]">
              Star <span className="text-[#7cae2f]">Enterprise</span>
            </div>
            <div className="text-[9px] uppercase tracking-[0.12em] text-[#8c988e]">Supermarket workspace</div>
          </div>
        )}
        <button
          onClick={onToggle}
          className="ml-auto hidden rounded-md p-1.5 text-[#819087] hover:bg-[#eaf2e7] lg:block"
          aria-label="Toggle sidebar"
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>
      <div className="border-b border-[#e2e9e0] px-3 py-3">
        {!collapsed && (
          <div className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#8d998f]">
            Current business
          </div>
        )}
        <div
          className={cn(
            'flex items-center gap-2.5 rounded-lg border border-[#e0e9de] bg-white p-2',
            collapsed && 'justify-center',
          )}
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#e5f1e1] text-[11px] font-bold text-[#387144]">
            SE
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-semibold text-[#2e3b31]">Star Enterprise</span>
              <span className="block text-[10px] text-[#98a29a]">Main Branch</span>
            </span>
          )}
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div className="mb-4" key={group.label}>
            {!collapsed && (
              <div className="mb-1 px-2 text-[9px] font-bold tracking-[0.14em] text-[#9ba59c]">
                {group.label}
              </div>
            )}
            {group.items.map(({ key, label, icon: IconComponent, badge }) => (
              <button
                key={key}
                aria-label={label}
                aria-current={active === key ? 'page' : undefined}
                onClick={() => onNavigate(key)}
                title={collapsed ? label : undefined}
                className={cn(
                  'mb-0.5 flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left text-[11px] font-semibold transition',
                  active === key
                    ? 'bg-[#174A24] text-white shadow-[0_4px_12px_rgba(23,74,36,0.14)]'
                    : 'text-[#68766c] hover:bg-[#eaf2e7] hover:text-[#174A24]',
                  collapsed && 'justify-center px-0',
                )}
              >
                <IconComponent size={16} strokeWidth={active === key ? 2.2 : 1.8} />
                {!collapsed && label}
                {badge ? (
                  <span
                    className={cn(
                      'ml-auto flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px]',
                      active === key ? 'bg-[#A3E635] text-[#174A24]' : 'bg-[#fff0d6] text-[#9b5c13]',
                    )}
                  >
                    {badge}
                  </span>
                ) : (
                  active === key &&
                  !collapsed && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#A3E635]" />
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="border-t border-[#e2e9e0] p-3">
        <div className={cn('flex items-center gap-2 rounded-lg bg-white p-2', collapsed && 'justify-center')}>
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#dcefd6] text-[10px] font-bold text-[#397142]">
            {name.slice(0, 2).toUpperCase()}
          </span>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px] font-semibold text-[#37453a]">{name}</div>
              <div className="text-[10px] text-[#98a29a]">{role}</div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

export default function Workspace({ profile, logout }: { profile: UserProfile; logout: () => void }) {
  const owner = profile.role === 'owner';
  const [active, setActive] = useState<ViewKey>(owner ? 'overview' : 'pos');
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [target, setTarget] = useState<{ id: string; key: number }>();
  const [requests, setRequests] = useState<Record<string, unknown>[]>();
  useEffect(() => {
    const feed = query(
      collection(db, 'approvalRequests'),
      where('businessId', '==', 'star'),
      where('branchId', '==', 'main'),
      ...(owner ? [] : [where('submittedByUid', '==', profile.uid)]),
      orderBy('createdAt', 'desc'),
      limit(200),
    );
    return onSnapshot(
      feed,
      { includeMetadataChanges: true },
      (snapshot) => {
        setRequests(
          snapshot.metadata.fromCache ? undefined : snapshot.docs.map((d) => ({ ...d.data(), id: d.id })),
        );
      },
      () => setRequests([{ error: true }]),
    );
  }, [owner, profile.uid]);

  // Cashiers cannot touch the accounts, so the owner's app enters each new sale.
  const [unposted, setUnposted] = useState(true);
  const [postError, setPostError] = useState(false);
  useEffect(() => {
    if (!owner) return;
    return onSnapshot(
      query(
        collection(db, 'sales'),
        where('businessId', '==', 'star'),
        where('branchId', '==', 'main'),
        where('posted', '==', false),
        orderBy('createdAt'),
        limit(1),
      ),
      (snapshot) => {
        setUnposted(!snapshot.empty);
        if (snapshot.empty) return setPostError(false);
        command('postSales')().then(
          () => setPostError(false),
          () => setPostError(true),
        );
      },
      () => setPostError(true),
    );
  }, [owner]);

  const pending = (requests ?? []).filter((r) => r.status === 'PENDING').length;
  return (
    <div
      className="flex min-h-screen bg-[#fafbf9] text-[#172019]"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setMobile(false);
      }}
    >
      <Sidebar
        name={profile.name}
        role={owner ? 'Business Owner' : 'Worker'}
        active={active}
        collapsed={collapsed && !mobile}
        mobileOpen={mobile}
        pendingCount={pending}
        onToggle={() => setCollapsed(!collapsed)}
        onNavigate={(view) => {
          setTarget(undefined);
          setActive(view);
          setMobile(false);
        }}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[65px] items-center justify-between border-b border-[#e2e9e0] bg-white/90 px-4 backdrop-blur-sm lg:px-6">
          <div className="flex items-center gap-3 text-[11px] text-[#667069]">
            <button
              aria-label="Open menu"
              aria-expanded={mobile}
              onClick={() => setMobile(true)}
              className="rounded-lg p-2 hover:bg-[#f1f5ef] lg:hidden"
            >
              <Menu size={19} />
            </button>
            {owner ? 'Owner workspace' : 'Worker workspace'}
          </div>
          <div className="flex items-center gap-2">
            <Notifications
              inbox={owner ? 'owners' : profile.uid}
              navigate={(id) => {
                setTarget({ id, key: Date.now() });
                setActive(owner ? 'approvals' : 'products');
              }}
            />
            <Button variant="secondary" onClick={logout}>
              <LogOut size={14} />
              Log out
            </Button>
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-6">
          <PageHeader meta={viewMeta[active]} />
          {postError && (
            <p role="alert" className="mb-3 rounded-lg bg-[#fff6e5] p-3 text-xs text-[#8a5a00]">
              New sales are safe but not in the accounts yet. Check your connection, then reload this page.
            </p>
          )}
          {/* Stay mounted so changing screens never loses a cart or held sale. */}
          <div hidden={active !== 'pos'}>
            <Pos uid={profile.uid} owner={owner} />
          </div>
          {active === 'products' ? (
            <Products
              key={target?.key}
              target={target?.id}
              owner={owner}
              requests={owner ? undefined : requests}
            />
          ) : active === 'approvals' && owner ? (
            <Approvals key={target?.key} requests={requests} target={target?.id} />
          ) : owner && active === 'team' ? (
            <Team />
          ) : active === 'pos' || !owner ? null : active === 'creditors' ? (
            <Creditors />
          ) : active === 'accounts' ? (
            <Accounts />
          ) : active === 'settings' ? (
            <Settings />
          ) : (
            <Overview pending={pending} unposted={unposted} go={setActive} />
          )}
        </main>
      </div>
      {mobile && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-[#17301f]/20 lg:hidden"
          onClick={() => setMobile(false)}
        />
      )}
    </div>
  );
}
