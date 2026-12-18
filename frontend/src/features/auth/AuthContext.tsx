import * as React from 'react';
import { configureApiAuth } from '@/services/apiClient';
import {
  fetchMe,
  loginUser,
  logoutAllSessions,
  logoutUser,
  refreshSession,
  registerUser,
} from '@/services/auth.service';
import type { BusinessMembership, MeResponse } from '@/types/auth.types';

interface AuthContextValue {
  user: MeResponse | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  activeBusinessId: string | null;
  activeMembership: BusinessMembership | null;
  activeBranchId: string | 'ALL';
  setActiveBusinessId: (businessId: string) => void;
  setActiveBranchId: (branchId: string | 'ALL') => void;
  hasPermission: (code: string) => boolean;
  login: (input: { email: string; password: string }) => Promise<MeResponse>;
  register: (input: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
  }) => Promise<MeResponse>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refreshProfile: () => Promise<MeResponse>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);
const ACTIVE_BIZ_KEY = 'everwise_active_business_id';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<MeResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const accessTokenRef = React.useRef<string | null>(null);
  const [activeBusinessId, setActiveBusinessIdState] = React.useState<string | null>(() =>
    localStorage.getItem(ACTIVE_BIZ_KEY),
  );
  const [activeBranchId, setActiveBranchId] = React.useState<string | 'ALL'>('ALL');
  const activeBusinessIdRef = React.useRef<string | null>(activeBusinessId);

  const setActiveBusinessId = React.useCallback((businessId: string) => {
    activeBusinessIdRef.current = businessId;
    setActiveBusinessIdState(businessId);
    localStorage.setItem(ACTIVE_BIZ_KEY, businessId);
    setActiveBranchId('ALL');
  }, []);

  const syncActiveBusiness = React.useCallback(
    (me: MeResponse) => {
      if (me.businesses.length === 0) {
        activeBusinessIdRef.current = null;
        setActiveBusinessIdState(null);
        localStorage.removeItem(ACTIVE_BIZ_KEY);
        return;
      }
      const saved = activeBusinessIdRef.current;
      const valid = me.businesses.find((b) => b.business.id === saved);
      const chosen = valid ?? me.businesses[0];
      activeBusinessIdRef.current = chosen.business.id;
      setActiveBusinessIdState(chosen.business.id);
      localStorage.setItem(ACTIVE_BIZ_KEY, chosen.business.id);
      if (!chosen.allBranches && chosen.allowedBranchIds.length > 0) {
        setActiveBranchId(chosen.allowedBranchIds[0]);
      } else {
        setActiveBranchId('ALL');
      }
    },
    [],
  );

  React.useEffect(() => {
    configureApiAuth({
      getAccessToken: () => accessTokenRef.current,
      getBusinessId: () => activeBusinessIdRef.current,
      onRefreshToken: async () => {
        try {
          const data = await refreshSession();
          accessTokenRef.current = data.accessToken;
          return data.accessToken;
        } catch {
          accessTokenRef.current = null;
          setUser(null);
          return null;
        }
      },
    });
  }, []);

  React.useEffect(() => {
    let mounted = true;
    async function bootSession() {
      try {
        const refreshed = await refreshSession();
        accessTokenRef.current = refreshed.accessToken;
        const me = await fetchMe();
        if (mounted) {
          setUser(me);
          syncActiveBusiness(me);
        }
      } catch {
        accessTokenRef.current = null;
        if (mounted) setUser(null);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }
    void bootSession();
    return () => {
      mounted = false;
    };
  }, [syncActiveBusiness]);

  const refreshProfile = React.useCallback(async (): Promise<MeResponse> => {
    const me = await fetchMe();
    setUser(me);
    syncActiveBusiness(me);
    return me;
  }, [syncActiveBusiness]);

  const login = React.useCallback(
    async (input: { email: string; password: string }) => {
      const auth = await loginUser(input);
      accessTokenRef.current = auth.accessToken;
      return refreshProfile();
    },
    [refreshProfile],
  );

  const register = React.useCallback(
    async (input: { fullName: string; email: string; phone?: string; password: string }) => {
      const auth = await registerUser(input);
      accessTokenRef.current = auth.accessToken;
      return refreshProfile();
    },
    [refreshProfile],
  );

  const logout = React.useCallback(async () => {
    try {
      await logoutUser();
    } finally {
      accessTokenRef.current = null;
      activeBusinessIdRef.current = null;
      localStorage.removeItem(ACTIVE_BIZ_KEY);
      setActiveBusinessIdState(null);
      setUser(null);
    }
  }, []);

  const logoutAll = React.useCallback(async () => {
    try {
      await logoutAllSessions();
    } finally {
      accessTokenRef.current = null;
      activeBusinessIdRef.current = null;
      localStorage.removeItem(ACTIVE_BIZ_KEY);
      setActiveBusinessIdState(null);
      setUser(null);
    }
  }, []);

  const activeMembership = React.useMemo(() => {
    if (!user || !activeBusinessId) return null;
    return user.businesses.find((b) => b.business.id === activeBusinessId) ?? null;
  }, [user, activeBusinessId]);

  const hasPermission = React.useCallback(
    (code: string) => {
      if (!activeMembership) return false;
      return activeMembership.permissions.includes(code);
    },
    [activeMembership],
  );

  const value: AuthContextValue = {
    user,
    isLoading,
    isAuthenticated: Boolean(user),
    activeBusinessId,
    activeMembership,
    activeBranchId,
    setActiveBusinessId,
    setActiveBranchId,
    hasPermission,
    login,
    register,
    logout,
    logoutAll,
    refreshProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
