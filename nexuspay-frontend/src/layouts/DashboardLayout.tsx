import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';

function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export function DashboardLayout() {
  const location = useLocation();
  const { addToast } = useToast();
  const { logout, merchant } = useAuth();
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const navItems = [
    { name: 'Overview', path: '/dashboard', icon: 'dashboard' },
    { name: 'Payments', path: '/payments', icon: 'payments' },
    { name: 'Billing & Subs', path: '/billing', icon: 'receipt_long' },
    { name: 'Balances', path: '/balances', icon: 'account_balance_wallet' },
    { name: 'API Keys', path: '/developer', icon: 'code' },
    { name: 'Logs', path: '/logs', icon: 'terminal' },
    { name: 'Disputes', path: '/disputes', icon: 'gavel' },
    { name: 'Webhooks', path: '/webhooks', icon: 'webhook' },
    { name: 'Transactions', path: '/transactions', icon: 'list_alt' },
  ];

  const navigate = useNavigate();

  const handleStaticAction = (featureName: string) => {
    addToast(`${featureName} is currently unavailable in the mockup.`, 'info');
  };

  const handleGenerateApiKey = () => {
    navigate('/security');
  };

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased overflow-hidden h-screen flex">
      {/* SideNavBar */}
      <aside className="bg-surface-container-low h-screen w-64 fixed left-0 top-0 border-r border-outline-variant flex flex-col p-md space-y-base z-50 overflow-y-auto">
        <div className="mb-lg px-xs py-sm">
          <h1 className="font-headline-md text-headline-md text-primary tracking-tight">Nexus Gateway</h1>
          <div className="text-on-surface-variant mt-xs flex items-center gap-sm font-label-md text-label-md">
            <div className="w-2 h-2 rounded-full bg-tertiary-fixed-dim"></div>
            v4.2.0-stable
          </div>
        </div>
        
        <nav className="flex-1 space-y-xs custom-scrollbar">
          {navItems.map((item) => {
            const isActive = location.pathname === item.path || (location.pathname === '/' && item.path === '/dashboard');
            return (
              <NavLink
                key={item.name}
                to={item.path}
                className={cn(
                  "flex items-center gap-md px-md py-sm rounded-xl transition-all",
                  isActive 
                    ? "bg-secondary-container text-on-secondary-container scale-95" 
                    : "text-on-surface-variant hover:bg-surface-variant"
                )}
              >
                <span className={cn("material-symbols-outlined", isActive && "fill")}>{item.icon}</span>
                <span className="font-label-md text-label-md">{item.name}</span>
              </NavLink>
            );
          })}
        </nav>
        
        <div className="pt-md mt-auto border-t border-outline-variant space-y-xs">
          <button onClick={handleGenerateApiKey} className="w-full bg-secondary text-on-secondary py-sm px-md rounded-xl font-label-md text-label-md hover:opacity-90 transition-opacity mb-md flex items-center justify-center gap-sm">
            <span className="material-symbols-outlined text-[18px]">add</span>
            Generate API Key
          </button>
          <button onClick={() => handleStaticAction('Documentation')} className="w-full flex items-center gap-md px-md py-sm text-on-surface-variant hover:bg-surface-variant rounded-xl">
            <span className="material-symbols-outlined">menu_book</span>
            <span className="font-label-md text-label-md">Docs</span>
          </button>
          <button onClick={() => handleStaticAction('Help Center')} className="w-full flex items-center gap-md px-md py-sm text-on-surface-variant hover:bg-surface-variant rounded-xl">
            <span className="material-symbols-outlined">help_outline</span>
            <span className="font-label-md text-label-md">Help</span>
          </button>
        </div>
      </aside>

      {/* Main Content Canvas */}
      <main className="flex-1 ml-64 overflow-y-auto h-screen bg-surface flex flex-col relative">
        {/* TopAppBar */}
        <header className="sticky top-0 z-40 bg-surface-container-lowest h-16 border-b border-outline-variant flex-shrink-0">
          <div className="flex justify-between items-center w-full px-margin-desktop max-w-max-width mx-auto h-full">
            <div className="flex items-center gap-xl">
              <span className="font-headline-md text-headline-md font-bold text-primary">NexusPay</span>
              <nav className="hidden lg:flex items-center gap-lg">
                <a className="font-body-md text-body-md text-secondary font-bold border-b-2 border-secondary pb-1" href="/dashboard">Dashboard</a>
                <a className="font-body-md text-body-md text-on-surface-variant font-medium hover:text-secondary transition-colors duration-200" href="/transactions">Transactions</a>
                <a className="font-body-md text-body-md text-on-surface-variant font-medium hover:text-secondary transition-colors duration-200" href="/developer">Developers</a>
                <a className="font-body-md text-body-md text-on-surface-variant font-medium hover:text-secondary transition-colors duration-200" href="#" onClick={(e) => { e.preventDefault(); handleStaticAction('System Health'); }}>Health</a>
              </nav>
            </div>
            
            <div className="flex items-center gap-md relative">
              <button onClick={() => handleStaticAction('Notifications')} className="material-symbols-outlined text-on-surface-variant p-xs hover:bg-surface-variant rounded-full transition-all">notifications</button>
              <button onClick={() => handleStaticAction('Settings')} className="material-symbols-outlined text-on-surface-variant p-xs hover:bg-surface-variant rounded-full transition-all">settings</button>
              <div className="h-8 w-px bg-outline-variant mx-sm hidden md:block"></div>
              <button onClick={() => handleStaticAction('Support')} className="hidden md:block bg-secondary text-on-secondary px-md py-base rounded-xl font-label-md text-label-md hover:bg-on-secondary-fixed-variant transition-colors">Support</button>
              
              <div className="relative">
                <button onClick={() => setShowProfileMenu(!showProfileMenu)} className="focus:outline-none flex items-center">
                  <img className="h-8 w-8 rounded-full border border-outline-variant object-cover ml-sm cursor-pointer hover:border-secondary transition-colors" src="https://lh3.googleusercontent.com/aida-public/AB6AXuDeWWUpiuWzVKpgpLHeQfLqbdm2fow5w_DyeIcR6Nu0BkbXUHeUL8UAx6dkMcTURzwNeiQlKt2z8AzSSBwwFdwflQl51kvoYACPjYBsuw-WTUjQgLLGv60gJcyfr4-mX56I0_YY63JNsePUfiCegFJZO4sGt5EauCAWNAqzyiCeKusDMobJNd9wicfwaAJs3z-R1Ba1gfk52MC1lsyQw9OCa5HjHkfXkforI4oC50QFAnAgUlv66U1U_xXkMPYDc--XZfbFN37mKMM" alt="Profile" />
                </button>
                {showProfileMenu && (
                  <div className="absolute right-0 mt-2 w-48 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-lg py-sm z-50">
                    <div className="px-md py-sm border-b border-outline-variant">
                      <p className="font-label-md text-label-md text-primary">{merchant?.email || 'Admin User'}</p>
                    </div>
                    <button onClick={logout} className="w-full text-left px-md py-sm text-error hover:bg-surface-variant font-label-md text-label-md transition-colors flex items-center gap-xs">
                      <span className="material-symbols-outlined text-[16px]">logout</span> Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Dynamic Page Content */}
        <div className="flex-1 w-full max-w-max-width mx-auto flex flex-col relative" onClick={() => showProfileMenu && setShowProfileMenu(false)}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
