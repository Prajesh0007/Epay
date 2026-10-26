import { createContext, useContext, useState, useEffect } from 'react';
import type { ReactNode } from 'react';
import { useToast } from './ToastContext';
import { api } from '../utils/api';

export interface Merchant {
  id: string;
  business_name: string;
  email: string;
  api_key: string;
  status: string;
}

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  merchant: Merchant | null;
  login: (token: string, merchant: Merchant) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const { addToast } = useToast();

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('nexus_auth_token');
      if (token) {
        try {
          // Fetch current user info
          const data = await api.get<Merchant>('/merchants/me');
          setMerchant(data);
          setIsAuthenticated(true);
        } catch (error) {
          console.error('Failed to restore session:', error);
          localStorage.removeItem('nexus_auth_token');
        }
      }
      setIsLoading(false);
    };

    initAuth();
  }, []);

  const login = (token: string, newMerchant: Merchant) => {
    localStorage.setItem('nexus_auth_token', token);
    setMerchant(newMerchant);
    setIsAuthenticated(true);
    addToast('Successfully logged in!', 'success');
  };

  const logout = () => {
    localStorage.removeItem('nexus_auth_token');
    setMerchant(null);
    setIsAuthenticated(false);
    addToast('Successfully logged out.', 'info');
  };

  return (
    <AuthContext.Provider value={{ isAuthenticated, isLoading, merchant, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
