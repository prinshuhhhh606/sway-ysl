import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { authApi, type LoginPayload, type RegisterPayload } from '../api/auth.api';
import {
  broadcastAuthState,
  refreshAuthSession,
  setAccessToken,
  type AuthBroadcastMessage,
} from '../api/axiosInstance';
import type { User } from '../types/auth.types';
import type { ActivePanel } from '../types/auth.types';

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (payload: LoginPayload) => Promise<User>;
  register: (payload: RegisterPayload) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  switchRole: (activeRole: 'BUYER' | 'SELLER') => Promise<User>;
  activePanel: ActivePanel;
  setUser: (user: User | null) => void;
  setSession: (user: User, accessToken: string) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const activePanel = user?.activePanel || 'CUSTOMER';

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const session = await refreshAuthSession({ emitExpiredEvent: false });
        if (!active) return;
        if (!session) {
          setAccessToken(null);
          setUser(null);
          return;
        }
        setAccessToken(session.accessToken);
        setUser(session.user);
      } catch {
        if (!active) return;
        setAccessToken(null);
        setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    }
    restoreSession();
    const onSessionExpired = () => {
      if (active) {
        setAccessToken(null);
        setUser(null);
      }
    };
    const panelChannel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('swayysl-auth-panel')
        : null;
    if (panelChannel) {
      panelChannel.onmessage = (event: MessageEvent<AuthBroadcastMessage>) => {
        if (!active || !event.data) return;
        if (event.data.type === 'logout') {
          setAccessToken(null);
          setUser(null);
          return;
        }
        if (
          (event.data.type === 'session-updated' || event.data.type === 'panel-changed') &&
          event.data.user
        ) {
          if (event.data.accessToken) {
            setAccessToken(event.data.accessToken);
          }
          setUser(event.data.user);
        }
      };
    }
    window.addEventListener('swayysl:session-expired', onSessionExpired);
    return () => {
      active = false;
      panelChannel?.close();
      window.removeEventListener('swayysl:session-expired', onSessionExpired);
    };
  }, []);

  async function login(payload: LoginPayload) {
    const res = await authApi.login(payload);
    setAccessToken(res.data.data.accessToken);
    setUser(res.data.data.user);
    broadcastAuthState({
      type: 'session-updated',
      user: res.data.data.user,
      accessToken: res.data.data.accessToken,
    });
    return res.data.data.user;
  }

  async function register(payload: RegisterPayload) {
    const res = await authApi.register(payload);
    setAccessToken(res.data.data.accessToken);
    setUser(res.data.data.user);
    broadcastAuthState({
      type: 'session-updated',
      user: res.data.data.user,
      accessToken: res.data.data.accessToken,
    });
    return res.data.data.user;
  }

  async function logout() {
    try {
      await authApi.logout();
    } finally {
      setAccessToken(null);
      setUser(null);
      broadcastAuthState({ type: 'logout' });
    }
  }

  async function refreshUser() {
    const res = await authApi.me();
    setUser(res.data.data.user);
  }

  async function switchRole(activeRole: 'BUYER' | 'SELLER') {
    const res = await authApi.switchActiveRole(activeRole);
    setAccessToken(res.data.data.accessToken);
    setUser(res.data.data.user);
    broadcastAuthState({
      type: 'panel-changed',
      user: res.data.data.user,
      accessToken: res.data.data.accessToken,
    });
    return res.data.data.user;
  }

  function setSession(nextUser: User, accessToken: string) {
    setAccessToken(accessToken);
    setUser(nextUser);
    broadcastAuthState({
      type: 'panel-changed',
      user: nextUser,
      accessToken,
    });
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        login,
        register,
        logout,
        refreshUser,
        switchRole,
        activePanel,
        setUser,
        setSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
