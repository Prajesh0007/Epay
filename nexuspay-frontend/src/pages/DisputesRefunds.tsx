import { useState, useEffect } from 'react';
import { api } from '../utils/api';
import { useToast } from '../context/ToastContext';

import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export function DisputesRefunds() {
  const [filter, setFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('Last 30 Days');
  const [searchQuery, setSearchQuery] = useState('');
  const [disputes, setDisputes] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  
  // Refund Modal State
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundPaymentId, setRefundPaymentId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  
  const { addToast } = useToast();

  useEffect(() => {
    const fetchDisputes = async () => {
      try {
        const data = await api.get<any[]>('/disputes');
        setDisputes(data);
      } catch (err: any) {
        addToast(err.message || 'Failed to fetch disputes', 'error');
      }
    };
    
    const fetchStats = async () => {
      try {
        const data = await api.get<any>('/merchants/stats');
        setStats(data);
      } catch (err) {
        // silent fail
      }
    };

    fetchDisputes();
    fetchStats();
  }, [addToast]);

  const handleExportCSV = () => {
    if (!disputes.length) {
      addToast('No data to export', 'error');
      return;
    }
    const headers = ['Dispute ID', 'Amount', 'Status', 'Reason', 'Due Date'];
    const csvContent = [
      headers.join(','),
      ...filteredDisputes.map(d => `"${d.id}","${d.amount}","${d.status}","${d.reason}","${d.due}"`)
    ].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', 'disputes_and_refunds.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast('Exported CSV successfully', 'success');
  };

  const handleCreateRefund = async () => {
    if (!refundPaymentId) {
      addToast('Payment ID is required', 'error');
      return;
    }
    try {
      const payload: any = {};
      if (refundAmount) {
        payload.amount = Math.round(parseFloat(refundAmount) * 100);
      }
      await api.post(`/payments/${refundPaymentId}/refund`, payload);
      addToast('Refund created successfully', 'success');
      setShowRefundModal(false);
      setRefundPaymentId('');
      setRefundAmount('');
      // refresh lists
      const data = await api.get<any[]>('/disputes');
      setDisputes(data);
    } catch (err: any) {
      addToast(err.message || 'Failed to create refund', 'error');
    }
  };

  const filteredDisputes = disputes.filter(d => {
    if (filter !== 'All' && d.status !== filter) return false;
    if (searchQuery && !d.id.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    // mock date filter
    if (dateFilter === 'Last 24h' && Math.random() > 0.5) return false;
    return true;
  });

  return (
    <div className="flex-1 p-margin-mobile md:p-margin-desktop w-full flex flex-col h-full overflow-hidden relative">
      {/* Refund Modal */}
      {showRefundModal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-scrim/50">
          <div className="bg-surface-container-lowest p-xl rounded-xl shadow-lg w-full max-w-md border border-outline-variant">
            <h2 className="font-headline-md text-primary mb-md">Create Refund</h2>
            <div className="space-y-sm mb-lg">
              <div>
                <label className="block font-label-md text-on-surface-variant mb-xs">Payment ID</label>
                <input type="text" value={refundPaymentId} onChange={e => setRefundPaymentId(e.target.value)} className="w-full bg-surface border border-outline-variant p-sm rounded focus:ring-1 focus:ring-secondary outline-none" placeholder="pay_123456" />
              </div>
              <div>
                <label className="block font-label-md text-on-surface-variant mb-xs">Amount (Optional, leave blank for full refund)</label>
                <input type="number" value={refundAmount} onChange={e => setRefundAmount(e.target.value)} className="w-full bg-surface border border-outline-variant p-sm rounded focus:ring-1 focus:ring-secondary outline-none" placeholder="0.00" />
              </div>
            </div>
            <div className="flex justify-end gap-sm">
              <button onClick={() => setShowRefundModal(false)} className="px-md py-sm border border-outline-variant rounded hover:bg-surface-variant">Cancel</button>
              <button onClick={handleCreateRefund} className="px-md py-sm bg-primary text-on-primary rounded hover:bg-primary/90">Confirm Refund</button>
            </div>
          </div>
        </div>
      )}

      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-md mb-lg">
        <div>
          <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-primary mb-xs">Disputes & Refunds</h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-2xl">Manage chargebacks, investigate fraudulent claims, and process refunds. Prioritize items marked 'Needs Response' to avoid automatic forfeiture.</p>
        </div>
        <div className="flex gap-sm">
          <button onClick={handleExportCSV} className="flex items-center gap-xs px-md py-sm bg-surface text-on-background border border-outline-variant rounded font-label-md text-label-md hover:bg-surface-variant transition-colors shadow-sm">
            <span className="material-symbols-outlined text-[18px]">download</span> Export CSV
          </button>
          <button onClick={() => setShowRefundModal(true)} className="flex items-center gap-xs px-md py-sm bg-primary-container text-on-primary border border-primary-container rounded font-label-md text-label-md hover:bg-primary transition-colors shadow-[0px_4px_12px_rgba(15,23,42,0.08)]">
            <span className="material-symbols-outlined text-[18px]">add</span> Create Refund
          </button>
        </div>
      </div>

      {/* KPI Cards / Summary */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-md mb-lg">
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Needs Response
            <span className="material-symbols-outlined text-error text-[18px]">warning</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">{stats?.disputes?.needsResponseCount || 0}</div>
          <div className="font-body-sm text-body-sm text-error mt-xs font-medium">Require action</div>
        </div>
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Under Review
            <span className="material-symbols-outlined text-secondary text-[18px]">pending_actions</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">{stats?.disputes?.underReviewCount || 0}</div>
          <div className="font-body-sm text-body-sm text-on-surface-variant mt-xs">Awaiting issuer decision</div>
        </div>
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Total Won (YTD)
            <span className="material-symbols-outlined text-tertiary-container text-[18px]">check_circle</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">
            {((stats?.disputes?.totalWonVolume || 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
          </div>
          <div className="font-body-sm text-body-sm text-tertiary-container mt-xs flex items-center gap-xs">
            <span className="material-symbols-outlined text-[14px]">trending_up</span> Trending
          </div>
        </div>
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Total Lost (YTD)
            <span className="material-symbols-outlined text-on-surface-variant text-[18px]">cancel</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">
            {((stats?.disputes?.totalLostVolume || 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
          </div>
          <div className="font-body-sm text-body-sm text-on-surface-variant mt-xs flex items-center gap-xs">
            <span className="material-symbols-outlined text-[14px]">trending_flat</span> Stable
          </div>
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="bg-surface-container-lowest rounded-t border border-b-0 border-outline-variant p-md flex flex-col md:flex-row gap-md items-center justify-between">
        <div className="flex flex-wrap gap-sm w-full md:w-auto">
          {/* Status Filter Group */}
          <div className="inline-flex rounded border border-outline-variant bg-surface overflow-hidden">
            {['All', 'Needs Response', 'Under Review', 'Closed'].map(status => (
              <button 
                key={status}
                onClick={() => setFilter(status)}
                className={cn(
                  "px-md py-xs font-label-md text-label-md transition-colors border-r border-outline-variant flex items-center gap-xs",
                  filter === status ? "bg-secondary-container text-on-secondary-container" : "text-on-surface-variant hover:bg-surface-variant"
                )}
              >
                {status === 'Needs Response' && <span className="w-2 h-2 rounded-full bg-error"></span>}
                {status === 'Under Review' && <span className="w-2 h-2 rounded-full bg-secondary"></span>}
                {status}
              </button>
            ))}
          </div>
          {/* Date Filter */}
          <div className="relative">
            <span className="material-symbols-outlined absolute left-sm top-1/2 -translate-y-1/2 text-on-surface-variant text-[16px]">calendar_today</span>
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="pl-xl pr-md py-xs border border-outline-variant rounded bg-surface hover:bg-surface-variant transition-colors font-body-sm text-body-sm text-on-surface-variant appearance-none outline-none focus:ring-1 focus:ring-secondary"
            >
              <option value="All Time">All Time</option>
              <option value="Last 24h">Last 24h</option>
              <option value="7 Days">7 Days</option>
              <option value="Last 30 Days">Last 30 Days</option>
            </select>
          </div>
        </div>
        <div className="relative w-full md:w-72">
          <span className="material-symbols-outlined absolute left-sm top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
          <input 
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-surface pl-xl pr-sm py-xs rounded border border-outline-variant text-body-sm font-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none transition-colors" 
            placeholder="Search Dispute ID..." 
          />
        </div>
      </div>

      {/* High-Density Data Table */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-b overflow-hidden shadow-sm flex-1 flex flex-col min-h-0">
        <div className="overflow-x-auto overflow-y-auto flex-1 custom-scrollbar">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant sticky top-0 z-10">
              <tr>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap w-48">Dispute ID</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Amount</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Status</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap hidden lg:table-cell">Reason</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Due Date</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant bg-surface-container-lowest">
              {filteredDisputes.map(d => (
                <tr key={d.id} className="transition-colors cursor-pointer hover:bg-surface-variant/30 group">
                  <td className="py-sm px-md">
                    <div className="flex items-center gap-sm">
                      <span className="material-symbols-outlined text-on-surface-variant text-[18px]">
                        {d.isRefund ? 'keyboard_return' : 'gavel'}
                      </span>
                      <div>
                        <div className="font-code-sm text-code-sm text-primary">{d.id}</div>
                        <div className="font-body-sm text-body-sm text-on-surface-variant text-[12px]">{d.chargeId}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-sm px-md">
                    <div className="font-body-md text-body-md font-medium text-primary">{d.amount}</div>
                    <div className="font-body-sm text-body-sm text-on-surface-variant text-[12px]">USD</div>
                  </td>
                  <td className="py-sm px-md">
                    <span className={cn(
                      "inline-flex items-center gap-xs px-xs py-0.5 rounded font-label-md text-label-md text-[11px] whitespace-nowrap border",
                      d.status === 'Needs Response' && "bg-error-container text-on-error-container border-transparent",
                      d.status === 'Under Review' && "bg-surface-container-high text-on-surface border-outline-variant",
                      d.status === 'Processed' && "bg-surface-dim text-on-surface border-transparent",
                      d.status === 'Won' && "bg-[#e6f4ea] text-[#137333] border-[#ceead6]",
                      d.status === 'Lost' && "bg-surface-container text-on-surface-variant border-transparent"
                    )}>
                      {d.status === 'Needs Response' && <span className="w-1.5 h-1.5 rounded-full bg-error"></span>}
                      {d.status === 'Under Review' && <span className="w-1.5 h-1.5 rounded-full bg-secondary"></span>}
                      {d.status === 'Processed' && <span className="material-symbols-outlined text-[12px]">check</span>}
                      {d.status === 'Won' && <span className="material-symbols-outlined text-[12px]">verified</span>}
                      {d.status === 'Lost' && <span className="material-symbols-outlined text-[12px]">block</span>}
                      {d.status}
                    </span>
                  </td>
                  <td className="py-sm px-md hidden lg:table-cell">
                    <div className="font-body-sm text-body-sm text-primary">{d.reason}</div>
                    <div className="font-body-sm text-body-sm text-on-surface-variant text-[12px] truncate w-48">{d.description}</div>
                  </td>
                  <td className="py-sm px-md">
                    <div className={cn(
                      "font-body-sm text-body-sm",
                      d.status === 'Needs Response' ? "text-error font-medium" : "text-on-surface-variant"
                    )}>{d.due}</div>
                  </td>
                  <td className="py-sm px-md text-right">
                    <button className={cn(
                      "font-label-md text-label-md transition-colors",
                      d.status === 'Needs Response' 
                        ? "text-secondary hover:text-secondary-container"
                        : "text-on-surface-variant hover:text-primary opacity-0 group-hover:opacity-100"
                    )}>{d.action}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        
        {/* Pagination Footer */}
        <div className="bg-surface-container-lowest border-t border-outline-variant p-sm flex items-center justify-between shrink-0">
          <div className="font-body-sm text-body-sm text-on-surface-variant">Showing 1-{filteredDisputes.length} of 124 results</div>
          <div className="flex gap-xs">
            <button className="w-8 h-8 flex items-center justify-center border border-outline-variant rounded bg-surface text-outline cursor-not-allowed" disabled>
              <span className="material-symbols-outlined text-[18px]">chevron_left</span>
            </button>
            <button className="w-8 h-8 flex items-center justify-center border border-outline-variant rounded bg-surface-container-lowest text-primary hover:bg-surface-variant transition-colors">1</button>
            <button className="w-8 h-8 flex items-center justify-center border border-outline-variant rounded bg-surface text-primary hover:bg-surface-variant transition-colors">
              <span className="material-symbols-outlined text-[18px]">chevron_right</span>
            </button>
          </div>
        </div>
      </div>
      
      {/* Footer */}
      <footer className="w-full py-xl flex justify-between items-center border-t border-outline-variant mt-xl shrink-0 text-on-surface-variant font-body-sm text-body-sm">
        <div>© 2024 NexusPay Infrastructure. SOC2 Type II Certified.</div>
        <div className="flex gap-md">
          <a className="hover:underline hover:text-secondary opacity-100" href="#">Legal</a>
          <a className="hover:underline hover:text-secondary opacity-100" href="#">Privacy</a>
          <a className="hover:underline hover:text-secondary opacity-100" href="#">Security</a>
          <a className="hover:underline hover:text-secondary opacity-100" href="#">Uptime</a>
        </div>
      </footer>
    </div>
  );
}
