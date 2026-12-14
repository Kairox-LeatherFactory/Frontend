'use client';
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import {
  apiGetClients,
  apiCreateClient,
  apiGetClientOrders,
  apiAddClientOrder,
  apiGetEmployees,
  apiGetOperations,
  apiGetEvents,
  apiProductionScan,
} from '@/lib/api';

const DataContext = createContext(null);

export function DataProvider({ children }) {
  const { token } = useAuth();

  const [clients, setClients] = useState([]);
  const [orders, setOrders] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [operations, setOperations] = useState([]);
  const [events, setEvents] = useState([]);
  const [wageRuns, setWageRuns] = useState([]);
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [traceCards, setTraceCards] = useState({});

  // Each time a (new) token arrives, flag the load during render ("adjusting state when a prop
  // changes") instead of synchronously inside the effect; the effect below then starts the
  // requests at the same moment as before.
  const [prevToken, setPrevToken] = useState(null);
  if (token !== prevToken) {
    setPrevToken(token);
    if (token) {
      setApiLoading(true);
      setApiError(null);
    }
  }

  // The requests themselves; callers set the loading/error flags first
  const loadFromApi = useCallback(async () => {
    if (!token) return;
    try {

      const [rawClients, rawEmp, rawOps, rawEvts] = await Promise.all([
        apiGetClients(token).catch(() => []),
        apiGetEmployees(token).catch(() => []),
        apiGetOperations(token).catch(() => []),
        apiGetEvents(token).catch(() => []),
      ]);

      const clientsList = Array.isArray(rawClients) ? rawClients : (rawClients?.items || rawClients?.clients || []);
      const empList = Array.isArray(rawEmp) ? rawEmp : (rawEmp?.items || rawEmp?.employees || []);
      const opsList = Array.isArray(rawOps) ? rawOps : (rawOps?.items || rawOps?.operations || []);
      const evtsList = Array.isArray(rawEvts) ? rawEvts : (rawEvts?.items || rawEvts?.events || []);

      let allOrders = [];
      for (const client of clientsList) {
        const clientOrdersRaw = await apiGetClientOrders(token, client.id || client.client_id).catch(() => []);
        const clientOrders = Array.isArray(clientOrdersRaw) ? clientOrdersRaw : (clientOrdersRaw?.items || clientOrdersRaw?.orders || []);
        allOrders.push(...clientOrders);
      }

      setClients(clientsList.map((c) => ({ id: c.id, key: c.name, name: c.name, country: c.country || '—' })));

      const mappedWorkers = empList.map((e) => ({
        id: e.id,
        name: e.name,
        role: e.designation,
        designation: e.designation,
        wage_type: e.wage_type,
        monthly_salary: e.monthly_salary,
        is_checked_in: e.is_checked_in ?? null,
        status: e.status ?? null,
        employee_barcode: e.employee_barcode || `EMP-${String(e.id).slice(0, 8).toUpperCase()}`,
      }));
      setWorkers(mappedWorkers);

      setOperations(opsList);
      setOrders(allOrders);

      const mappedEvents = evtsList.map((apiE) => {
        const op = opsList.find((o) => o.id === apiE.operation_id);
        return {
          id: apiE.id,
          sku_id: apiE.sku_id,
          operation_id: apiE.operation_id,
          operation: op ? op.label : 'Unknown',
          worker_id: apiE.employee_id,
          qty: apiE.qty,
          date: apiE.work_date,
          garment_id: apiE.bundle_ref,
        };
      });
      setEvents(mappedEvents);
    } catch (err) {
      console.error('Failed to fetch from API:', err);
      setApiError('Could not connect to backend.');
    } finally {
      setApiLoading(false);
    }
  }, [token]);

  const fetchFromApi = useCallback(async () => {
    if (!token) return;
    setApiLoading(true);
    setApiError(null);
    await loadFromApi();
  }, [token, loadFromApi]);

  useEffect(() => {
    // loadFromApi only sets state after its first await, but the lint rule can't see await
    // boundaries, so it is called from an async helper. It still runs synchronously here, so the
    // requests start at the same moment as before.
    const load = async () => {
      await loadFromApi();
    };
    load();
  }, [loadFromApi]);
  const createClient = useCallback(async (name, companyCode, orderNumber, country) => {
    const newClient = await apiCreateClient(token, name, country, orderNumber, companyCode);

    setClients((prev) => [
      ...prev,
      {
        id: newClient.id,
        name: newClient.name,
        key: newClient.code || companyCode || '—',
        code: newClient.code || companyCode || '—',
        country: newClient.country || country || '—'
      }
    ]);
    return newClient;
  }, [token]);
  const addClientOrder = useCallback(async (clientId, payload) => {
    const newOrder = await apiAddClientOrder(token, clientId, payload);
    setOrders((prev) => [...prev, newOrder]);
    return newOrder;
  }, [token]);

  const addScanEvent = async (payload) => {
    return await apiProductionScan(token, payload);
  };

  const addWageRun = async (period) => {
    const newRun = await apiComputeWageRun(token, { periodStart: period.period_start, periodEnd: period.period_end });
    setWageRuns((prev) => [newRun, ...prev]);
    return newRun;
  };


  const refreshData = useCallback(() => {
    return fetchFromApi();
  }, [fetchFromApi]);

  return (
    <DataContext.Provider value={{
      events, orders, workers, operations, clients, wageRuns, traceCards,
      addScanEvent, addWageRun, createClient, addClientOrder, refreshData,
      apiLoading, apiError
    }}>
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used inside DataProvider');
  return ctx;
}