import { useState, useEffect } from 'react';
import { useToast } from '../context/ToastContext';
import { api } from '../utils/api';

export function Balances() {
  const { addToast } = useToast();
  const [stats, setStats] = useState<any>(null);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [isSubmittingPayout, setIsSubmittingPayout] = useState(false);

  const fetchStats = async () => {
    try {
      const data = await api.get<any>('/merchants/stats');
      setStats(data);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchSettlements = async () => {
    try {
      const data = await api.get<any[]>('/merchants/settlements');
      setSettlements(data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchStats();
    fetchSettlements();
  }, []);

  const handlePayout = async () => {
    if (isSubmittingPayout) return;
    
    // Check if there is captured volume to settle
    if (!stats || stats.totalVolume <= 0) {
      addToast('No captured funds available to pay out!', 'error');
      return;
    }

    setIsSubmittingPayout(true);
    try {
      await api.post('/merchants/settlements/trigger', {});
      addToast('Payout initiated and processed successfully!', 'success');
      
      // Refresh page data
      await fetchStats();
      await fetchSettlements();
    } catch (err: any) {
      addToast(err.message || 'Failed to initiate payout', 'error');
    } finally {
      setIsSubmittingPayout(false);
    }
  };

  return (
    <div className="flex-1 p-margin-mobile md:p-margin-desktop w-full flex flex-col h-full overflow-hidden">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-md mb-lg">
        <div>
          <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-primary mb-xs">Balances</h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-2xl">Overview of your current balance, pending funds, and recent payouts.</p>
        </div>
        <div className="flex gap-sm">
          <button 
            onClick={handlePayout} 
            disabled={isSubmittingPayout}
            className="flex items-center gap-xs px-md py-sm bg-primary-container text-on-primary border border-primary-container rounded font-label-md text-label-md hover:bg-primary transition-colors shadow-[0px_4px_12px_rgba(15,23,42,0.08)] disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">account_balance</span> 
            {isSubmittingPayout ? 'Processing...' : 'Pay out to bank'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-md mb-lg">
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Total Captured Volume
            <span className="material-symbols-outlined text-secondary text-[18px]">account_balance_wallet</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">
            {(stats?.totalVolume / 100 || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
          </div>
          {stats?.totalVolume > 0 && (
            <div className="font-body-sm text-body-sm text-on-surface-variant mt-xs">Available instantly</div>
          )}
        </div>
        
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Pending
            <span className="material-symbols-outlined text-tertiary-container text-[18px]">pending_actions</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">
            {(stats?.pendingVolume / 100 || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
          </div>
          {stats?.pendingVolume > 0 && (
            <div className="font-body-sm text-body-sm text-on-surface-variant mt-xs">Clearing in 2-3 business days</div>
          )}
        </div>

        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Reserved
            <span className="material-symbols-outlined text-error text-[18px]">lock</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">
            {(stats?.reservedVolume / 100 || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
          </div>
          {stats?.reservedVolume > 0 && (
            <div className="font-body-sm text-body-sm text-on-surface-variant mt-xs">Held for potential disputes</div>
          )}
        </div>

        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Next Payout
            <span className="material-symbols-outlined text-secondary text-[18px]">event</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">
            {stats?.totalVolume > 0 ? new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'None'}
          </div>
          {stats?.totalVolume > 0 && (
            <div className="font-body-sm text-body-sm text-secondary mt-xs">
              Estimated {(stats?.totalVolume / 100 || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
            </div>
          )}
        </div>
      </div>

      {settlements.length > 0 ? (
        <div className="bg-surface-container-lowest border border-outline-variant rounded shadow-sm flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="px-lg py-md border-b border-outline-variant bg-surface-container-low flex justify-between items-center">
            <h3 className="font-headline-md text-headline-md text-primary">Recent Payouts</h3>
            <span className="font-body-sm text-body-sm text-on-surface-variant">Showing {settlements.length} records</span>
          </div>
          <div className="overflow-x-auto overflow-y-auto flex-1 custom-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant sticky top-0 z-10">
                <tr>
                  <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Payout ID</th>
                  <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Amount</th>
                  <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Status</th>
                  <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Payout Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant bg-surface-container-lowest font-code-sm text-code-sm">
                {settlements.map(s => (
                  <tr key={s.id} className="transition-colors cursor-pointer hover:bg-surface-variant/30">
                    <td className="py-sm px-md font-code-sm text-secondary font-medium">{s.id}</td>
                    <td className="py-sm px-md font-body-md font-medium text-primary">{(s.amount / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                    <td className="py-sm px-md">
                      <span className="inline-flex items-center gap-xs px-xs py-0.5 rounded font-label-md text-label-md text-[11px] whitespace-nowrap border bg-[#e6f4ea] text-[#137333] border-[#ceead6]">
                        {s.status}
                      </span>
                    </td>
                    <td className="py-sm px-md font-body-sm text-on-surface-variant">{new Date(s.settlement_date || s.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-surface-container-lowest border border-outline-variant rounded shadow-sm flex-1 p-xl flex flex-col items-center justify-center text-center">
          <span className="material-symbols-outlined text-[48px] text-outline-variant mb-md">history</span>
          <h3 className="font-headline-md text-headline-md text-primary mb-xs">No recent payouts</h3>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-md">Once you receive payments and they clear the pending period, they will be paid out to your connected bank account.</p>
          <button onClick={() => addToast('Opening bank account settings...', 'info')} className="mt-md px-md py-sm border border-outline-variant rounded font-label-md text-label-md hover:bg-surface-variant transition-colors">Manage Bank Accounts</button>
        </div>
      )}
    </div>
  );
}
