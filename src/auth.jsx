import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api';

const AuthContext = createContext(null);

export const ROLE_LABELS = {
  ADMINISTRATOR: { en: 'Administrator', si: 'පරිපාලක' },
  SERVICE_ADVISOR: { en: 'Service Advisor', si: 'සේවා උපදේශක' },
  TECHNICIAN: { en: 'Technician', si: 'තාක්ෂණික ශිල්පී' },
};

const technicianPaths = new Set(['/dashboard', '/job-cards', '/repair-services', '/inspections', '/stock', '/suppliers']);

export function canAccessPath(user, path) {
  if (!user) return false;
  if (path === '/change-password') return true;
  if (path === '/staff-accounts') return user.role === 'ADMINISTRATOR';
  if (user.role === 'TECHNICIAN') return technicianPaths.has(path);
  return true;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    try {
      const data = await api('/auth/session');
      setUser(data.user);
      return data.user;
    } catch (error) {
      if (error.status !== 401) throw error;
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh().catch(() => setLoading(false));
    const authRequired = () => setUser(null);
    window.addEventListener('km-auth-required', authRequired);
    return () => window.removeEventListener('km-auth-required', authRequired);
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    login: async (email, password) => {
      const data = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      setUser(data.user);
      return data.user;
    },
    logout: async () => {
      try { await api('/auth/logout', { method: 'POST' }); }
      finally { setUser(null); }
    },
    changePassword: async (currentPassword, newPassword) => {
      const data = await api('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
      });
      setUser(data.user);
      return data.user;
    },
    refresh,
  }), [user, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
