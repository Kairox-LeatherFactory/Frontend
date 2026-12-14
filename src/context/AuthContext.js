'use client';
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { useDispatch } from 'react-redux';
import { setAuthCredentials, logout as reduxLogout } from '@/store/slices/authSlice';

const AuthContext = createContext(null);

// 🎯 UPDATED ROLES LIST (All Backend Roles Included)
export const ROLES = {
  managing_director: { label: 'Managing Director', color: 'bg-purple-100 text-purple-800' },
  direct_manager: { label: 'Direct Manager', color: 'bg-blue-100 text-blue-800' },
  hr: { label: 'Human Resources (HR)', color: 'bg-pink-100 text-pink-800' },
  supervisor: { label: 'Supervisor', color: 'bg-amber-100 text-amber-800' },
  cutting_manager: { label: 'Cutting Floor Manager', color: 'bg-orange-100 text-orange-800' },
  lining_manager: { label: 'Lining Floor Manager', color: 'bg-rose-100 text-rose-800' },
  stitching_manager: { label: 'Stitching Floor Manager', color: 'bg-indigo-100 text-indigo-800' },
  security: { label: 'Security Officer', color: 'bg-sky-100 text-sky-800' },
  employee: { label: 'Employee', color: 'bg-emerald-100 text-emerald-800' },
  client: { label: 'Client', color: 'bg-teal-100 text-teal-800' },
  viewer: { label: 'Auditor / Viewer', color: 'bg-slate-100 text-slate-700' },
  store_manager: { label: 'Store Manager', color: 'bg-cyan-100 text-cyan-800' }, // Bug #16: Dedicated Store Manager
  store_scan: { label: 'Store Manager / Scanner', color: 'bg-cyan-100 text-cyan-800' },
};

// Which operations each role can log
export const ROLE_OPERATIONS = {
  managing_director: ['Cutting', 'Lining', 'Fusing', 'Pasting', 'Line Stitching', 'Shell Stitching', 'Final Finish', 'Final Inspection', 'Package Export'],
  direct_manager: ['Cutting', 'Lining', 'Fusing', 'Pasting', 'Line Stitching', 'Shell Stitching', 'Final Finish', 'Final Inspection', 'Package Export'],
  supervisor: ['Cutting', 'Lining', 'Fusing', 'Pasting', 'Line Stitching', 'Shell Stitching', 'Final Finish', 'Final Inspection', 'Package Export'],
  cutting_manager: ['Cutting'],
  lining_manager: ['Lining'],
  stitching_manager: ['Fusing', 'Pasting', 'Line Stitching', 'Shell Stitching', 'Final Finish'],
  employee: ['Cutting', 'Lining', 'Fusing', 'Pasting', 'Line Stitching', 'Shell Stitching', 'Final Finish'],
  store_manager: ['Store', 'Cutting', 'Lining', 'Fusing', 'Pasting', 'Line Stitching'], // Bug #16: Store Hub & floor operations
  store_scan: ['Store', 'Cutting', 'Lining', 'Fusing', 'Pasting', 'Line Stitching'],
  hr: [],
  client: [],
  viewer: [],
};

// Auth state lives in a tiny in-memory store that React reads with useSyncExternalStore
// (instead of useState), so the mount effect below can restore it without calling setState.
// It starts "not loaded" on both server and client, so the hydration render still matches
// the server (null) and the restore happens at the same moment as before. Only this file
// writes it (restore / login / logout); it is never written on the server.
const NOT_LOADED = { isLoaded: false, user: null, token: null, userName: '' }; // user null = logged out
let authState = NOT_LOADED;
const authListeners = new Set();

function updateAuthState(patch) {
  authState = { ...authState, ...patch };
  authListeners.forEach((listener) => listener());
}

// Mirrors the old useState reset on unmount, so a remount restores from localStorage again
function resetAuthState() {
  authState = NOT_LOADED;
}

function subscribeAuth(listener) {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

const getAuthState = () => authState;
const getServerAuthState = () => NOT_LOADED;

export function AuthProvider({ children }) {
  // user = role, token = JWT access token from backend, userName = display name from the login response
  const { user, token, userName, isLoaded } = useSyncExternalStore(subscribeAuth, getAuthState, getServerAuthState);
const dispatch=useDispatch();
  // Load persisted auth state on client-side mount
  useEffect(() => {
    const storedUser = localStorage.getItem('kairox_user');
    const storedToken = localStorage.getItem('kairox_token');

    if (storedUser && storedToken) {
      const storedName = localStorage.getItem('kairox_user_name') || '';
        dispatch(setAuthCredentials({
          user: storedUser,
          token: storedToken
      }));
      updateAuthState({ user: storedUser, token: storedToken, userName: storedName, isLoaded: true });
    } else {
      updateAuthState({ isLoaded: true });
    }
    return resetAuthState;
  }, [dispatch]);

  const login = (role, accessToken = null, name = '') => {
    localStorage.setItem('kairox_user', role);
    if (name) localStorage.setItem('kairox_user_name', name);
    else localStorage.removeItem('kairox_user_name');

    if (accessToken) {
      localStorage.setItem('kairox_token', accessToken);
      dispatch(setAuthCredentials({
          user: role,
          token: accessToken
        }));
    }
    // Token is only replaced when a new one is given (as before)
    updateAuthState(accessToken
      ? { user: role, userName: name || '', token: accessToken }
      : { user: role, userName: name || '' });
  };

  const logout = () => {
    localStorage.removeItem('kairox_user');
    localStorage.removeItem('kairox_token');
    localStorage.removeItem('kairox_user_name');
    dispatch(reduxLogout());
    updateAuthState({ user: null, token: null, userName: '' });
  };

  // Prevent rendering until we've checked localStorage to avoid hydration mismatch
  if (!isLoaded) {
    return null;
  }

  return (
    <AuthContext.Provider value={{ user, userName, token, login, logout, ROLES, ROLE_OPERATIONS }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}