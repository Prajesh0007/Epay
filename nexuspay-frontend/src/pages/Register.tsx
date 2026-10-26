import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Navigate, Link } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { api } from '../utils/api';

export function Register() {
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const { login, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [isLoadingSubmit, setIsLoadingSubmit] = useState(false);

  if (isLoading) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (email && password && businessName) {
      setIsLoadingSubmit(true);
      try {
        const payload: any = { business_name: businessName, email, password };
        if (webhookUrl) payload.webhook_url = webhookUrl;

        const response = await api.post<{ token: string; merchant: any }>('/merchants/signup', payload);
        login(response.token, response.merchant);
        navigate('/dashboard');
        addToast('Registration successful! Please safely store your API secret from the Security page.', 'info');
      } catch (error: any) {
        addToast(error.message || 'Registration failed', 'error');
      } finally {
        setIsLoadingSubmit(false);
      }
    }
  };

  return (
    <div className="min-h-[calc(100vh-64px)] flex items-center justify-center bg-background p-margin-mobile">
      <div className="w-full max-w-md bg-surface-container-lowest p-xl rounded-xl border border-outline-variant shadow-[0px_4px_24px_rgba(15,23,42,0.08)]">
        <div className="text-center mb-lg">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-secondary-container text-on-secondary-container mb-md">
            <span className="material-symbols-outlined text-[24px]">person_add</span>
          </div>
          <h1 className="font-headline-md text-headline-md text-primary tracking-tight">Create an Account</h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-xs">Join NexusPay and start processing payments</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-md">
          <div>
            <label className="block font-label-md text-label-md text-primary mb-xs" htmlFor="businessName">Business Name</label>
            <input 
              id="businessName"
              type="text" 
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none transition-colors"
              placeholder="Acme Corp"
              required
            />
          </div>
          <div>
            <label className="block font-label-md text-label-md text-primary mb-xs" htmlFor="email">Email Address</label>
            <input 
              id="email"
              type="email" 
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none transition-colors"
              placeholder="you@company.com"
              required
            />
          </div>
          <div>
            <label className="block font-label-md text-label-md text-primary mb-xs" htmlFor="password">Password</label>
            <input 
              id="password"
              type="password" 
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none transition-colors"
              placeholder="••••••••"
              minLength={8}
              required
            />
          </div>
          <div>
            <label className="block font-label-md text-label-md text-primary mb-xs" htmlFor="webhookUrl">Webhook URL (Optional)</label>
            <input 
              id="webhookUrl"
              type="url" 
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              className="w-full px-sm py-xs border border-outline-variant rounded font-body-sm text-body-sm focus:border-secondary focus:ring-1 focus:ring-secondary outline-none transition-colors"
              placeholder="https://yourdomain.com/webhooks"
            />
          </div>
          
          <button 
            type="submit"
            disabled={isLoadingSubmit}
            className="w-full py-sm bg-primary text-on-primary rounded font-label-md text-label-md hover:bg-primary-container hover:text-on-primary-container transition-colors shadow-sm disabled:opacity-50 mt-md"
          >
            {isLoadingSubmit ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>
        
        <div className="mt-lg pt-lg border-t border-outline-variant text-center">
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Already have an account? <Link to="/login" className="text-secondary font-label-md hover:underline">Sign In</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
