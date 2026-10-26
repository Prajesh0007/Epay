import { useEffect } from 'react';

import { useNavigate } from 'react-router-dom';

export function PaymentsAtScale() {
  const navigate = useNavigate();

  useEffect(() => {
    const observerOptions = { threshold: 0.1 };
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('opacity-100', 'translate-y-0');
          entry.target.classList.remove('opacity-0', 'translate-y-8');
        }
      });
    }, observerOptions);

    document.querySelectorAll('.bento-item').forEach(card => {
      observer.observe(card);
    });

    return () => observer.disconnect();
  }, []);

  return (
    <>
      {/* Hero Section */}
      <section className="relative overflow-hidden bg-surface-container-low py-32 px-margin-mobile md:px-margin-desktop">
        <div className="relative z-10 max-w-max-width mx-auto flex flex-col items-center text-center">
          <div className="inline-flex items-center gap-xs px-md py-1 bg-secondary-container text-on-secondary-container rounded-full mb-lg animate-pulse">
            <span className="material-symbols-outlined text-[18px]">verified_user</span>
            <span className="font-label-md text-label-md">SOC2 Type II Certified</span>
          </div>
          <h1 className="font-display-lg text-display-lg text-on-background max-w-4xl tracking-tight mb-md">
            Billion-transaction scale <br className="hidden md:block"/>
            <span className="text-secondary">for the modern enterprise.</span>
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant max-w-2xl mb-xl">
            High-volume payment infrastructure engineered for reliability. Secure load balancing, multi-region failover, and millisecond latency for the world's most demanding financial flows.
          </p>
          <div className="flex flex-col sm:flex-row gap-md">
            <button onClick={() => navigate('/dashboard')} className="px-xl h-14 bg-primary text-on-primary rounded-xl font-headline-md text-headline-md flex items-center justify-center hover:bg-on-surface-variant transition-all active:scale-95 shadow-lg">
              Get Started
            </button>
            <button onClick={() => navigate('/developer')} className="px-xl h-14 border border-outline text-on-surface font-headline-md text-headline-md flex items-center justify-center hover:bg-surface-variant transition-all rounded-xl">
              View Documentation
            </button>
          </div>
        </div>
      </section>

      {/* KPI / Social Proof */}
      <section className="bg-surface-container-lowest border-y border-outline-variant py-xl">
        <div className="max-w-max-width mx-auto px-margin-desktop grid grid-cols-2 md:grid-cols-4 gap-xl">
          <div className="flex flex-col">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-widest">Uptime</span>
            <span className="font-headline-lg text-headline-lg text-on-surface">99.999%</span>
          </div>
          <div className="flex flex-col">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-widest">TPS Peak</span>
            <span className="font-headline-lg text-headline-lg text-on-surface">150k+</span>
          </div>
          <div className="flex flex-col">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-widest">Global Regions</span>
            <span className="font-headline-lg text-headline-lg text-on-surface">24</span>
          </div>
          <div className="flex flex-col">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-widest">Fraud Prevention</span>
            <span className="font-headline-lg text-headline-lg text-on-surface">&lt;0.01%</span>
          </div>
        </div>
      </section>

      {/* Features Bento Grid */}
      <section className="py-32 px-margin-mobile md:px-margin-desktop max-w-max-width mx-auto">
        <div className="flex flex-col mb-20 text-left">
          <h2 className="font-headline-lg text-headline-lg text-on-surface mb-xs">Engineered for Reliability</h2>
          <p className="text-on-surface-variant font-body-md text-body-md">Advanced primitives for developer-first financial engineering.</p>
        </div>
        
        <div className="grid grid-cols-12 gap-6">
          {/* Dashboard Preview */}
          <div className="bento-item transition-all duration-700 opacity-0 translate-y-8 col-span-12 lg:col-span-8 glass-card rounded-xl p-lg overflow-hidden flex flex-col border border-outline-variant">
            <div className="flex justify-between items-center mb-xl">
              <div>
                <h3 className="font-headline-md text-headline-md text-on-surface">Real-time Monitoring</h3>
                <p className="font-body-sm text-body-sm text-on-surface-variant">Live transaction analytics across 12 clusters.</p>
              </div>
              <div className="flex gap-sm">
                <span className="px-sm py-xs bg-tertiary-container text-on-tertiary-container rounded-lg font-label-md text-label-md flex items-center gap-xs">
                  <span className="w-2 h-2 rounded-full bg-on-tertiary-container animate-pulse"></span>
                  Healthy
                </span>
              </div>
            </div>
            <div className="flex-grow min-h-[300px] bg-on-primary-fixed rounded-lg p-md">
              <div className="flex flex-col gap-md h-full">
                <div className="flex justify-between items-end border-b border-on-primary-fixed-variant pb-md">
                  <div className="flex gap-base items-end h-32">
                    {[60, 85, 45, 95, 70, 80, 100].map((h, i) => (
                      <div key={i} className="w-8 bg-secondary rounded-t-sm" style={{ height: `${h}%` }}></div>
                    ))}
                  </div>
                  <div className="text-right">
                    <span className="block font-code-sm text-on-primary-fixed-variant text-label-md">LATENCY (P99)</span>
                    <span className="text-on-primary font-headline-md text-headline-md">12.4ms</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-md flex-grow">
                  <div className="bg-primary-container rounded border border-on-primary-fixed-variant p-sm">
                    <span className="text-on-primary-fixed-variant font-label-md block mb-xs">NODE_STATUS</span>
                    <div className="flex gap-xs flex-wrap">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <div key={i} className="w-3 h-3 bg-tertiary-fixed-dim rounded-full"></div>
                      ))}
                      <div className="w-3 h-3 bg-error rounded-full animate-pulse"></div>
                    </div>
                  </div>
                  <div className="bg-primary-container rounded border border-on-primary-fixed-variant p-sm">
                    <span className="text-on-primary-fixed-variant font-label-md block mb-xs">TRAFFIC_SOURCE</span>
                    <span className="text-on-primary font-code-sm">US-EAST-1 (64%)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Global Scale */}
          <div className="bento-item transition-all duration-700 opacity-0 translate-y-8 col-span-12 lg:col-span-4 bg-secondary-container text-on-secondary-container rounded-xl p-lg flex flex-col justify-between relative overflow-hidden border border-outline-variant">
            <div className="relative z-10">
              <h3 className="font-headline-md text-headline-md mb-xs">Global Scale</h3>
              <p className="font-body-sm text-body-sm opacity-90">Native multi-currency support with zero-conversion friction across 180 countries.</p>
            </div>
            <div className="mt-xl relative h-48">
              <img className="w-full h-full object-contain filter brightness-0 invert opacity-40" src="https://lh3.googleusercontent.com/aida-public/AB6AXuB78_dYUSWIYdMhgvJg7onWbSN54i-AkpW8w4O_vAs8E_WwfHuPba7Eo2MqSPaDVedNOfaR0xdZn73xn_kClqNfgGFMOfFclG6JR6ZMQZuqKxvN7MADEJeY9EhDKMxRHrEGCahqzNkKMoCDrT95bGzzAMmuO8ewfZ2sDaamRyRaryfY5WhbdrCXYk4JyMDcRWcXPgQ2OX03NDXWQHHoNvwMCNXioE9hshCByi1IgdTnG2mzJD_0QW9roRn_9leGDiOxPCUlJxRhlKw" alt="World Map" />
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="material-symbols-outlined text-[64px] animate-bounce">public</span>
              </div>
            </div>
          </div>

          {/* API Card */}
          <div className="bento-item transition-all duration-700 opacity-0 translate-y-8 col-span-12 md:col-span-6 glass-card rounded-xl p-lg border-l-4 border-l-secondary border border-outline-variant">
            <div className="flex items-center gap-md mb-md">
              <span className="material-symbols-outlined text-secondary text-[32px]">code</span>
              <h3 className="font-headline-md text-headline-md text-on-surface">Developer First</h3>
            </div>
            <p className="font-body-md text-body-md text-on-surface-variant mb-lg">REST and GraphQL APIs built for maximum throughput. Comprehensive SDKs for Node, Go, Python, and Rust.</p>
            <div className="bg-on-background rounded-lg p-md font-code-sm text-code-sm text-on-primary overflow-x-auto">
              <pre><code>
                <span className="text-tertiary-fixed-dim">const</span> nexus = <span className="text-secondary-fixed-dim">new</span> Nexus(<span className="text-surface-variant">'nx_key_123'</span>);<br/>
                <span className="text-tertiary-fixed-dim">await</span> nexus.transactions.create({'{'}<br/>
                {'  '}amount: <span className="text-secondary-fixed-dim">10000</span>,<br/>
                {'  '}currency: <span className="text-surface-variant">'USD'</span>,<br/>
                {'  '}meta: {'{'} cluster: <span className="text-surface-variant">'shard-01'</span> {'}'}<br/>
                {'}'});
              </code></pre>
            </div>
          </div>

          {/* Security Card */}
          <div className="bento-item transition-all duration-700 opacity-0 translate-y-8 col-span-12 md:col-span-6 glass-card rounded-xl p-lg border border-outline-variant">
            <div className="flex items-center gap-md mb-md">
              <span className="material-symbols-outlined text-secondary text-[32px]">security</span>
              <h3 className="font-headline-md text-headline-md text-on-surface">Security & Compliance</h3>
            </div>
            <div className="grid grid-cols-2 gap-lg">
              <div className="flex flex-col gap-xs">
                <div className="flex items-center gap-xs text-on-surface">
                  <span className="material-symbols-outlined text-secondary">check_circle</span>
                  <span className="font-label-md">PCI-DSS Level 1</span>
                </div>
                <p className="text-body-sm text-on-surface-variant">The highest level of security standard for payments.</p>
              </div>
              <div className="flex flex-col gap-xs">
                <div className="flex items-center gap-xs text-on-surface">
                  <span className="material-symbols-outlined text-secondary">check_circle</span>
                  <span className="font-label-md">GDPR Compliant</span>
                </div>
                <p className="text-body-sm text-on-surface-variant">Strict data sovereignty and privacy controls.</p>
              </div>
              <div className="flex flex-col gap-xs">
                <div className="flex items-center gap-xs text-on-surface">
                  <span className="material-symbols-outlined text-secondary">check_circle</span>
                  <span className="font-label-md">ISO 27001</span>
                </div>
                <p className="text-body-sm text-on-surface-variant">Global standard for information security management.</p>
              </div>
              <div className="flex flex-col gap-xs">
                <div className="flex items-center gap-xs text-on-surface">
                  <span className="material-symbols-outlined text-secondary">check_circle</span>
                  <span className="font-label-md">HSM Storage</span>
                </div>
                <p className="text-body-sm text-on-surface-variant">Hardware-backed encryption for all sensitive keys.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-xl bg-on-background relative overflow-hidden">
        <div className="relative z-10 max-w-max-width mx-auto px-margin-desktop py-32 text-center text-on-primary">
          <h2 className="font-display-lg text-display-lg mb-md">Ready to scale?</h2>
          <p className="font-body-lg text-body-lg text-outline-variant max-w-2xl mx-auto mb-xl">Join the world's leading platforms already using NexusPay to handle their most critical financial operations.</p>
          <div className="flex justify-center gap-md">
            <button onClick={() => navigate('/dashboard')} className="bg-secondary px-xl py-md rounded-xl font-headline-md text-headline-md hover:bg-on-secondary-fixed-variant transition-all">Create Account</button>
            <button className="border border-outline-variant px-xl py-md rounded-xl font-headline-md text-headline-md hover:bg-primary-container transition-all">Talk to Sales</button>
          </div>
        </div>
      </section>
    </>
  );
}
