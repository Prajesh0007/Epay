import { useState } from 'react';

import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';

function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export function SecurityCompliance() {
  const [ipEnforce, setIpEnforce] = useState(true);
  const [isLiveData, setIsLiveData] = useState(true);
  const { addToast } = useToast();
  
  const { merchant, login } = useAuth();
  
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const handleGenerateKey = async () => {
    if (!confirm('Are you sure you want to regenerate your API credentials? Your old credentials will stop working immediately.')) return;
    
    setIsRegenerating(true);
    try {
      const { api } = await import('../utils/api');
      const response = await api.post<{ api_key: string; api_secret: string; message: string }>('/merchants/api-key/regenerate');
      
      // Update local storage token isn't strictly necessary for regeneration, but we should update the merchant object
      if (merchant) {
        const updatedMerchant = { ...merchant, api_key: response.api_key };
        login(localStorage.getItem('nexus_auth_token') || '', updatedMerchant);
      }
      
      setNewSecret(response.api_secret);
      addToast(response.message, 'success');
    } catch (error: any) {
      addToast(error.message || 'Failed to regenerate keys', 'error');
    } finally {
      setIsRegenerating(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    addToast('Copied to clipboard!', 'info');
  };

  return (
    <div className="flex-grow md:ml-0 flex flex-col relative w-full overflow-hidden">
      {/* Top Status Banner */}
      <div className="w-full bg-on-tertiary-container text-white py-2 px-margin-desktop flex items-center justify-center gap-4 text-label-md font-label-md">
        <span className="flex h-2 w-2 relative">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-tertiary-fixed opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-tertiary-fixed"></span>
        </span>
        <span className="tracking-wide text-[10px] sm:text-xs">ALL SYSTEMS OPERATIONAL: API UPTIME 99.99% IN LAST 24H</span>
        <a className="underline opacity-80 hover:opacity-100 transition-opacity ml-4 hidden sm:inline" href="#" onClick={(e) => { e.preventDefault(); addToast('Status page is currently unavailable.', 'info'); }}>View Status Page</a>
      </div>

      {/* Page Content */}
      <div className="flex-grow px-margin-mobile md:px-margin-desktop py-lg max-w-max-width mx-auto w-full">
        <div className="mb-lg flex flex-col md:flex-row md:justify-between md:items-end gap-md">
          <div>
            <h2 className="font-display-lg text-display-lg text-primary tracking-tight">Security & Compliance</h2>
            <p className="font-body-lg text-body-lg text-on-surface-variant mt-xs">Manage API keys, webhooks, and view your infrastructure security posture.</p>
          </div>
          <div className="flex items-center space-x-sm bg-surface-container-low p-xs rounded-lg border border-outline-variant w-fit">
            <button 
              onClick={() => setIsLiveData(true)}
              className={cn(
                "px-md py-xs rounded font-label-md text-label-md transition-colors shadow-sm",
                isLiveData ? "bg-surface-container-lowest border border-outline-variant text-primary" : "text-on-surface-variant hover:bg-surface-variant border border-transparent"
              )}>Live Data</button>
            <button 
              onClick={() => setIsLiveData(false)}
              className={cn(
                "px-md py-xs rounded font-label-md text-label-md transition-colors shadow-sm",
                !isLiveData ? "bg-surface-container-lowest border border-outline-variant text-primary" : "text-on-surface-variant hover:bg-surface-variant border border-transparent"
              )}>Test Data</button>
          </div>
        </div>

        {/* Bento Grid Layout */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-lg">
          {/* API Keys Card (Spans 8 columns) */}
          <div className="col-span-1 md:col-span-8 bg-surface-container-lowest rounded-xl border border-outline-variant p-md shadow-sm">
            <div className="flex justify-between items-center mb-md border-b border-outline-variant pb-xs">
              <h3 className="font-headline-md text-headline-md text-primary flex items-center gap-2"><span className="material-symbols-outlined text-secondary">vpn_key</span> API Keys</h3>
              <button disabled={isRegenerating} onClick={handleGenerateKey} className="bg-secondary text-on-secondary font-label-md text-label-md px-sm py-xs rounded hover:opacity-90 transition-opacity flex items-center gap-1 disabled:opacity-50">
                <span className="material-symbols-outlined text-sm">
                  {isRegenerating ? 'hourglass_empty' : 'add'}
                </span> 
                {isRegenerating ? 'Generating...' : 'Create Key'}
              </button>
            </div>
            <div className="space-y-sm">
              {/* Dynamic Secret Keys */}
              {/* Current API Key */}
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center p-sm rounded-lg hover:bg-surface-container-low transition-colors border border-transparent hover:border-outline-variant">
                <div className="mb-2 md:mb-0">
                  <p className="font-label-md text-label-md text-primary">API Key ID</p>
                  <p className="font-body-sm text-body-sm text-on-surface-variant">Active</p>
                </div>
                <div className="flex items-center space-x-xs w-full md:w-auto">
                  <code className="font-code-sm text-code-sm bg-primary-container text-inverse-on-surface px-sm py-xs rounded flex-grow md:flex-grow-0 min-w-[200px] text-center">
                    {merchant?.api_key || 'key_...'}
                  </code>
                  <button onClick={() => copyToClipboard(merchant?.api_key || '')} className="p-xs text-on-surface-variant hover:text-secondary hover:bg-surface-variant rounded transition-colors" title="Copy">
                    <span className="material-symbols-outlined text-sm">content_copy</span>
                  </button>
                </div>
              </div>

              {newSecret && (
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center p-sm rounded-lg bg-secondary-container text-on-secondary-container mt-4 border border-secondary">
                  <div className="mb-2 md:mb-0">
                    <p className="font-label-md font-bold text-label-md">New API Secret</p>
                    <p className="font-body-sm text-body-sm">Copy this now. You won't be able to see it again!</p>
                  </div>
                  <div className="flex items-center space-x-xs w-full md:w-auto">
                    <code className="font-code-sm text-code-sm bg-surface text-primary px-sm py-xs rounded flex-grow md:flex-grow-0 min-w-[200px] text-center">
                      {newSecret}
                    </code>
                    <button onClick={() => copyToClipboard(newSecret)} className="p-xs hover:text-secondary rounded transition-colors" title="Copy">
                      <span className="material-symbols-outlined text-sm">content_copy</span>
                    </button>
                  </div>
                </div>
              )}
              
              {/* Publishable Key Row (Mock) */}
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center p-sm rounded-lg hover:bg-surface-container-low transition-colors border border-transparent hover:border-outline-variant mt-4">
                <div className="mb-2 md:mb-0">
                  <p className="font-label-md text-label-md text-primary">Publishable Key</p>
                  <p className="font-body-sm text-body-sm text-on-surface-variant">Created on Oct 12, 2023</p>
                </div>
                <div className="flex items-center space-x-xs w-full md:w-auto">
                  <code className="font-code-sm text-code-sm bg-primary-container text-inverse-on-surface px-sm py-xs rounded flex-grow md:flex-grow-0 min-w-[200px] text-center">pk_{isLiveData ? 'live' : 'test'}_8a9b2c3d4e5f6g7h</code>
                  <button onClick={() => copyToClipboard(`pk_${isLiveData ? 'live' : 'test'}_8a9b2c3d4e5f6g7h`)} className="p-xs text-on-surface-variant hover:text-secondary hover:bg-surface-variant rounded transition-colors" title="Copy"><span className="material-symbols-outlined text-sm">content_copy</span></button>
                </div>
              </div>
            </div>
          </div>

          {/* Trust Score & Compliance (Spans 4 columns) */}
          <div className="col-span-1 md:col-span-4 bg-surface-container-low rounded-xl border border-outline-variant p-md relative overflow-hidden flex flex-col justify-between">
            {/* Abstract Background Pattern */}
            <div className="absolute inset-0 opacity-30 z-0 bg-cover bg-center" style={{ backgroundImage: "url('https://lh3.googleusercontent.com/aida-public/AB6AXuBftXRsXP9YvA08hZISc1Nhca_EoKVSNPzV4AJDn6nn2HuPyyutXnWV3Q8nUFIvLMt8pKg1bVZo2S133Np8O1MghuxsUPleKikXQbfx-CoKXMhdy-nlPjINnrp3rU3R3q9F_nFm29vEbQ_7fdqERjpcMeIKGplYoW016tBgT3iCMu_qv4YgVG2iGnREaPP037wEws7mW6wdhGDgMjkBEdZVZfHUP3xc7MJ985x5RJFJDXOla2L0sSJVoBCytRle94qhT8yRys6q8Xg')" }}></div>
            
            <div className="relative z-10">
              <div className="flex justify-between items-start mb-md">
                <h3 className="font-headline-md text-headline-md text-primary flex items-center gap-2"><span className="material-symbols-outlined text-tertiary-container">verified_user</span> Trust Score</h3>
                <span className="bg-tertiary-fixed-dim text-on-tertiary-fixed-variant font-label-md text-label-md px-2 py-1 rounded-full border border-tertiary-fixed">Excellent</span>
              </div>
              <div className="mb-lg">
                <div className="flex items-end gap-2">
                  <span className="font-display-lg text-display-lg text-primary">99.9%</span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant mb-2">Secure Requests</span>
                </div>
                <div className="w-full bg-outline-variant h-1 mt-2 rounded-full overflow-hidden">
                  <div className="bg-tertiary-fixed-dim h-full w-[99.9%]"></div>
                </div>
              </div>
            </div>
            
            <div className="relative z-10 space-y-xs">
              <div className="flex justify-between items-center p-xs bg-surface-container-lowest rounded border border-outline-variant">
                <span className="font-label-md text-label-md text-primary">SOC2 Type II</span>
                <span className="material-symbols-outlined text-tertiary-fixed-dim text-sm" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
              </div>
              <div className="flex justify-between items-center p-xs bg-surface-container-lowest rounded border border-outline-variant">
                <span className="font-label-md text-label-md text-primary">PCI-DSS Level 1</span>
                <span className="material-symbols-outlined text-tertiary-fixed-dim text-sm" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
              </div>
            </div>
          </div>

          {/* Webhooks (Spans 6 columns) */}
          <div className="col-span-1 md:col-span-6 bg-surface-container-lowest rounded-xl border border-outline-variant p-md shadow-sm">
            <div className="flex justify-between items-center mb-md border-b border-outline-variant pb-xs">
              <h3 className="font-headline-md text-headline-md text-primary flex items-center gap-2"><span className="material-symbols-outlined text-secondary">webhook</span> Webhook Endpoints</h3>
              <button className="text-secondary font-label-md text-label-md hover:underline">Add Endpoint</button>
            </div>
            <div className="space-y-sm">
              <div className="p-sm border border-outline-variant rounded-lg">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <code className="font-code-sm text-code-sm text-primary">https://api.yourdomain.com/nexus-hook</code>
                    <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">Listening for: <code>payment.succeeded</code>, <code>payment.failed</code></p>
                  </div>
                  <span className="bg-tertiary-fixed-dim text-on-tertiary-fixed-variant font-label-md text-xs px-2 py-0.5 rounded-full">Active</span>
                </div>
                <div className="flex items-center gap-2 mt-sm pt-sm border-t border-outline-variant">
                  <span className="font-label-md text-label-md text-on-surface-variant">Secret:</span>
                  <code className="font-code-sm text-code-sm bg-primary-container text-inverse-on-surface px-2 py-0.5 rounded text-xs flex-grow text-center">whsec_••••••••••••••••882a</code>
                  <button className="text-on-surface-variant hover:text-secondary transition-colors" title="Rotate Secret"><span className="material-symbols-outlined text-sm">autorenew</span></button>
                </div>
              </div>
            </div>
          </div>

          {/* IP Whitelisting (Spans 6 columns) */}
          <div className="col-span-1 md:col-span-6 bg-surface-container-lowest rounded-xl border border-outline-variant p-md shadow-sm">
            <div className="flex justify-between items-center mb-md border-b border-outline-variant pb-xs">
              <h3 className="font-headline-md text-headline-md text-primary flex items-center gap-2"><span className="material-symbols-outlined text-secondary">lan</span> IP Whitelisting</h3>
              <div className="flex items-center gap-2">
                <span className="font-label-md text-label-md text-on-surface-variant">Enforce</span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input 
                    type="checkbox" 
                    checked={ipEnforce}
                    onChange={(e) => setIpEnforce(e.target.checked)}
                    className="sr-only peer" 
                  />
                  <div className="w-9 h-5 bg-outline-variant peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-outline-variant after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-secondary"></div>
                </label>
              </div>
            </div>
            
            <div className="flex gap-2 mb-md">
              <input className="flex-grow border border-outline-variant rounded px-sm py-xs font-code-sm text-code-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none" placeholder="e.g. 192.168.1.1/24" type="text" />
              <button className="bg-surface-container-high text-primary border border-outline-variant px-sm py-xs rounded font-label-md text-label-md hover:bg-surface-variant transition-colors">Add Rule</button>
            </div>
            
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant text-on-surface-variant font-label-md text-xs uppercase tracking-wider">
                  <th className="pb-2 font-medium">IP Range</th>
                  <th className="pb-2 font-medium">Description</th>
                  <th className="pb-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="font-code-sm text-code-sm">
                <tr className="border-b border-outline-variant hover:bg-surface-container-low transition-colors">
                  <td className="py-2 text-primary">203.0.113.0/24</td>
                  <td className="py-2 font-body-sm text-body-sm text-on-surface-variant">Production Office</td>
                  <td className="py-2 text-right"><button className="text-error hover:underline font-label-md text-xs">Remove</button></td>
                </tr>
                <tr className="hover:bg-surface-container-low transition-colors">
                  <td className="py-2 text-primary">198.51.100.14</td>
                  <td className="py-2 font-body-sm text-body-sm text-on-surface-variant">CI/CD Runner</td>
                  <td className="py-2 text-right"><button className="text-error hover:underline font-label-md text-xs">Remove</button></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
