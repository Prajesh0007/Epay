import { useState, useEffect } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useToast } from '../context/ToastContext';
import { api } from '../utils/api';

function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export function Payments() {
  const { addToast } = useToast();
  const [filter, setFilter] = useState('All');
  const [payments, setPayments] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<any>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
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

  const fetchPayments = async () => {
    try {
      const data = await api.get<{items: any[]}>('/payments');
      setPayments(data.items || []);
    } catch (err: any) {
      addToast(err.message || 'Failed to fetch payments', 'error');
    }
  };
  
  const fetchStats = async () => {
    try {
      const data = await api.get<any>('/merchants/stats');
      setStats(data);
    } catch (err) {
      // Silent fail for stats
    }
  };

  useEffect(() => {
    fetchPayments();
    fetchStats();
  }, [addToast]);

  const filteredPayments = payments.filter(p => {
    if (filter === 'All') return true;
    if (filter === 'Succeeded') return ['AUTHORIZED', 'CAPTURED', 'SETTLED'].includes(p.status);
    if (filter === 'Processing') return ['CREATED'].includes(p.status);
    if (filter === 'Failed') return p.status === 'FAILED';
    return false;
  });

  const handleExportCSV = () => {
    if (filteredPayments.length === 0) {
      addToast('No payments to export', 'error');
      return;
    }

    const headers = ['Payment ID', 'Amount', 'Currency', 'Status', 'Order ID', 'Date'];
    const csvRows = [
      headers.join(','),
      ...filteredPayments.map(p => {
        return [
          p.id,
          (p.amount / 100).toFixed(2),
          p.currency,
          p.status,
          p.order_id || '',
          new Date(p.created_at).toISOString()
        ].join(',');
      })
    ];

    const csvString = csvRows.join('\n');
    const blob = new Blob([csvString], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `payments_export_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast('Payments exported to CSV!', 'success');
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || isSubmitting) return;

    setIsSubmitting(true);
    try {
      // Convert amount (e.g. 50.00) to smallest unit (cents/paise)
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
      await fetchPayments();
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
    <div className="flex-1 p-margin-mobile md:p-margin-desktop w-full flex flex-col h-full overflow-hidden">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-md mb-lg">
        <div>
          <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-primary mb-xs">Payments</h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-2xl">View and manage all payment intents and charges processed through your NexusGateway integration.</p>
        </div>
        <div className="flex gap-sm">
          <button onClick={handleExportCSV} className="flex items-center gap-xs px-md py-sm bg-surface text-on-background border border-outline-variant rounded font-label-md text-label-md hover:bg-surface-variant transition-colors shadow-sm">
            <span className="material-symbols-outlined text-[18px]">download</span> Export CSV
          </button>
          <button onClick={() => setIsModalOpen(true)} className="flex items-center gap-xs px-md py-sm bg-primary-container text-on-primary border border-primary-container rounded font-label-md text-label-md hover:bg-primary transition-colors shadow-[0px_4px_12px_rgba(15,23,42,0.08)]">
            <span className="material-symbols-outlined text-[18px]">add</span> Create Payment
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-md mb-lg">
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Total Volume (30d)
            <span className="material-symbols-outlined text-secondary text-[18px]">payments</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">{(stats?.totalVolume / 100 || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</div>
          {stats?.totalVolume > 0 && (
            <div className="font-body-sm text-body-sm text-tertiary-container mt-xs flex items-center gap-xs">
              <span className="material-symbols-outlined text-[14px]">trending_up</span>
            </div>
          )}
        </div>
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Success Rate
            <span className="material-symbols-outlined text-tertiary-container text-[18px]">check_circle</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">{(stats?.successRate || 0).toFixed(1)}%</div>
          <div className="font-body-sm text-body-sm text-on-surface-variant mt-xs">All payment methods</div>
        </div>
        <div className="bg-surface-container-lowest p-md rounded border border-outline-variant shadow-sm flex flex-col justify-between hover:shadow-[0px_4px_12px_rgba(15,23,42,0.08)] transition-shadow">
          <div className="font-label-md text-label-md text-on-surface-variant flex items-center justify-between mb-sm">
            Failed Payments
            <span className="material-symbols-outlined text-error text-[18px]">error</span>
          </div>
          <div className="font-display-lg text-display-lg text-primary">{stats?.failedPaymentsCount || 0}</div>
          {stats?.failedPaymentsCount > 0 && (
            <div className="font-body-sm text-body-sm text-error mt-xs">Requires attention</div>
          )}
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="bg-surface-container-lowest rounded-t border border-b-0 border-outline-variant p-md flex flex-col md:flex-row gap-md items-center justify-between">
        <div className="flex flex-wrap gap-sm w-full md:w-auto">
          {/* Status Filter Group */}
          <div className="inline-flex rounded border border-outline-variant bg-surface overflow-hidden">
            {['All', 'Succeeded', 'Processing', 'Failed'].map(status => (
              <button 
                key={status}
                onClick={() => setFilter(status)}
                className={cn(
                  "px-md py-xs font-label-md text-label-md transition-colors border-r border-outline-variant flex items-center gap-xs",
                  filter === status ? "bg-secondary-container text-on-secondary-container" : "text-on-surface-variant hover:bg-surface-variant"
                )}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-surface-container-lowest border border-outline-variant rounded-b overflow-hidden shadow-sm flex-1 flex flex-col min-h-0">
        <div className="overflow-x-auto overflow-y-auto flex-1 custom-scrollbar">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant sticky top-0 z-10">
              <tr>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Payment ID</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Amount</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Status</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Customer</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap">Date</th>
                <th className="py-sm px-md font-label-md text-label-md text-outline uppercase tracking-wider whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant bg-surface-container-lowest">
              {filteredPayments.map(p => (
                <tr key={p.id} className="transition-colors cursor-pointer hover:bg-surface-variant/30 group">
                  <td className="py-sm px-md font-code-sm text-primary">{p.id}</td>
                  <td className="py-sm px-md font-body-md font-medium text-primary">{(p.amount / 100).toLocaleString('en-US', { style: 'currency', currency: p.currency.toUpperCase() })}</td>
                  <td className="py-sm px-md">
                    <span className={cn(
                      "inline-flex items-center gap-xs px-xs py-0.5 rounded font-label-md text-label-md text-[11px] whitespace-nowrap border",
                      ['CAPTURED', 'SETTLED', 'AUTHORIZED'].includes(p.status) && "bg-[#e6f4ea] text-[#137333] border-[#ceead6]",
                      p.status === 'CREATED' && "bg-surface-container-high text-on-surface border-outline-variant",
                      p.status === 'FAILED' && "bg-error-container text-on-error-container border-transparent"
                    )}>
                      {p.status}
                    </span>
                  </td>
                  <td className="py-sm px-md font-code-sm text-on-surface-variant">{p.order_id || 'Direct'}</td>
                  <td className="py-sm px-md font-body-sm text-on-surface-variant">{new Date(p.created_at).toLocaleString()}</td>
                  <td className="py-sm px-md text-right">
                    <button onClick={() => { setSelectedPayment(p); setIsDetailsOpen(true); }} className="font-label-md text-label-md text-on-surface-variant hover:text-primary transition-colors opacity-0 group-hover:opacity-100">View Details</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

      {/* View Payment Details Modal */}
      {isDetailsOpen && selectedPayment && (
        <div className="fixed inset-0 bg-on-background/40 backdrop-blur-sm z-[100] flex items-center justify-center p-md">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-lg w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-lg py-md border-b border-outline-variant flex justify-between items-center bg-surface-container-low">
              <h2 className="font-headline-md text-headline-md text-primary">Payment Details</h2>
              <button 
                onClick={() => { setIsDetailsOpen(false); setSelectedPayment(null); }} 
                className="text-on-surface-variant hover:text-primary transition-colors cursor-pointer flex items-center justify-center"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-lg space-y-md custom-scrollbar text-left">
              <div className="grid grid-cols-2 gap-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Payment ID</span>
                  <span className="font-code-sm text-code-sm text-secondary font-medium select-all">{selectedPayment.id}</span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Order ID</span>
                  <span className="font-code-sm text-code-sm text-on-surface-variant select-all">{selectedPayment.order_id}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-sm border-t border-outline-variant pt-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Amount</span>
                  <span className="font-headline-md text-[18px] text-primary font-bold">
                    {(selectedPayment.amount / 100).toLocaleString('en-US', { style: 'currency', currency: selectedPayment.currency.toUpperCase() })}
                  </span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Status</span>
                  <span className={cn(
                    "inline-flex items-center gap-xs px-xs py-0.5 rounded font-label-md text-label-md text-[11px] whitespace-nowrap border mt-xs",
                    ['CAPTURED', 'SETTLED', 'AUTHORIZED'].includes(selectedPayment.status) && "bg-[#e6f4ea] text-[#137333] border-[#ceead6]",
                    selectedPayment.status === 'CREATED' && "bg-surface-container-high text-on-surface border-outline-variant",
                    selectedPayment.status === 'FAILED' && "bg-error-container text-on-error-container border-transparent"
                  )}>
                    {selectedPayment.status}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-sm border-t border-outline-variant pt-sm">
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Payment Method</span>
                  <span className="font-body-sm text-body-sm text-primary capitalize">{selectedPayment.method}</span>
                </div>
                <div>
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider">Gateway Tx ID</span>
                  <span className="font-code-sm text-code-sm text-on-surface-variant select-all">{selectedPayment.gateway_transaction_id || 'N/A'}</span>
                </div>
              </div>

              {selectedPayment.method_details && (
                <div className="border-t border-outline-variant pt-sm">
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider mb-xs">Method Details</span>
                  <div className="bg-surface-container-low p-sm rounded border border-outline-variant space-y-xs font-code-sm text-code-sm text-on-surface-variant">
                    {Object.entries(selectedPayment.method_details).map(([key, value]) => (
                      <div key={key} className="flex justify-between">
                        <span className="capitalize font-bold">{key.replace('_', ' ')}:</span>
                        <span>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedPayment.error_code && (
                <div className="border-t border-outline-variant pt-sm">
                  <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider mb-xs">Error details</span>
                  <div className="bg-error-container/20 p-sm rounded border border-error/20 text-code-sm text-error">
                    <strong>Code:</strong> {selectedPayment.error_code}<br />
                    <strong>Description:</strong> {selectedPayment.error_description || 'Unknown decline'}
                  </div>
                </div>
              )}

              <div className="border-t border-outline-variant pt-sm">
                <span className="block font-label-md text-[10px] text-outline uppercase tracking-wider mb-xs">Raw Response JSON</span>
                <pre className="bg-surface-container-low p-sm rounded border border-outline-variant text-[11px] overflow-x-auto font-code-sm text-on-surface-variant max-h-40 scrollbar-thin">
                  {JSON.stringify(selectedPayment, null, 2)}
                </pre>
              </div>

              <div className="border-t border-outline-variant pt-md flex justify-end">
                <button
                  type="button"
                  onClick={() => { setIsDetailsOpen(false); setSelectedPayment(null); }}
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
