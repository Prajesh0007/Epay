import { useState, useEffect } from 'react';

import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useToast } from '../context/ToastContext';

function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export function DeveloperPortal() {
  const [activeSection, setActiveSection] = useState('auth-types');
  const { addToast } = useToast();

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    addToast('Copied to clipboard!', 'success');
  };


  useEffect(() => {
    const handleScroll = () => {
      const sections = ['auth-types', 'bearer-tokens', 'webhooks'];
      for (const section of sections) {
        const el = document.getElementById(section);
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.top >= 0 && rect.top <= 200) {
            setActiveSection(section);
            break;
          }
        }
      }
    };
    
    // Add scroll listener to the main scroll area. 
    // Since DashboardLayout uses a fixed sidebar and scrolling main, we might need to attach to main or window depending on layout.
    // DashboardLayout has: main overflow-y-auto. 
    const mainArea = document.querySelector('main');
    if (mainArea) {
      mainArea.addEventListener('scroll', handleScroll);
    }
    
    return () => {
      if (mainArea) {
        mainArea.removeEventListener('scroll', handleScroll);
      }
    };
  }, []);

  const scrollToSection = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
      setActiveSection(id);
    }
  };

  return (
    <div className="flex-grow flex flex-col md:flex-row bg-background text-on-background relative w-full overflow-hidden">
      {/* Documentation Column */}
      <article className="flex-grow p-xl max-w-4xl overflow-y-auto">
        <div className="mb-12">
          <nav className="flex items-center gap-2 text-label-md font-label-md text-on-surface-variant mb-4">
            <span>Docs</span>
            <span className="material-symbols-outlined text-sm">chevron_right</span>
            <span className="text-secondary">API Authentication</span>
          </nav>
          <h1 className="font-headline-lg text-headline-lg text-primary mb-6">API Authentication</h1>
          <p className="text-body-lg text-on-surface-variant leading-relaxed">
            NexusPay uses API keys to authenticate requests. You can view and manage your API keys in the NexusPay Dashboard. Your API keys carry many privileges, so be sure to keep them secure! Do not share your secret API keys in publicly accessible areas such as GitHub, client-side code, and so forth.
          </p>
        </div>

        <section className="mb-16 scroll-mt-24" id="auth-types">
          <h2 className="font-headline-md text-headline-md text-primary mb-4">Authentication Types</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-lg bg-surface-container-low border border-outline-variant rounded-xl">
              <h3 className="font-bold mb-2">Publishable Keys</h3>
              <p className="text-body-sm text-on-surface-variant">Used for client-side authentication. Safe for mobile apps and web frontends.</p>
            </div>
            <div className="p-lg bg-surface-container-low border border-outline-variant rounded-xl">
              <h3 className="font-bold mb-2">Secret Keys</h3>
              <p className="text-body-sm text-on-surface-variant">Used for server-side authentication. Grants full access to your account data.</p>
            </div>
          </div>
        </section>

        <section className="mb-16 scroll-mt-24" id="bearer-tokens">
          <h2 className="font-headline-md text-headline-md text-primary mb-4">Bearer Token Implementation</h2>
          <p className="text-body-md text-on-surface-variant mb-6 leading-relaxed">
            All API requests must be made over HTTPS. Calls made over plain HTTP will fail. API requests without authentication will also fail. To authenticate, include your API key in the <code className="font-code-sm text-secondary bg-surface-container px-2 rounded">Authorization</code> header.
          </p>
            <div className="rounded-xl overflow-hidden bg-primary-container">
              <div className="flex items-center justify-between px-md py-2 bg-on-surface-variant/20 border-b border-white/5">
                <span className="text-label-md font-code-sm text-white/60">cURL Request</span>
                <button onClick={() => handleCopy('curl https://api.nexuspay.com/v1/charges...')} className="text-white/60 hover:text-white transition-colors"><span className="material-symbols-outlined text-[18px]">content_copy</span></button>
              </div>
              <pre className="p-lg font-code-sm text-code-sm text-white overflow-x-auto"><code>{`curl https://api.nexuspay.com/v1/charges \\
    -u sk_test_51MzS2uL9Y7e2VpM...: \\
    -d amount=2000 \\
    -d currency=usd \\
    -d source=tok_visa \\
    -d description="Standard Plan Subscription"`}</code></pre>
            </div>
        </section>

        <hr className="border-outline-variant my-16"/>

        <section className="mb-16 scroll-mt-24" id="webhooks">
          <div className="flex items-center gap-4 mb-4">
            <span className="material-symbols-outlined text-secondary text-3xl">webhook</span>
            <h2 className="font-headline-lg text-headline-lg text-primary">Webhooks</h2>
          </div>
          <p className="text-body-md text-on-surface-variant mb-8 leading-relaxed">
            Webhooks allow NexusPay to push real-time notifications to your application. When an event happens in your NexusPay account, we create an Event object. This object contains all the relevant information about what happened, including the type of event and the data associated with that event.
          </p>

          <div className="space-y-6">
            <div className="flex gap-6 items-start">
              <div className="flex-shrink-0 w-8 h-8 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center font-bold">1</div>
              <div>
                <h4 className="font-bold mb-1">Create an Endpoint</h4>
                <p className="text-body-sm text-on-surface-variant">Identify the URL on your server where you want to receive webhook payloads.</p>
              </div>
            </div>
            <div className="flex gap-6 items-start">
              <div className="flex-shrink-0 w-8 h-8 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center font-bold">2</div>
              <div>
                <h4 className="font-bold mb-1">Handle the Request</h4>
                <p className="text-body-sm text-on-surface-variant">Your endpoint must be prepared to receive POST requests with a JSON payload.</p>
              </div>
            </div>
          </div>

          <div className="mt-8 rounded-xl overflow-hidden bg-primary-container">
            <div className="flex items-center justify-between px-md py-2 bg-on-surface-variant/20 border-b border-white/5">
              <span className="text-label-md font-code-sm text-white/60">Node.js Webhook Handler</span>
              <button onClick={() => handleCopy('const express = require("express");...')} className="text-white/60 hover:text-white transition-colors"><span className="material-symbols-outlined text-[18px]">content_copy</span></button>
            </div>
            <pre className="p-lg font-code-sm text-code-sm text-white overflow-x-auto"><code>{`const express = require('express');
const app = express();

app.post('/webhook', express.raw({type: 'application/json'}), (request, response) => {
  const event = request.body;

  // Handle the event
  switch (event.type) {
    case 'payment_intent.succeeded':
      const paymentIntent = event.data.object;
      console.log('PaymentIntent was successful!');
      break;
    default:
      console.log(\`Unhandled event type \${event.type}\`);
  }

  response.json({received: true});
});`}</code></pre>
          </div>
        </section>
      </article>

      {/* Right Sidebar: Table of Contents */}
      <aside className="w-64 flex-shrink-0 p-xl hidden lg:block sticky top-0 self-start">
        <p className="text-label-md font-label-md text-on-surface-variant uppercase tracking-widest mb-6">On this page</p>
        <nav className="space-y-4 text-body-sm font-medium border-l border-outline-variant">
          <a 
            className={cn("block pl-4 py-1 border-l-2 transition-all", activeSection === 'auth-types' ? "text-secondary border-secondary font-bold" : "text-on-surface-variant hover:text-secondary border-transparent hover:border-secondary")} 
            href="#auth-types" 
            onClick={(e) => scrollToSection(e, 'auth-types')}
          >
            Authentication Types
          </a>
          <a 
            className={cn("block pl-4 py-1 border-l-2 transition-all", activeSection === 'bearer-tokens' ? "text-secondary border-secondary font-bold" : "text-on-surface-variant hover:text-secondary border-transparent hover:border-secondary")} 
            href="#bearer-tokens" 
            onClick={(e) => scrollToSection(e, 'bearer-tokens')}
          >
            Bearer Tokens
          </a>
          <a 
            className={cn("block pl-4 py-1 border-l-2 transition-all", activeSection === 'webhooks' ? "text-secondary border-secondary font-bold" : "text-on-surface-variant hover:text-secondary border-transparent hover:border-secondary")} 
            href="#webhooks" 
            onClick={(e) => scrollToSection(e, 'webhooks')}
          >
            Webhooks Overview
          </a>
        </nav>
        
        <div className="mt-12 p-lg bg-surface-container-high rounded-xl border border-outline-variant">
          <span className="material-symbols-outlined text-secondary mb-2">lightbulb</span>
          <h5 className="text-label-md font-bold text-primary mb-2">Need help?</h5>
          <p className="text-[12px] text-on-surface-variant leading-tight mb-4">Our developer advocates are available 24/7 for technical integration support.</p>
          <a onClick={(e) => { e.preventDefault(); addToast('Opening Support Portal...', 'info'); }} className="text-secondary font-bold text-label-md hover:underline flex items-center gap-1" href="#">Contact Support <span className="material-symbols-outlined text-[14px]">arrow_forward</span></a>
        </div>
      </aside>
    </div>
  );
}
