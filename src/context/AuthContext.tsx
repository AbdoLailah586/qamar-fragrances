import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { neonDb } from '../services/neonDb';
import type { DeliveryAddressFields } from '../types';
import { readStoredJson, writeStoredJson, removeStorage } from '../utils/browserStorage';
import { canAccessSection as hasSection, permittedSections } from '../../lib/access.js';

export interface UserAddress extends DeliveryAddressFields {
  id: string;
  title: string;
  governorate: string;
  city: string;
  details: string;
  isDefault: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  avatar?: string;
  role: 'customer' | 'admin';
  admin_permissions?: string[];
  provider: 'google' | 'email';
  email_verified?: boolean;
  totp_enabled?: boolean;
  addresses: UserAddress[];
  created_at: string;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  canAccessAdmin: boolean;
  canAccessSection: (section: string) => boolean;
  adminSections: string[];
  sessionReady: boolean;
  refreshAccess: () => Promise<boolean>;
  isAuthModalOpen: boolean;
  authMessage: string;
  openAuthModal: (msg?: string, redirectAfterLogin?: string) => void;
  closeAuthModal: () => void;
  loginWithGoogle: (data: { credential: string }) => Promise<void>;
  loginWithEmail: (email: string, pass: string) => Promise<boolean>;
  registerWithEmail: (
    name: string,
    email: string,
    pass: string,
    phone: string,
    prefs?: { ageConfirmed?: boolean; marketingOptIn?: boolean }
  ) => Promise<boolean>;
  pendingSecondFactor: boolean;
  secondFactorInfo: { emailOtpSent?: boolean; totpEnabled?: boolean; maskedEmail?: string; notice?: string } | null;
  completeSecondFactor: (code: string) => Promise<void>;
  resendSecondFactorOtp: () => Promise<any>;
  requestLoginOtp: (email: string) => Promise<any>;
  verifyLoginOtp: (email: string, code: string) => Promise<boolean>;
  sendOtp: (email: string, name?: string) => Promise<any>;
  verifyOtpAndRegister: (data: {
    email: string;
    code: string;
    name: string;
    phone: string;
    password?: string;
    ageConfirmed?: boolean;
    marketingOptIn?: boolean;
  }) => Promise<any>;
  logout: () => void;
  logoutAllDevices: () => Promise<{ success: boolean; error?: string }>;
  updateProfile: (data: Partial<User>) => Promise<{ success: boolean; error?: string }>;
  updateEmail: (newEmail: string) => Promise<{ success: boolean; error?: string }>;
  changePassword: (oldPass: string, newPass: string) => Promise<{ success: boolean; error?: string }>;
  deleteAccount: () => Promise<{ success: boolean; error?: string }>;
  addAddress: (address: Omit<UserAddress, 'id'>) => Promise<{ success: boolean; error?: string }>;
  deleteAddress: (id: string) => Promise<{ success: boolean; error?: string }>;
  redirectAfterLogin: string | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isStoredUser(val: unknown): val is User {
  return Boolean(val && typeof val === 'object' && typeof (val as any).id === 'string' && typeof (val as any).email === 'string');
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const saved = readStoredJson<User | null>('qamar_store_user', null, isStoredUser);
    return saved ? { ...saved, role: 'customer', admin_permissions: [] } : null;
  });
  const [sessionReady, setSessionReady] = useState(false);
  const [pendingSecondFactor, setPendingSecondFactor] = useState(false);
  const [secondFactorInfo, setSecondFactorInfo] = useState<{ emailOtpSent?: boolean; totpEnabled?: boolean; maskedEmail?: string; notice?: string } | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [redirectAfterLogin, setRedirectAfterLogin] = useState<string | null>(null);
  const activeUserId = useRef(user?.id);
  activeUserId.current = user?.id;

  const acceptSignIn = (res: any) => {
    if (res.requiresTotp) {
      setUser(null);
      setPendingSecondFactor(true);
      setSecondFactorInfo({
        emailOtpSent: Boolean(res.emailOtpSent || res.requiresEmailOtp),
        totpEnabled: Boolean(res.totpEnabled),
        maskedEmail: res.maskedEmail,
        notice: res.error
      });
      return false;
    }
    if (!res.success || !res.user) throw new Error(res.error || 'تعذر تسجيل الدخول.');
    activeUserId.current = res.user.id;
    setSessionReady(true);
    setUser(res.user);
    setPendingSecondFactor(false);
    setSecondFactorInfo(null);
    setIsAuthModalOpen(false);
    return true;
  };

  const refreshAccess = useCallback(async (): Promise<boolean> => {
    const userId = activeUserId.current;
    if (!userId) return false;
    try {
      const res = await neonDb.getUserAccess(userId);
      if (activeUserId.current !== userId || !res.success || !res.exists) return false;
      setUser(prev => prev?.id === userId ? { ...prev, role: res.role === 'admin' ? 'admin' : 'customer', admin_permissions: res.admin_permissions || [] } : prev);
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    neonDb.getSession().then(res => {
      if (!cancelled) setUser(res?.user || null);
    }).catch(() => {}).finally(() => { if (!cancelled) setSessionReady(true); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return;
    const isPrivileged = user.role === 'admin' || (Array.isArray(user.admin_permissions) && user.admin_permissions.length > 0);
    if (!isPrivileged) return;
    void refreshAccess();
    const onFocus = () => { void refreshAccess(); };
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void refreshAccess();
    }, 60_000);
    return () => { window.removeEventListener('focus', onFocus); window.clearInterval(timer); };
  }, [user?.id, user?.role, refreshAccess]);

  useEffect(() => {
    if (user) {
      writeStoredJson('qamar_store_user', { ...user, role: 'customer', admin_permissions: [] });
    } else {
      removeStorage('qamar_store_user');
    }
  }, [user]);

  const openAuthModal = (msg = '', redirect?: string) => {
    setAuthMessage(msg);
    setRedirectAfterLogin(redirect || null);
    setIsAuthModalOpen(true);
  };
  const closeAuthModal = () => { setIsAuthModalOpen(false); setAuthMessage(''); };

  const loginWithEmail = async (email: string, pass: string) => {
    const res = await neonDb.authenticateUser(email, pass);
    return acceptSignIn(res);
  };

  const registerWithEmail = async (
    name: string,
    email: string,
    pass: string,
    phone: string,
    prefs?: { ageConfirmed?: boolean; marketingOptIn?: boolean }
  ) => {
    const res = await neonDb.registerCustomer(name, email, phone, pass, prefs);
    return acceptSignIn(res);
  };

  const loginWithGoogle = async (data: { credential: string }) => {
    const res = await neonDb.persistGoogleUser(data);
    acceptSignIn(res);
  };

  const completeSecondFactor = async (code: string) => {
    const res = await neonDb.verifyTotpLogin('', code);
    acceptSignIn(res);
  };

  const resendSecondFactorOtp = async () => {
    return neonDb.resendSecondFactorOtp();
  };

  const requestLoginOtp = async (email: string) => {
    return neonDb.requestLoginOtp(email);
  };

  const verifyLoginOtp = async (email: string, code: string) => {
    const res = await neonDb.verifyLoginOtp(email, code);
    return acceptSignIn(res);
  };

  const logout = () => {
    activeUserId.current = undefined;
    setUser(null);
    setPendingSecondFactor(false);
    neonDb.logoutSession().catch(() => {});
  };

  const logoutAllDevices = async () => {
    const res = await neonDb.logoutAllDevices();
    if (res?.success) {
      activeUserId.current = undefined;
      setUser(null);
      setPendingSecondFactor(false);
      removeStorage('qamar_store_user');
    }
    return res;
  };

  const updateProfile = async (data: Partial<User>) => {
    if (!user) return { success: false, error: 'يجب تسجيل الدخول.' };
    const res = await neonDb.updateUserProfile(user.id, data);
    if (res.success && res.user) setUser(prev => prev ? { ...prev, ...res.user } : res.user);
    return res;
  };

  const updateEmail = async (newEmail: string) => {
    if (!user) return { success: false, error: 'يجب تسجيل الدخول.' };
    const res = await neonDb.updateUserEmail(user.id, newEmail);
    if (res.success && res.user) setUser(prev => prev ? { ...prev, ...res.user } : res.user);
    return res;
  };

  const changePassword = async (oldPass: string, newPass: string) => {
    if (!user) return { success: false, error: 'يجب تسجيل الدخول.' };
    return neonDb.changePassword(user.id, oldPass, newPass);
  };

  const deleteAccount = async () => {
    if (!user) return { success: false, error: 'يجب تسجيل الدخول.' };
    const res = await neonDb.deleteUser(user.id);
    if (res?.success) {
      activeUserId.current = undefined;
      setUser(null);
      setPendingSecondFactor(false);
      removeStorage('qamar_store_user');
    }
    return res;
  };

  const addAddress = async (addr: Omit<UserAddress, 'id'>) => {
    if (!user) return { success: false, error: 'يجب تسجيل الدخول.' };
    const nextAddr: UserAddress = { ...addr, id: `addr-${Date.now()}` };
    const list = addr.isDefault
      ? [...(user.addresses || []).map(a => ({ ...a, isDefault: false })), nextAddr]
      : [...(user.addresses || []), nextAddr];
    return updateProfile({ addresses: list });
  };

  const deleteAddress = async (id: string) => {
    if (!user) return { success: false, error: 'يجب تسجيل الدخول.' };
    return updateProfile({ addresses: (user.addresses || []).filter(a => a.id !== id) });
  };

  const adminSections = permittedSections(user);
  const canAccessAdmin = adminSections.length > 0;
  const isAdmin = user?.role === 'admin';

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated: !!user,
      isAdmin,
      canAccessAdmin,
      canAccessSection: (s: string) => hasSection(user, s),
      adminSections,
      sessionReady,
      refreshAccess,
      isAuthModalOpen,
      authMessage,
      openAuthModal,
      closeAuthModal,
      loginWithGoogle,
      loginWithEmail,
      registerWithEmail,
      pendingSecondFactor,
      secondFactorInfo,
      completeSecondFactor,
      resendSecondFactorOtp,
      requestLoginOtp,
      verifyLoginOtp,
      sendOtp: (email, name) => neonDb.sendVerificationOtp(email, name),
      verifyOtpAndRegister: async data => {
        const res = await neonDb.verifyOtpAndCreateUser(data);
        if (res.success && res.user) acceptSignIn(res);
        return res;
      },
      logout,
      logoutAllDevices,
      updateProfile,
      updateEmail,
      changePassword,
      deleteAccount,
      addAddress,
      deleteAddress,
      redirectAfterLogin
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
