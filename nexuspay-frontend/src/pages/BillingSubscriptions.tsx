import { useState, useEffect } from 'react';
import { api } from '../utils/api';
import { useToast } from '../context/ToastContext';

export function BillingSubscriptions() {
  const [planName, setPlanName] = useState('');
  const [basePrice, setBasePrice] = useState('0.00');
  const [interval, setIntervalVal] = useState('Monthly');
  const [taxEnabled, setTaxEnabled] = useState(true);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const { addToast } = useToast();

  const parsedPrice = parseFloat(basePrice) || 0;
  const taxAmount = taxEnabled ? parsedPrice * 0.08 : 0; // 8% mock tax
  const totalAmount = parsedPrice + taxAmount;

  const fetchSubscriptions = async () => {
    try {
      const data = await api.get<any[]>('/subscriptions');
      setSubscriptions(data);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchSubscriptions();
  }, []);

  const handleSaveConfiguration = async () => {
    if (!planName || parsedPrice <= 0) {
      addToast('Please provide a valid plan name and base price.', 'error');
      return;
    }
    
    setIsLoading(true);
    try {
      await api.post('/subscriptions', {
        plan_name: planName,
        amount: Math.round(totalAmount * 100), // store in cents
        interval: interval,
        currency: 'USD'
      });
      addToast('Configuration saved and subscription plan created!', 'success');
      setPlanName('');
      setBasePrice('0.00');
      fetchSubscriptions();
    } catch (e: any) {
      addToast(e.message || 'Failed to save configuration', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelSubscription = async (id: string) => {
    try {
      await api.post(`/subscriptions/${id}/cancel`);
      addToast('Subscription canceled successfully.', 'success');
      fetchSubscriptions();
    } catch (e: any) {
      addToast(e.message || 'Failed to cancel subscription', 'error');
    }
  };

  return (
    <div className="flex-1 p-margin-mobile md:p-margin-desktop w-full overflow-hidden overflow-y-auto h-full">
      <div className="mb-lg">
        <h1 className="font-headline-lg text-headline-lg-mobile md:text-headline-lg text-primary mb-xs">Billing & Subscriptions</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">Configure recurring revenue models, tax settings, and invoice templates.</p>
      </div>

      {/* Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter items-start mb-xl">
        {/* Settings Panel */}
        <div className="lg:col-span-7 space-y-lg">
          {/* Plan Creation */}
          <section className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md md:p-lg shadow-sm">
            <div className="flex items-center gap-sm mb-md border-b border-outline-variant pb-sm">
              <span className="material-symbols-outlined text-secondary">category</span>
              <h2 className="font-headline-md text-headline-md text-primary">Plan Creation</h2>
            </div>
            
            <div className="space-y-md">
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-xs">Plan Name</label>
                <input 
                  type="text" 
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  className="w-full border border-outline-variant rounded-lg p-sm font-body-md text-body-md focus:border-secondary focus:ring-1 focus:ring-secondary outline-none transition-colors" 
                  placeholder="e.g., Pro Tier Annual" 
                />
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-xs">Pricing Model</label>
                  <select className="w-full border border-outline-variant rounded-lg p-sm font-body-md text-body-md focus:border-secondary focus:ring-1 focus:ring-secondary outline-none appearance-none bg-surface-container-lowest">
                    <option>Flat Rate</option>
                    <option>Tiered Pricing</option>
                    <option>Usage Based</option>
                  </select>
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-xs">Billing Interval</label>
                  <select 
                    value={interval}
                    onChange={(e) => setIntervalVal(e.target.value)}
                    className="w-full border border-outline-variant rounded-lg p-sm font-body-md text-body-md focus:border-secondary focus:ring-1 focus:ring-secondary outline-none appearance-none bg-surface-container-lowest"
                  >
                    <option>Monthly</option>
                    <option>Annually</option>
                    <option>Quarterly</option>
                  </select>
                </div>
              </div>
              
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-xs">Base Price (USD)</label>
                <div className="relative">
                  <span className="absolute left-sm top-1/2 -translate-y-1/2 text-on-surface-variant font-code-sm text-code-sm">$</span>
                  <input 
                    type="number" 
                    value={basePrice}
                    onChange={(e) => setBasePrice(e.target.value)}
                    className="w-full pl-xl border border-outline-variant rounded-lg p-sm font-code-sm text-code-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none transition-colors" 
                    placeholder="0.00" 
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Tax Automation */}
          <section className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md md:p-lg shadow-sm">
            <div className="flex items-center justify-between mb-md border-b border-outline-variant pb-sm">
              <div className="flex items-center gap-sm">
                <span className="material-symbols-outlined text-secondary">account_balance</span>
                <h2 className="font-headline-md text-headline-md text-primary">Tax Automation</h2>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={taxEnabled}
                  onChange={(e) => setTaxEnabled(e.target.checked)}
                  className="sr-only peer" 
                />
                <div className="w-11 h-6 bg-surface-variant peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-secondary"></div>
              </label>
            </div>
            <div className="space-y-sm">
              <p className="font-body-sm text-body-sm text-on-surface-variant">Automatically calculate and collect sales tax, VAT, and GST based on customer location.</p>
            </div>
          </section>
        </div>

        {/* Live Preview Panel (Sticky) */}
        <div className="lg:col-span-5 sticky top-24">
          <section className="bg-primary-container text-on-primary-container rounded-xl p-md shadow-lg border border-on-primary-fixed-variant overflow-hidden relative">
            <div className="flex items-center gap-sm mb-md pb-sm border-b border-on-primary-fixed-variant/30 relative z-10">
              <span className="material-symbols-outlined text-secondary-fixed">visibility</span>
              <h2 className="font-headline-md text-headline-md text-on-primary">Invoice Preview</h2>
            </div>
            
            <div className="bg-surface-container-lowest rounded-lg p-md shadow-inner relative z-10 text-on-surface">
              <div className="border-t border-b border-outline-variant py-sm mb-md">
                <div className="flex justify-between font-label-md text-label-md text-on-surface-variant mb-xs">
                  <span>Description</span>
                  <span>Amount</span>
                </div>
                <div className="flex justify-between font-body-sm text-body-sm text-primary mb-xs">
                  <span>{planName || 'Plan Name'} (1x)</span>
                  <span className="font-code-sm text-code-sm">${parsedPrice.toFixed(2)}</span>
                </div>
              </div>
              
              <div className="space-y-xs text-right">
                <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                  <span>Subtotal</span>
                  <span className="font-code-sm text-code-sm">${parsedPrice.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                  <span>Tax (Auto)</span>
                  <span className="font-code-sm text-code-sm">${taxAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-headline-md text-headline-md text-primary mt-sm pt-sm border-t border-outline-variant">
                  <span>Total</span>
                  <span className="font-code-sm text-code-sm">${totalAmount.toFixed(2)}</span>
                </div>
              </div>
            </div>
          </section>

          <div className="mt-xl flex justify-end gap-md">
            <button className="px-lg py-sm border border-outline-variant text-primary rounded-lg font-label-md text-label-md hover:bg-surface-variant transition-colors bg-surface-container-lowest">
              Cancel
            </button>
            <button 
              onClick={handleSaveConfiguration}
              disabled={isLoading}
              className="px-lg py-sm bg-secondary text-on-primary rounded-lg font-label-md text-label-md hover:bg-secondary-container transition-colors shadow-sm disabled:opacity-50"
            >
              {isLoading ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </div>
      </div>

      <div className="mt-xl border-t border-outline-variant pt-lg">
        <h2 className="font-headline-md text-headline-md text-primary mb-md">Active Subscriptions</h2>
        {subscriptions.length === 0 ? (
          <p className="text-on-surface-variant text-body-md font-body-md">No subscriptions created yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-lowest text-left">
                  <th className="p-sm font-label-md text-label-md text-on-surface-variant uppercase">Plan Name</th>
                  <th className="p-sm font-label-md text-label-md text-on-surface-variant uppercase">Amount</th>
                  <th className="p-sm font-label-md text-label-md text-on-surface-variant uppercase">Interval</th>
                  <th className="p-sm font-label-md text-label-md text-on-surface-variant uppercase">Status</th>
                  <th className="p-sm font-label-md text-label-md text-on-surface-variant uppercase">Actions</th>
                </tr>
              </thead>
              <tbody>
                {subscriptions.map(sub => (
                  <tr key={sub.id} className="border-b border-outline-variant hover:bg-surface-container-lowest transition-colors">
                    <td className="p-sm font-body-sm text-body-sm text-on-surface">{sub.plan_name}</td>
                    <td className="p-sm font-code-sm text-code-sm text-primary">${(sub.amount / 100).toFixed(2)}</td>
                    <td className="p-sm font-body-sm text-body-sm text-on-surface capitalize">{sub.interval}</td>
                    <td className="p-sm">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${sub.status === 'ACTIVE' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                        {sub.status}
                      </span>
                    </td>
                    <td className="p-sm">
                      {sub.status === 'ACTIVE' && (
                        <button 
                          onClick={() => handleCancelSubscription(sub.id)}
                          className="text-error hover:underline font-label-md text-label-md"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
