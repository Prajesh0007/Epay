import { useState, useEffect, useMemo } from 'react';
import { api } from '../utils/api';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useToast } from '../context/ToastContext';

export function DashboardOverview() {
  const [stats, setStats] = useState<any>(null);
  const { addToast } = useToast();

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const data = await api.get<any>('/merchants/stats');
        setStats(data);
      } catch (err) {
        console.error('Failed to fetch stats:', err);
      }
    };
    fetchStats();
    
    // Poll every 10 seconds for real-time feel
    const interval = setInterval(fetchStats, 10000);
    return () => clearInterval(interval);
  }, []);

  const chartData = useMemo(() => {
    return stats?.paymentTrends?.map((val: number, i: number) => ({
      name: `Day ${i + 1}`,
      volume: val,
    })) || [];
  }, [stats?.paymentTrends]);

  return (
    <div className="px-margin-desktop py-lg max-w-max-width mx-auto space-y-lg w-full">
      {/* Page Header */}
      <div className="flex justify-between items-end mb-lg">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-on-surface">Merchant Overview</h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-xs">Real-time gateway performance metrics across all active nodes.</p>
        </div>
        <div className="flex gap-sm">
          <button onClick={() => addToast('Filtering by Last 24 Hours...', 'info')} className="flex items-center gap-xs border border-outline-variant px-md py-sm rounded-xl font-label-md text-label-md bg-surface-container-lowest hover:bg-surface-variant transition-colors">
            <span className="material-symbols-outlined text-[18px]">calendar_today</span>
            Last 24 Hours
          </button>
          <button onClick={() => addToast('Generating report...', 'info')} className="flex items-center gap-xs border border-outline-variant px-md py-sm rounded-xl font-label-md text-label-md bg-surface-container-lowest hover:bg-surface-variant transition-colors">
            <span className="material-symbols-outlined text-[18px]">download</span>
            Export Report
          </button>
        </div>
      </div>

      {/* Top Row: KPI Bento Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        {/* Volume (24h) */}
        <div className="p-lg bg-surface-container-lowest border border-outline-variant rounded-xl hover:shadow-lg transition-all duration-300">
          <div className="flex justify-between items-start mb-md">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Total Volume</span>
            <div className="p-xs bg-secondary-container/10 rounded-lg">
              <span className="material-symbols-outlined text-secondary">analytics</span>
            </div>
          </div>
          <div className="flex items-baseline gap-sm">
            <h3 className="font-headline-md text-headline-md text-on-surface">
              {(stats?.totalVolume / 100 || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
            </h3>
            {stats?.totalVolume > 0 && (
              <span className="font-label-md text-label-md text-on-tertiary-container flex items-center">
                <span className="material-symbols-outlined text-[14px]">arrow_upward</span>
              </span>
            )}
          </div>
          <div className="mt-lg w-full h-1 bg-surface-container rounded-full overflow-hidden">
            <div className="bg-secondary h-full" style={{ width: '100%' }}></div>
          </div>
        </div>

        {/* Success Rate */}
        <div className="p-lg bg-surface-container-lowest border border-outline-variant rounded-xl hover:shadow-lg transition-all duration-300">
          <div className="flex justify-between items-start mb-md">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Total Orders</span>
            <div className="p-xs bg-tertiary-container/10 rounded-lg">
              <span className="material-symbols-outlined text-on-tertiary-container">shopping_cart</span>
            </div>
          </div>
          <div className="flex items-baseline gap-sm">
            <h3 className="font-headline-md text-headline-md text-on-surface">{stats?.ordersCount || 0}</h3>
            {stats?.ordersCount > 0 && (
              <span className="font-label-md text-label-md text-on-tertiary-container flex items-center">
                <span className="material-symbols-outlined text-[14px]">trending_up</span>
              </span>
            )}
          </div>
          <div className="mt-lg flex gap-1 items-end h-4">
            {stats?.paymentTrends?.map((amount: number, i: number) => {
              const max = Math.max(...(stats.paymentTrends || [1]));
              const height = max === 0 ? 10 : Math.max(10, (amount / max) * 100);
              return (
                <div key={i} className="flex-1 rounded-sm bg-tertiary-fixed-dim" style={{ height: `${height}%` }}></div>
              );
            }) || Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-4 flex-1 rounded-sm bg-tertiary-fixed-dim"></div>)}
          </div>
        </div>

        {/* Avg Latency */}
        <div className="p-lg bg-surface-container-lowest border border-outline-variant rounded-xl hover:shadow-lg transition-all duration-300">
          <div className="flex justify-between items-start mb-md">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Avg Latency</span>
            <div className="p-xs bg-on-primary-container/10 rounded-lg">
              <span className="material-symbols-outlined text-secondary">timer</span>
            </div>
          </div>
          <div className="flex items-baseline gap-sm">
            <h3 className="font-headline-md text-headline-md text-on-surface">{stats?.avgLatency || 0}ms</h3>
          </div>
          {stats?.avgLatency > 0 && (
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-lg">Current global average</p>
          )}
        </div>

        {/* Active Nodes */}
        <div className="p-lg bg-surface-container-lowest border border-outline-variant rounded-xl hover:shadow-lg transition-all duration-300">
          <div className="flex justify-between items-start mb-md">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Total Payments</span>
            <div className="p-xs bg-surface-container-highest rounded-lg">
              <span className="material-symbols-outlined text-primary">payments</span>
            </div>
          </div>
          <div className="flex items-baseline gap-sm">
            <h3 className="font-headline-md text-headline-md text-on-surface">{stats?.paymentsCount || 0}</h3>
          </div>
        </div>
      </div>

      {/* Middle Row: Transaction Flow Chart & System Health */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-gutter">
        {/* Transaction Flow Chart */}
        <div className="xl:col-span-2 p-lg bg-surface-container-lowest border border-outline-variant rounded-xl">
          <div className="flex justify-between items-center mb-xl">
            <div>
              <h3 className="font-headline-md text-headline-md text-on-surface">Transaction Flow</h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant">Real-time payment processing visualization</p>
            </div>
            <div className="flex gap-base">
              <span className="flex items-center gap-xs font-label-md text-label-md text-on-surface-variant">
                <span className="w-2 h-2 rounded-full bg-secondary"></span> Volume
              </span>
            </div>
          </div>
          <div className="w-full h-[320px] bg-surface-container-low rounded-lg p-md">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" opacity={0.5} />
                <XAxis dataKey="name" stroke="#a1a1aa" fontSize={12} tickLine={false} />
                <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px', color: '#e4e4e7' }}
                  itemStyle={{ color: '#0ea5e9', fontWeight: 'bold' }}
                />
                <Line type="monotone" dataKey="volume" stroke="#0ea5e9" strokeWidth={3} dot={false} activeDot={{ r: 6, fill: '#0ea5e9', stroke: '#fff', strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* System Health & Load Balancing */}
        <div className="p-lg bg-surface-container-lowest border border-outline-variant rounded-xl flex flex-col">
          <h3 className="font-headline-md text-headline-md text-on-surface mb-xs">API Health</h3>
          <div className="flex items-center gap-sm mb-lg">
            <div className="w-3 h-3 bg-on-tertiary-container rounded-full animate-pulse-slow"></div>
            <span className="font-label-md text-label-md text-on-tertiary-container">OPERATIONAL</span>
          </div>
          <div className="space-y-lg flex-1">
            {/* Total Requests */}
            <div>
              <div className="flex justify-between mb-base">
                <span className="font-label-md text-label-md text-on-surface-variant">Total Requests</span>
                <span className="font-code-sm text-code-sm text-secondary">{stats?.systemHealth?.totalRequests || 0}</span>
              </div>
              <div className="h-2 w-full bg-surface-container rounded-full overflow-hidden">
                <div className="h-full bg-secondary w-full"></div>
              </div>
            </div>
            {/* Error Rate */}
            <div>
              <div className="flex justify-between mb-base">
                <span className="font-label-md text-label-md text-on-surface-variant">Error Rate</span>
                <span className="font-code-sm text-code-sm text-error">{stats?.systemHealth?.errorRate?.toFixed(2) || 0}%</span>
              </div>
              <div className="h-2 w-full bg-surface-container rounded-full overflow-hidden">
                <div className="h-full bg-error" style={{ width: `${stats?.systemHealth?.errorRate || 0}%` }}></div>
              </div>
            </div>
            {/* Data Density Info */}
            <div className="mt-auto p-md bg-surface-container-low rounded-lg border border-outline-variant/30">
              <h4 className="font-label-md text-label-md text-on-surface mb-xs">API Latency</h4>
              <div className="grid grid-cols-2 gap-md">
                <div className="space-y-1">
                  <p className="font-body-sm text-[10px] text-on-surface-variant uppercase">Global Average</p>
                  <p className="font-code-sm text-code-sm font-bold">{stats?.avgLatency || 0} ms</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Transaction Logs (High Density Table) */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-xl overflow-hidden mb-xl">
        <div className="p-lg border-b border-outline-variant flex justify-between items-center">
          <h3 className="font-headline-md text-headline-md text-on-surface">Recent Transaction Logs</h3>
          <div className="flex gap-sm">
            <div className="relative">
              <span className="material-symbols-outlined absolute left-sm top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
              <input className="pl-xl pr-md py-xs bg-surface border border-outline-variant rounded-lg text-body-sm focus:ring-2 focus:ring-secondary focus:border-transparent outline-none" placeholder="Search TxID..." type="text" />
            </div>
            <button className="material-symbols-outlined p-xs border border-outline-variant rounded-lg hover:bg-surface-variant transition-colors">filter_list</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-lg py-sm font-label-md text-label-md text-on-surface-variant">Timestamp</th>
                <th className="px-lg py-sm font-label-md text-label-md text-on-surface-variant">Transaction ID</th>
                <th className="px-lg py-sm font-label-md text-label-md text-on-surface-variant">Gateway Node</th>
                <th className="px-lg py-sm font-label-md text-label-md text-on-surface-variant">Amount</th>
                <th className="px-lg py-sm font-label-md text-label-md text-on-surface-variant">Status</th>
                <th className="px-lg py-sm font-label-md text-label-md text-on-surface-variant text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/30">
              {stats?.recentPayments?.map((payment: any) => (
                <tr key={payment.id} className="hover:bg-surface-variant/50 transition-colors cursor-pointer group">
                  <td className="px-lg py-sm font-code-sm text-code-sm text-on-surface-variant">{new Date(payment.created_at).toLocaleString()}</td>
                  <td className="px-lg py-sm font-code-sm text-code-sm text-secondary font-medium">{payment.id}</td>
                  <td className="px-lg py-sm font-body-sm text-body-sm">us-east-1a</td>
                  <td className="px-lg py-sm font-body-sm text-body-sm font-bold">{(payment.amount / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                  <td className="px-lg py-sm">
                    <span className="inline-flex items-center gap-xs px-sm py-xs bg-tertiary-fixed text-on-tertiary-fixed rounded-full font-label-md text-[10px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-on-tertiary-fixed"></span> {payment.status}
                    </span>
                  </td>
                  <td className="px-lg py-sm font-code-sm text-code-sm text-right">{stats?.avgLatency}ms</td>
                </tr>
              ))}
              {!stats?.recentPayments?.length && (
                <tr>
                  <td colSpan={6} className="px-lg py-xl text-center text-on-surface-variant font-body-sm">No recent transactions found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="p-md bg-surface-container-low flex justify-between items-center">
          <p className="font-body-sm text-body-sm text-on-surface-variant">Showing {stats?.recentPayments?.length || 0} records</p>
        </div>
      </div>
      
      {/* Footer */}
      <footer className="mt-xl border-t border-outline-variant bg-surface-container-highest dark:bg-inverse-surface">
        <div className="w-full py-xl max-w-max-width mx-auto flex justify-between items-center">
          <span className="font-body-sm text-body-sm text-on-surface-variant dark:text-inverse-on-surface">
            © 2024 NexusPay Infrastructure. SOC2 Type II Certified.
          </span>
          <div className="flex gap-lg">
            <a className="font-body-sm text-body-sm text-on-surface-variant hover:underline hover:text-secondary" href="#">Legal</a>
            <a className="font-body-sm text-body-sm text-on-surface-variant hover:underline hover:text-secondary" href="#">Privacy</a>
            <a className="font-body-sm text-body-sm text-on-surface-variant hover:underline hover:text-secondary" href="#">Security</a>
            <a className="font-body-sm text-body-sm text-on-surface-variant hover:underline hover:text-secondary" href="#">Uptime</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
