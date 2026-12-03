import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, getAccessToken, setAccessToken } from '../lib/api';

export interface UserSessionProfile {
  id: number;
  fullName: string;
  email: string;
  mobile: string;
  roles: string[];
  permissions?: string[];
  emailVerified: boolean;
  mobileVerified: boolean;
  mfaEnabled: boolean;
  loyaltyPoints?: number;
  referralCode?: string;
  seller?: {
    id: number;
    shop_name: string;
    slug: string;
    verification_status: string;
    commission_rate: number;
  } | null;
}

interface AuthContextValue {
  user: UserSessionProfile | null;
  loading: boolean;
  cartCount: number;
  wishlistIds: number[];
  compareIds: number[];
  pincode: string;
  setPincode: (pin: string) => void;
  refreshAuth: () => Promise<void>;
  refreshCartAndWishlist: () => Promise<void>;
  loginWithToken: (accessToken: string, user: UserSessionProfile) => Promise<void>;
  logout: () => Promise<void>;
  toggleWishlist: (productId: number) => Promise<boolean>;
  toggleCompare: (productId: number) => void;
  clearCompare: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSessionProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [cartCount, setCartCount] = useState(0);
  const [wishlistIds, setWishlistIds] = useState<number[]>([]);
  const [compareIds, setCompareIds] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('zariya_compare_ids') || '[]') as number[];
    } catch {
      return [];
    }
  });
  const [pincode, setPincodeState] = useState(() => localStorage.getItem('zariya_pincode') || '560038');

  const setPincode = useCallback((pin: string) => {
    setPincodeState(pin);
    localStorage.setItem('zariya_pincode', pin);
  }, []);

  const refreshCartAndWishlist = useCallback(async () => {
    if (!getAccessToken()) {
      setCartCount(0);
      setWishlistIds([]);
      return;
    }
    try {
      const [cartData, wlData] = await Promise.all([
        apiRequest<{ summary: { itemCount: number } }>('/customer/cart'),
        apiRequest<{ items: Array<{ product_id: number }> }>('/customer/wishlist'),
      ]);
      setCartCount(cartData.summary.itemCount);
      setWishlistIds(wlData.items.map((i) => i.product_id));
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    if (!getAccessToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest<{ user: UserSessionProfile }>('/auth/me');
      setUser(data.user);
      await refreshCartAndWishlist();
    } catch {
      setAccessToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [refreshCartAndWishlist]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const loginWithToken = useCallback(
    async (accessToken: string, profile: UserSessionProfile) => {
      setAccessToken(accessToken);
      setUser(profile);
      await refreshAuth();
    },
    [refreshAuth]
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAccessToken(null);
    setUser(null);
    setCartCount(0);
    setWishlistIds([]);
  }, []);

  const toggleWishlist = useCallback(
    async (productId: number): Promise<boolean> => {
      if (!user) return false;
      const exists = wishlistIds.includes(productId);
      if (exists) {
        await apiRequest(`/customer/wishlist/${productId}`, { method: 'DELETE' });
        setWishlistIds((prev) => prev.filter((id) => id !== productId));
        return false;
      } else {
        await apiRequest('/customer/wishlist', {
          method: 'POST',
          body: JSON.stringify({ productId }),
        });
        setWishlistIds((prev) => [...prev, productId]);
        return true;
      }
    },
    [user, wishlistIds]
  );

  const toggleCompare = useCallback((productId: number) => {
    setCompareIds((prev) => {
      const exists = prev.includes(productId);
      const next = exists ? prev.filter((id) => id !== productId) : [...prev.slice(-3), productId];
      localStorage.setItem('zariya_compare_ids', JSON.stringify(next));
      return next;
    });
  }, []);

  const clearCompare = useCallback(() => {
    setCompareIds([]);
    localStorage.removeItem('zariya_compare_ids');
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        cartCount,
        wishlistIds,
        compareIds,
        pincode,
        setPincode,
        refreshAuth,
        refreshCartAndWishlist,
        loginWithToken,
        logout,
        toggleWishlist,
        toggleCompare,
        clearCompare,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
