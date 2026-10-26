
import { NavLink, Outlet } from 'react-router-dom';

export function PublicLayout() {
  return (
    <div className="bg-background text-on-background font-body-md selection:bg-secondary-fixed selection:text-on-secondary-fixed overflow-x-hidden min-h-screen flex flex-col">
      {/* Top Navigation Bar */}
      <nav className="fixed top-0 z-50 w-full bg-surface-container-lowest border-b border-outline-variant">
        <div className="flex justify-between items-center w-full px-margin-desktop max-w-max-width mx-auto h-16">
          <div className="flex items-center gap-xl">
            <span className="font-headline-md text-headline-md font-extrabold text-primary tracking-tight">NexusPay</span>
            <div className="hidden md:flex gap-lg items-center">
              <NavLink to="/dashboard" className="text-on-surface-variant font-medium hover:text-secondary transition-colors duration-200 font-body-md text-body-md">Dashboard</NavLink>
              <NavLink to="/transactions" className="text-on-surface-variant font-medium hover:text-secondary transition-colors duration-200 font-body-md text-body-md">Transactions</NavLink>
              <NavLink to="/developer" className="text-on-surface-variant font-medium hover:text-secondary transition-colors duration-200 font-body-md text-body-md">Developers</NavLink>
              <a className="text-on-surface-variant font-medium hover:text-secondary transition-colors duration-200 font-body-md text-body-md" href="#">Health</a>
            </div>
          </div>
          <div className="flex items-center gap-md">
            <button className="hidden lg:flex items-center text-on-surface-variant hover:text-secondary px-md py-xs font-label-md">Support</button>
            <div className="flex gap-sm">
              <span className="material-symbols-outlined p-xs cursor-pointer text-on-surface-variant hover:text-secondary transition-all">notifications</span>
              <span className="material-symbols-outlined p-xs cursor-pointer text-on-surface-variant hover:text-secondary transition-all">settings</span>
            </div>
            <div className="w-8 h-8 rounded-full overflow-hidden border border-outline-variant">
              <img className="w-full h-full object-cover" src="https://lh3.googleusercontent.com/aida-public/AB6AXuD-PrHr-tAopjiiQJonq5wdF8_pO3gAjN8LXD0e_UWdY3yhUVhhbXLloX0z22zZ1LV8sQl0fWCCxpCiBVHWdua5XooT-TzMlEiY7rh2jg8GABbM-Kec3B8K6JEa3QFmxfusFNtUquLFF2dU6h1MDyWx7ZAl32GyqZ8jF8pPmU4vwhb-fj3wuERhLBjfRsxeaWia8nBzCaUNqM9JxpwVV_ACb87aji-WVgJ0cqKRvyr-vuJqCEKswaYdhuMNbGxA-Dj5io5fWET8k9E" alt="Profile" />
            </div>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 pt-16 flex flex-col">
        <Outlet />
      </main>

      {/* Footer */}
      <footer className="bg-surface-container-highest border-t border-outline-variant mt-auto">
        <div className="w-full py-xl px-margin-desktop max-w-max-width mx-auto flex flex-col md:flex-row justify-between items-center gap-lg">
          <div className="flex flex-col items-center md:items-start gap-xs">
            <span className="font-headline-md text-headline-md text-primary font-extrabold tracking-tight">NexusPay</span>
            <span className="font-body-sm text-body-sm text-on-surface-variant">© 2024 NexusPay Infrastructure. SOC2 Type II Certified.</span>
          </div>
          <div className="flex flex-wrap justify-center gap-xl">
            <a className="text-on-surface-variant hover:underline hover:text-secondary font-body-sm text-body-sm" href="#">Legal</a>
            <a className="text-on-surface-variant hover:underline hover:text-secondary font-body-sm text-body-sm" href="#">Privacy</a>
            <a className="text-on-surface-variant hover:underline hover:text-secondary font-body-sm text-body-sm" href="#">Security</a>
            <a className="text-on-surface-variant hover:underline hover:text-secondary font-body-sm text-body-sm" href="#">Uptime</a>
          </div>
          <div className="flex gap-md">
            <span className="material-symbols-outlined cursor-pointer text-on-surface-variant hover:text-secondary">rss_feed</span>
            <span className="material-symbols-outlined cursor-pointer text-on-surface-variant hover:text-secondary">terminal</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
