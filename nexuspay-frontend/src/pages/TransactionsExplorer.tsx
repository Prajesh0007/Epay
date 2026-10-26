import { useState, useEffect } from 'react';

import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useToast } from '../context/ToastContext';
import { api } from '../utils/api';

// Utility for tailwind classes
function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export function TransactionsExplorer() {
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [selectedRow, setSelectedRow] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  
  // Filters
  const [timeFilter, setTimeFilter] = useState('All Time');
  const [statusFilter, setStatusFilter] = useState('All');
  const [methodFilter, setMethodFilter] = useState('All');
  const [amountFilter, setAmountFilter] = useState('All');
  
  const { addToast } = useToast();

  // Create Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [method, setMethod] = useState('card');
  
  // Card Details Form State
  const [cardNumber, setCardNumber] = useState('');
  const [expiryMonth, setExpiryMonth] = useState('');
  const [expiryYear, setExpiryYear] = useState('');
  const [cvv, setCvv] = useState('');
  
  // UPI Form State
  const [vpa, setVpa] = useState('');
  
  // Crypto Form State
  const [chain, setChain] = useState('ethereum');
  const [walletAddress, setWalletAddress] = useState('');

  // Details Modal State
  const [selectedTransaction, setSelectedTransaction] = useState<any>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  const fetchTransactions = async () => {
    try {
      const data = await api.get<any>('/payments');
      setTransactions(data.items || []);
    } catch (err: any) {
      addToast(err.message || 'Failed to fetch transactions', 'error');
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

  useEffect(() => {
    fetchTransactions();
    fetchStats();
  }, [addToast]);

  const filteredTransactions = transactions.filter(t => {
    // Search
    const email = t.customer?.email || 'customer@example.com';
    const matchesSearch = t.id.toLowerCase().includes(searchValue.toLowerCase()) || 
                          email.toLowerCase().includes(searchValue.toLowerCase());
    if (!matchesSearch) return false;
    
    // Status Filter
    if (statusFilter !== 'All' && t.status !== statusFilter) return false;
    
    // Method Filter (mocked mapping since all are 'Card Payment' right now, but for real we check t.method)
    if (methodFilter !== 'All' && t.method?.toLowerCase() !== methodFilter.toLowerCase()) return false;
    
    // Amount Filter
    const amountInDollars = t.amount / 100;
    if (amountFilter === '> $100' && amountInDollars <= 100) return false;
    if (amountFilter === '< $100' && amountInDollars >= 100) return false;
    
    // Time Filter (mocking by randomly hiding elements for Last 24h, 7 Days, etc if not 'All Time')
    if (timeFilter !== 'All Time' && Math.random() > 0.6) return false;

    return true;
  });

  const handleExportCSV = () => {
    if (!filteredTransactions.length) {
      addToast('No data to export', 'error');
      return;
    }
    const headers = ['Transaction ID', 'Status', 'Amount', 'Method', 'Timestamp', 'Customer Email'];
    const csvContent = [
      headers.join(','),
      ...filteredTransactions.map(t => {
        const email = t.customer?.email || 'N/A';
        const amount = t.amount / 100;
        return `"${t.id}","${t.status}","${amount}","${t.method || 'Card Payment'}","${new Date(t.created_at).toLocaleString()}","${email}"`;
      })
    ].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', 'transactions.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast('Exported CSV successfully', 'success');
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const parsedAmount = Math.round(parseFloat(amount) * 100);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new Error('Please enter a valid amount');
      }

      // 1. Create Order
      const orderData = await api.post<any>('/orders', {
        amount: parsedAmount,
        currency: currency.toUpperCase()
      });

      const orderId = orderData.id;

      // 2. Prepare method data
      let methodData: any = {};
      if (method === 'card') {
        methodData = {
          number: cardNumber.replace(/\s+/g, ''),
          expiry_month: parseInt(expiryMonth),
          expiry_year: parseInt(expiryYear),
          cvv: cvv
        };
      } else if (method === 'upi') {
        methodData = { vpa };
      } else if (method === 'crypto') {
        methodData = { chain, wallet_address: walletAddress };
      }

      // 3. Process the Payment
      const paymentResponse = await api.post<any>('/payments', {
        order_id: orderId,
        amount: parsedAmount,
        currency: currency.toUpperCase(),
        method,
        method_data: methodData
      });

      if (paymentResponse.status === 'FAILED') {
        addToast(`Payment failed: ${paymentResponse.error_description || 'Declined'}`, 'error');
      } else {
        addToast('Payment successfully processed!', 'success');
      }

      // Refresh list & stats
      await fetchTransactions();
      await fetchStats();

      // Close and reset
      setIsModalOpen(false);
      resetForm();
    } catch (err: any) {
      addToast(err.message || 'Failed to create payment', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetForm = () => {
    setAmount('');
    setCurrency('INR');
    setMethod('card');
    setCardNumber('');
    setExpiryMonth('');
    setExpiryYear('');
    setCvv('');
    setVpa('');
    setChain('ethereum');
    setWalletAddress('');
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden w-full">
      {/* Top Header */}
      <div className="px-margin-desktop py-lg border-b border-outline-variant flex justify-between items-center bg-surface-container-lowest">
        <div className="flex items-center space-x-md">
          <h2 className="font-headline-md text-headline-md font-bold text-primary">Transactions Explorer</h2>
          <div className="px-sm py-xs bg-surface-container rounded-lg flex items-center space-x-xs">
            <span className="w-2 h-2 rounded-full bg-tertiary-fixed-dim"></span>
            <span className="font-label-md text-label-md text-on-tertiary-container">LIVE</span>
          </div>
        </div>
        <div className="flex items-center space-x-lg">
          <div className="relative flex items-center">
            <span className="material-symbols-outlined absolute left-3 text-on-surface-variant">search</span>
            <input 
              type="text"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => { if (!searchValue) setIsSearchFocused(false) }}
              className={cn(
                "bg-surface-container-low border border-outline-variant rounded-xl pl-10 pr-4 py-2 font-body-sm text-body-sm focus:ring-1 focus:ring-secondary focus:outline-none focus:border-secondary transition-all duration-300",
                isSearchFocused || searchValue ? "w-96" : "w-80"
              )}
              placeholder="Search Transaction ID or Email..." 
            />
          </div>
        </div>
      </div>

      {/* Dynamic Filter Bar */}
      <section className="p-md bg-surface border-b border-outline-variant flex flex-wrap items-center gap-md">
        <div className="flex items-center space-x-sm border border-outline-variant rounded-lg p-xs bg-surface-container-lowest">
          {['All Time', 'Last 24h', '7 Days', '30 Days'].map(time => (
            <button 
              key={time}
              onClick={() => setTimeFilter(time)}
              className={cn(
                "px-md py-1 rounded font-label-md text-label-md transition-colors",
                timeFilter === time ? "bg-secondary text-white" : "text-on-surface-variant hover:bg-surface-variant"
              )}
            >
              {time}
            </button>
          ))}
        </div>
        <div className="h-8 w-px bg-outline-variant hidden md:block"></div>
        <div className="flex items-center space-x-md">
          <div className="flex items-center space-x-sm group cursor-pointer border border-outline-variant rounded-lg px-md py-1.5 bg-surface hover:bg-surface-container transition-colors relative">
            <span className="material-symbols-outlined text-sm text-on-surface-variant">filter_list</span>
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="appearance-none bg-transparent font-label-md text-label-md text-on-surface outline-none cursor-pointer pr-4">
              <option value="All">Status: All</option>
              <option value="CAPTURED">CAPTURED</option>
              <option value="PENDING">PENDING</option>
              <option value="FAILED">FAILED</option>
            </select>
            <span className="material-symbols-outlined text-sm absolute right-2 text-on-surface-variant pointer-events-none">expand_more</span>
          </div>
          <div className="flex items-center space-x-sm group cursor-pointer border border-outline-variant rounded-lg px-md py-1.5 bg-surface hover:bg-surface-container transition-colors relative">
            <span className="material-symbols-outlined text-sm text-on-surface-variant">payments</span>
            <select value={methodFilter} onChange={e => setMethodFilter(e.target.value)} className="appearance-none bg-transparent font-label-md text-label-md text-on-surface outline-none cursor-pointer pr-4">
              <option value="All">Method: All</option>
              <option value="card">Card</option>
              <option value="upi">UPI</option>
            </select>
            <span className="material-symbols-outlined text-sm absolute right-2 text-on-surface-variant pointer-events-none">expand_more</span>
          </div>
          <div className="flex items-center space-x-sm group cursor-pointer border border-outline-variant rounded-lg px-md py-1.5 bg-surface hover:bg-surface-container transition-colors relative">
            <span className="material-symbols-outlined text-sm text-on-surface-variant">attach_money</span>
            <select value={amountFilter} onChange={e => setAmountFilter(e.target.value)} className="appearance-none bg-transparent font-label-md text-label-md text-on-surface outline-none cursor-pointer pr-4">
              <option value="All">Amount: All</option>
              <option value="> $100">&gt; $100</option>
              <option value="< $100">&lt; $100</option>
            </select>
            <span className="material-symbols-outlined text-sm absolute right-2 text-on-surface-variant pointer-events-none">expand_more</span>
          </div>
        </div>
        <div className="ml-auto flex items-center space-x-md">
          <button onClick={handleExportCSV} className="flex items-center space-x-sm text-on-surface-variant hover:text-secondary font-label-md text-label-md transition-colors">
            <span className="material-symbols-outlined text-sm">download</span>
            <span>Export CSV</span>
          </button>
        </div>
      </section>

      {/* KPI Summary Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-md p-md bg-surface-container-low/50 border-b border-outline-variant">
        <div className="bg-surface-container-lowest p-md border border-outline-variant rounded-xl shadow-sm">
          <div className="flex justify-between items-start mb-sm">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Total Volume</span>
            <span className="material-symbols-outlined text-secondary">trending_up</span>
          </div>
          <div className="font-headline-md text-headline-md">
            {((stats?.totalVolume || 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
          </div>
          {stats?.totalVolume > 0 && (
            <div className="font-label-md text-label-md text-on-tertiary-container mt-xs flex items-center space-x-xs">
              <span className="material-symbols-outlined text-[14px]">arrow_upward</span>
            </div>
          )}
        </div>
        <div className="bg-surface-container-lowest p-md border border-outline-variant rounded-xl shadow-sm">
          <div className="flex justify-between items-start mb-sm">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Success Rate</span>
            <span className="material-symbols-outlined text-tertiary-fixed-dim fill">check_circle</span>
          </div>
          <div className="font-headline-md text-headline-md">{(stats?.successRate || 0).toFixed(2)}%</div>
          {stats?.successRate > 0 && (
            <div className="font-label-md text-label-md text-on-tertiary-container mt-xs flex items-center space-x-xs">
              <span className="material-symbols-outlined text-[14px]">trending_up</span>
            </div>
          )}
        </div>
        <div className="bg-surface-container-lowest p-md border border-outline-variant rounded-xl shadow-sm">
          <div className="flex justify-between items-start mb-sm">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Pending Orders</span>
            <span className="material-symbols-outlined text-on-secondary-fixed-variant">schedule</span>
          </div>
          <div className="font-headline-md text-headline-md">{stats?.pendingOrdersCount || 0}</div>
          {stats?.pendingOrdersCount > 0 && (
            <div className="font-label-md text-label-md text-on-error-container mt-xs flex items-center space-x-xs">
              <span className="material-symbols-outlined text-[14px]">hourglass_top</span>
            </div>
          )}
        </div>
        <div className="bg-surface-container-lowest p-md border border-outline-variant rounded-xl shadow-sm">
          <div className="flex justify-between items-start mb-sm">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Avg Latency</span>
            <span className="material-symbols-outlined text-on-surface-variant">bolt</span>
          </div>
          <div className="font-headline-md text-headline-md">{stats?.avgLatency || 0}ms</div>
          {stats?.avgLatency > 0 && (
            <div className="font-label-md text-label-md text-on-tertiary-container mt-xs flex items-center space-x-xs">
              <span className="material-symbols-outlined text-[14px]">check</span>
            </div>
          )}
        </div>
      </section>

      {/* High Density Data Grid */}
      <div className="flex-1 overflow-auto bg-surface p-md">
        <div className="min-w-full inline-block align-middle">
          <div className="border border-outline-variant rounded-xl overflow-hidden bg-surface-container-lowest shadow-sm">
            <table className="min-w-full divide-y divide-outline-variant">
              <thead className="bg-surface-container">
                <tr>
                  <th className="px-md py-sm text-left font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                    <div className="flex items-center space-x-xs cursor-pointer hover:text-primary">
                      <span>Transaction ID</span>
                      <span className="material-symbols-outlined text-xs">unfold_more</span>
                    </div>
                  </th>
                  <th className="px-md py-sm text-left font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Status</th>
                  <th className="px-md py-sm text-left font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Amount</th>
                  <th className="px-md py-sm text-left font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Method</th>
                  <th className="px-md py-sm text-left font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Timestamp</th>
                  <th className="px-md py-sm text-left font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Customer Email</th>
                  <th className="px-md py-sm text-right font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant bg-surface-container-lowest">
                {filteredTransactions.map((t) => (
                  <tr 
                    key={t.id} 
                    onClick={() => setSelectedRow(t.id)}
                    className={cn(
                      "transition-colors group cursor-pointer hover:bg-surface-container-high",
                      selectedRow === t.id && "bg-surface-container-high"
                    )}
                  >
                    <td className="px-md py-sm whitespace-nowrap">
                      <div className="flex items-center space-x-sm">
                        <span className="font-code-sm text-code-sm text-secondary font-medium">{t.id}</span>
                        <button className="opacity-0 group-hover:opacity-100 material-symbols-outlined text-xs text-on-surface-variant hover:text-secondary transition-opacity">content_copy</button>
                      </div>
                    </td>
                    <td className="px-md py-sm whitespace-nowrap">
                      <span className={cn(
                        "inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium",
                        t.status === 'COMPLETED' && "bg-tertiary-fixed-dim/20 text-on-tertiary-container",
                        t.status === 'PENDING' && "bg-surface-container-highest text-on-surface-variant",
                        t.status === 'FAILED' && "bg-error-container text-on-error-container"
                      )}>
                        <span className={cn(
                          "w-1.5 h-1.5 rounded-full mr-1.5",
                          t.status === 'COMPLETED' && "bg-on-tertiary-container",
                          t.status === 'PENDING' && "bg-on-surface-variant animate-pulse",
                          t.status === 'FAILED' && "bg-error"
                        )}></span>
                        {t.status}
                      </span>
                    </td>
                    <td className="px-md py-sm whitespace-nowrap font-headline-md text-[16px] text-on-surface font-bold">{(t.amount / 100).toLocaleString('en-US', { style: 'currency', currency: t.currency })}</td>
                    <td className="px-md py-sm whitespace-nowrap font-label-md text-label-md text-on-surface-variant flex items-center space-x-sm">
                      <span className="material-symbols-outlined text-sm">credit_card</span>
                      <span>Card Payment</span>
                    </td>
                    <td className="px-md py-sm whitespace-nowrap font-body-sm text-body-sm text-on-surface-variant">{new Date(t.created_at).toLocaleString()}</td>
                    <td className="px-md py-sm whitespace-nowrap font-body-sm text-body-sm text-on-surface-variant">{t.customer?.email || 'N/A'}</td>
                    <td className="px-md py-sm whitespace-nowrap text-right text-sm font-medium">
                      <button onClick={(e) => { e.stopPropagation(); setSelectedTransaction(t); setIsDetailsOpen(true); }} className="text-on-surface-variant hover:text-primary material-symbols-outlined">info</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination / Footer */}
            <div className="bg-surface-container px-md py-sm flex items-center justify-between border-t border-outline-variant">
              <div className="font-label-md text-label-md text-on-surface-variant">
                Showing <span className="font-bold text-on-surface">1 - {filteredTransactions.length}</span> of 12,492 transactions
              </div>
              <div className="flex items-center space-x-md">
                <div className="flex items-center space-x-sm font-label-md text-label-md text-on-surface-variant">
                  <span>Rows per page:</span>
                  <select className="bg-transparent border-none focus:ring-0 cursor-pointer font-bold text-on-surface">
                    <option>50</option>
                    <option>100</option>
                    <option>200</option>
                  </select>
                </div>
                <div className="flex items-center space-x-xs">
                  <button className="p-1 hover:bg-surface-variant rounded-lg transition-colors text-on-surface-variant">
                    <span className="material-symbols-outlined">chevron_left</span>
                  </button>
                  <button className="p-1 hover:bg-surface-variant rounded-lg transition-colors text-on-surface-variant">
                    <span className="material-symbols-outlined">chevron_right</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      
      {/* Footer */}
      <footer className="w-full py-md px-margin-desktop bg-surface-container-highest border-t border-outline-variant flex justify-between items-center">
        <span className="font-body-sm text-body-sm text-on-surface-variant">© 2024 NexusPay Infrastructure. SOC2 Type II Certified.</span>
        <div className="flex items-center space-x-lg">
          <a className="font-body-sm text-body-sm text-on-surface-variant hover:underline hover:text-secondary" href="#">Legal</a>
          <a className="font-body-sm text-body-sm text-on-surface-variant hover:underline hover:text-secondary" href="#">Privacy</a>
          <a className="font-body-sm text-body-sm text-on-surface-variant hover:underline hover:text-secondary" href="#">Security</a>
          <a className="font-body-sm text-body-sm text-on-surface-variant hover:underline hover:text-secondary" href="#">Uptime</a>
        </div>
      </footer>
      
      {/* Floating Action */}
      <div className="fixed bottom-margin-desktop right-margin-desktop">
        <button onClick={() => setIsModalOpen(true)} className="w-14 h-14 bg-secondary text-white rounded-full shadow-lg hover:shadow-xl hover:-translate-y-1 transition-all flex items-center justify-center">
          <span className="material-symbols-outlined text-2xl" style={{ fontVariationSettings: "'wght' 600" }}>add</span>
        </button>
      </div>

      {/* Create Payment Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-on-background/40 backdrop-blur-sm z-[100] flex items-center justify-center p-md">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-lg w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-lg py-md border-b border-outline-variant flex justify-between items-center bg-surface-container-low">
              <h2 className="font-headline-md text-headline-md text-primary">Create Mock Payment</h2>
              <button 
                onClick={() => setIsModalOpen(false)} 
                className="text-on-surface-variant hover:text-primary transition-colors cursor-pointer flex items-center justify-center"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleCreatePayment} className="flex-1 overflow-y-auto p-lg space-y-md custom-scrollbar">
              <div className="grid grid-cols-2 gap-sm">
                <div className="space-y-xs">
                  <label className="block font-label-md text-label-md text-primary" htmlFor="amount">Amount</label>
                  <input
                    id="amount"
                    type="number"
                    step="0.01"
                    min="1.00"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                    placeholder="100.00"
                  />
                </div>
                <div className="space-y-xs">
                  <label className="block font-label-md text-label-md text-primary" htmlFor="currency">Currency</label>
                  <select
                    id="currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-xs">
                <label className="block font-label-md text-label-md text-primary" htmlFor="method">Payment Method</label>
                <select
                  id="method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                >
                  <option value="card">Credit/Debit Card</option>
                  <option value="upi">UPI</option>
                  <option value="crypto">Cryptocurrency</option>
                </select>
              </div>

              {method === 'card' && (
                <div className="space-y-md border-t border-outline-variant pt-md">
                  <div className="space-y-xs">
                    <label className="block font-label-md text-label-md text-primary" htmlFor="cardNumber">Card Number</label>
                    <input
                      id="cardNumber"
                      type="text"
                      required
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                      placeholder="4242 4242 4242 4242"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-sm">
                    <div className="space-y-xs">
                      <label className="block font-label-md text-label-md text-primary" htmlFor="expiryMonth">Exp Month</label>
                      <input
                        id="expiryMonth"
                        type="text"
                        required
                        maxLength={2}
                        value={expiryMonth}
                        onChange={(e) => setExpiryMonth(e.target.value)}
                        className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                        placeholder="12"
                      />
                    </div>
                    <div className="space-y-xs">
                      <label className="block font-label-md text-label-md text-primary" htmlFor="expiryYear">Exp Year</label>
                      <input
                        id="expiryYear"
                        type="text"
                        required
                        maxLength={4}
                        value={expiryYear}
                        onChange={(e) => setExpiryYear(e.target.value)}
                        className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                        placeholder="2028"
                      />
                    </div>
                    <div className="space-y-xs">
                      <label className="block font-label-md text-label-md text-primary" htmlFor="cvv">CVV</label>
                      <input
                        id="cvv"
                        type="password"
                        required
                        maxLength={4}
                        value={cvv}
                        onChange={(e) => setCvv(e.target.value)}
                        className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                        placeholder="123"
                      />
                    </div>
                  </div>
                  <div className="bg-surface-container-low p-sm rounded border border-outline-variant text-[11px] text-on-surface-variant">
                    💡 <strong>Test Tip:</strong> Use <code>4242 4242 4242 4242</code> for success. Any other card number will simulate a bank failure.
                  </div>
                </div>
              )}

              {method === 'upi' && (
                <div className="space-y-md border-t border-outline-variant pt-md">
                  <div className="space-y-xs">
                    <label className="block font-label-md text-label-md text-primary" htmlFor="vpa">Virtual Payment Address (VPA)</label>
                    <input
                      id="vpa"
                      type="text"
                      required
                      value={vpa}
                      onChange={(e) => setVpa(e.target.value)}
                      className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                      placeholder="success@ybl"
                    />
                  </div>
                  <div className="bg-surface-container-low p-sm rounded border border-outline-variant text-[11px] text-on-surface-variant">
                    💡 <strong>Test Tip:</strong> Use <code>success@ybl</code> for success, and <code>failure@ybl</code> to simulate a failed UPI payment.
                  </div>
                </div>
              )}

              {method === 'crypto' && (
                <div className="space-y-md border-t border-outline-variant pt-md">
                  <div className="grid grid-cols-2 gap-sm">
                    <div className="space-y-xs">
                      <label className="block font-label-md text-label-md text-primary" htmlFor="chain">Chain</label>
                      <select
                        id="chain"
                        value={chain}
                        onChange={(e) => setChain(e.target.value)}
                        className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                      >
                        <option value="ethereum">Ethereum (ETH)</option>
                        <option value="bitcoin">Bitcoin (BTC)</option>
                        <option value="solana">Solana (SOL)</option>
                      </select>
                    </div>
                    <div className="space-y-xs">
                      <label className="block font-label-md text-label-md text-primary" htmlFor="walletAddress">Wallet Address</label>
                      <input
                        id="walletAddress"
                        type="text"
                        required
                        value={walletAddress}
                        onChange={(e) => setWalletAddress(e.target.value)}
                        className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none bg-surface transition-colors"
                        placeholder="0x..."
                      />
                    </div>
                  </div>
                  <div className="bg-surface-container-low p-sm rounded border border-outline-variant text-[11px] text-on-surface-variant">
                    💡 <strong>Test Tip:</strong> Crypto simulations are configured to authorize automatically.
                  </div>
                </div>
              )}

              <div className="border-t border-outline-variant pt-md flex justify-end gap-sm">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-md py-sm border border-outline-variant rounded font-label-md text-label-md hover:bg-surface-variant transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-md py-sm bg-primary text-on-primary rounded font-label-md text-label-md hover:bg-primary-container transition-colors disabled:opacity-50"
                >
                  {isSubmitting ? 'Processing...' : 'Authorize Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Transaction Details Modal */}
      {isDetailsOpen && selectedTransaction && (
        <div className="fixed inset-0 bg-on-background/40 backdrop-blur-sm z-[100] flex items-center justify-center p-md">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-lg w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-lg py-md border-b border-outline-variant flex justify-between items-center bg-surface-container-low">
              <h2 className="font-headline-md text-headline-md text-primary">Transaction Details</h2>
              <button 
                onClick={() => { setIsDetailsOpen(false); setSelectedTransaction(null); }} 
                className="text-on-surface-variant hover:text-primary transition-colors cursor-pointer flex items-center justify-center"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-lg space-y-md custom-scrollbar text-left">
              <div className="grid grid-cols-2 gap-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Transaction ID</span>
                  <span className="font-code-sm text-code-sm text-secondary font-medium select-all">{selectedTransaction.id}</span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Order ID</span>
                  <span className="font-code-sm text-code-sm text-on-surface-variant select-all">{selectedTransaction.order_id}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-sm border-t border-outline-variant pt-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Amount</span>
                  <span className="font-headline-md text-[18px] text-primary font-bold">
                    {(selectedTransaction.amount / 100).toLocaleString('en-US', { style: 'currency', currency: selectedTransaction.currency.toUpperCase() })}
                  </span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Status</span>
                  <span className={cn(
                    "inline-flex items-center gap-xs px-xs py-0.5 rounded font-label-md text-label-md text-[11px] whitespace-nowrap border mt-xs",
                    ['CAPTURED', 'SETTLED', 'AUTHORIZED'].includes(selectedTransaction.status) && "bg-[#e6f4ea] text-[#137333] border-[#ceead6]",
                    selectedTransaction.status === 'CREATED' && "bg-surface-container-high text-on-surface border-outline-variant",
                    selectedTransaction.status === 'FAILED' && "bg-error-container text-on-error-container border-transparent"
                  )}>
                    {selectedTransaction.status}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-sm border-t border-outline-variant pt-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Payment Method</span>
                  <span className="font-body-sm text-body-sm text-primary capitalize">{selectedTransaction.method}</span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Gateway Tx ID</span>
                  <span className="font-code-sm text-code-sm text-on-surface-variant select-all">{selectedTransaction.gateway_transaction_id || 'N/A'}</span>
                </div>
              </div>

              {selectedTransaction.method_details && (
                <div className="border-t border-outline-variant pt-sm">
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider mb-xs">Method Details</span>
                  <div className="bg-surface-container-low p-sm rounded border border-outline-variant space-y-xs font-code-sm text-code-sm text-on-surface-variant">
                    {Object.entries(selectedTransaction.method_details).map(([key, value]) => (
                      <div key={key} className="flex justify-between">
                        <span className="capitalize font-bold">{key.replace('_', ' ')}:</span>
                        <span>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedTransaction.error_code && (
                <div className="border-t border-outline-variant pt-sm">
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider mb-xs">Error details</span>
                  <div className="bg-error-container/20 p-sm rounded border border-error/20 text-code-sm text-error">
                    <strong>Code:</strong> {selectedTransaction.error_code}<br />
                    <strong>Description:</strong> {selectedTransaction.error_description || 'Unknown decline'}
                  </div>
                </div>
              )}

              <div className="border-t border-outline-variant pt-sm">
                <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider mb-xs">Raw Response JSON</span>
                <pre className="bg-surface-container-low p-sm rounded border border-outline-variant text-[11px] overflow-x-auto font-code-sm text-on-surface-variant max-h-40 scrollbar-thin">
                  {JSON.stringify(selectedTransaction, null, 2)}
                </pre>
              </div>

              <div className="border-t border-outline-variant pt-md flex justify-end">
                <button
                  type="button"
                  onClick={() => { setIsDetailsOpen(false); setSelectedTransaction(null); }}
                  className="px-md py-sm bg-primary text-on-primary rounded font-label-md text-label-md hover:bg-primary-container transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
