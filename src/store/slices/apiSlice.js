//  production logger,wages page and login page apislice
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { logout } from './authSlice';
import { log } from '@/lib/logger';

const rawBaseQuery = fetchBaseQuery({
  baseUrl: '',
  timeout: 30000,
  prepareHeaders: (headers, { getState }) => {
    const token = getState().auth?.token || (typeof window !== 'undefined' ? localStorage.getItem('kairox_token') : null);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
  },
});

const isTransientError = (error) => {
  if (!error) return false;
  if (error.status === 'FETCH_ERROR' || error.status === 'TIMEOUT_ERROR') return true;
  return error.status === 502 || error.status === 503 || error.status === 504;
};

const baseQueryWithReauth = async (args, api, extraOptions) => {
  const method = typeof args === 'string' ? 'GET' : String(args?.method || 'GET').toUpperCase();
  const url = typeof args === 'string' ? args : args?.url || '';
  const maxRetries = method === 'GET' ? 2 : 0;

  let result = await rawBaseQuery(args, api, extraOptions);
  for (let attempt = 0; attempt < maxRetries && isTransientError(result?.error); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    result = await rawBaseQuery(args, api, extraOptions);
  }

  if (result?.error?.status === 401 && !url.includes('/auth/login')) {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('kairox_user');
      localStorage.removeItem('kairox_token');
      localStorage.removeItem('kairox_user_name');
      api.dispatch(logout());
      if (window.location.pathname !== '/') {
        window.location.replace('/');
      }
    }
  } else if (result?.error && (result.error.status >= 500 || result.error.status === 'FETCH_ERROR' || result.error.status === 'TIMEOUT_ERROR')) {
    log.error('API request failed', {
      url,
      method,
      status: result.error.status,
      page: typeof window !== 'undefined' ? window.location.pathname : '',
    });
  }

  return result;
};

export const apiSlice = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: ['Attendance', 'Employee', 'SKU', 'Piece',
    'Store', 'StoreList', 'StoreSubstitutions',
    'AccessorySpec', 'AccessoryRequirement',
    'WageOrder', 'WageStyle', 'WageRate', 'WageRun',
    'WageLedger', 'MaterialLot', 'MaterialSpec', 'MaterialStock', 'MaterialArrival', 'SupplierOrder', 'Users', 'Employees',
    'Breakdown', 'Clients', 'ClientOrders', 'Operations', 'Events', 'Inspections', 'Production', 'ClientStyle', 'CuttingGrid',
    'JobWork', 'JobWorkVendors'
  ], // Caching Labels

  endpoints: (builder) => ({
    login: builder.mutation({
      query: (credentials) => ({
        url: '/api/v1/auth/login',
        method: 'POST',
        body: credentials,
      }),
    }),

    // GET /auth/me — the signed-in user's own row (name, role, employee_id)
    getMe: builder.query({
      query: () => '/api/v1/auth/me',
    }),

    // --- BARCODE APIs ---
    barcodeResolve: builder.query({
      query: (code) => `/api/v1/barcode/resolve?code=${encodeURIComponent(code)}`
    }),
    getBarcodeOrders: builder.query({
      query: () => '/api/v1/barcode/orders',
      // Endpoint is paginated: { items, total, limit, offset, count, has_more }
      transformResponse: (response) =>
        Array.isArray(response) ? response : Array.isArray(response?.items) ? response.items : []
    }),
    getPieceState: builder.query({
      query: (params) => {
        const qs = new URLSearchParams();
        if (params.code) qs.append('code', params.code);
        if (params.piece_id) qs.append('piece_id', params.piece_id);
        if (params.employee_barcode) qs.append('employee_barcode', params.employee_barcode);
        if (params.employee_id) qs.append('employee_id', params.employee_id);
        return `/api/v1/production/piece-state?${qs.toString()}`;
      }
    }),
    getSkus: builder.query({
      query: () => '/api/v1/production/skus',
      providesTags: ['SKU']
    }),
    getSkuPieces: builder.query({
      query: (arg) => {
        const skuId = typeof arg === 'object' ? arg.skuId : arg;
        const operationId = typeof arg === 'object' ? arg.operationId : null;
        let url = `/api/v1/production/skus/${encodeURIComponent(skuId)}/pieces`;
        if (operationId) url += `?operation_id=${encodeURIComponent(operationId)}`;
        return url;
      },
      providesTags: ['Piece']
    }),


    getMaterialLots: builder.query({
      query: (params = {}) => {
        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(params)) {
          if (value) query.append(key, value);
        }
        return `/api/v1/materials/lots?${query.toString()}`;
      }
    }),
    productionCutting: builder.mutation({
      query: (payload) => ({ url: '/api/v1/production/log', method: 'POST', body: payload })
    }),
    productionLogTwoDoor: builder.mutation({
      query: (payload) => ({ url: '/api/v1/production/log', method: 'POST', body: payload })
    }),
    issueCuttingJobSheet: builder.mutation({
      query: (payload) => ({ url: '/api/v1/production/cutting/issue', method: 'POST', body: payload })
    }),
    getCuttingGrid: builder.query({
      query: (params = {}) => {
        const p = typeof params === 'object' && params !== null ? params : {};
        const qs = new URLSearchParams();
        if (p.style_id) qs.append('style_id', p.style_id);
        if (p.colour) qs.append('colour', p.colour);
        qs.append('limit', p.limit || 50);
        if (p.offset !== undefined && p.offset !== null) qs.append('offset', p.offset);
        return `/api/v1/cutting/grid?${qs.toString()}`;
      },
      providesTags: ['CuttingGrid']
    }),

    generateCuttingRows: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/cutting/rows/generate',
        method: 'POST',
        body: payload,
        timeout: 120000 // Wait for up to 2 minutes
      }),
      invalidatesTags: ['CuttingGrid']
    }),
    getCuttingSheet: builder.query({
      query: ({ row_id, sheet_id }) => `/api/v1/cutting/rows/${row_id}/sheets/${sheet_id}`,
      providesTags: ['CuttingGrid']
    }),
    createCuttingSheet: builder.mutation({
      query: ({ row_id, payload }) => ({ url: `/api/v1/cutting/rows/${row_id}/sheets`, method: 'POST', body: payload }),
      invalidatesTags: ['CuttingGrid']
    }),
    updateCuttingSheet: builder.mutation({
      query: ({ row_id, sheet_id, payload }) => ({ url: `/api/v1/cutting/rows/${row_id}/sheets/${sheet_id}`, method: 'PATCH', body: payload }),
      invalidatesTags: ['CuttingGrid']
    }),
    deleteCuttingSheet: builder.mutation({
      query: ({ row_id, sheet_id }) => ({
        url: `/api/v1/cutting/rows/${row_id}/sheets/${sheet_id}`,
        method: 'DELETE'
      }),
      invalidatesTags: ['CuttingGrid']
    }),
    updateCuttingRow: builder.mutation({
      query: ({ row_id, payload }) => ({ url: `/api/v1/cutting/rows/${row_id}`, method: 'PATCH', body: payload }),
      invalidatesTags: ['CuttingGrid']
    }),
    // POST /cutting/rows/assign — the only way to CLEAR a cutter (an explicit
    // null). PATCH /cutting/rows/{id} ignores null and rejects "" as a UUID.
    assignCuttingCutters: builder.mutation({
      query: (assignments) => ({ url: '/api/v1/cutting/rows/assign', method: 'POST', body: { assignments } }),
      invalidatesTags: ['CuttingGrid']
    }),
    // id → { name } for the cutters on the grid. The grid payload only names
    // cutters checked in TODAY, so an older row's cutter arrives nameless.
    // One GET /employees/{id} per unique id (a handful of cutters), cached.
    getEmployeeNames: builder.query({
      async queryFn(employeeIds, _api, _extra, fetchWithBQ) {
        const unique = [...new Set((employeeIds || []).filter(Boolean).map(String))];
        const pairs = await Promise.all(unique.map(async (id) => {
          const res = await fetchWithBQ(`/api/v1/employees/${encodeURIComponent(id)}`);
          return res?.data?.name ? [id, { name: res.data.name }] : null;
        }));
        return { data: Object.fromEntries(pairs.filter(Boolean)) };
      },
      keepUnusedDataFor: 600,
    }),
    approveCuttingRow: builder.mutation({
      query: (arg) => {
        const row_id = typeof arg === 'string' ? arg : arg.row_id;
        return {
          url: `/api/v1/cutting/rows/${row_id}/approve`,
          method: 'POST'
        };
      },
      invalidatesTags: ['CuttingGrid']
    }),

    reopenCuttingRow: builder.mutation({
      query: ({ row_id, reason }) => ({
        url: `/api/v1/cutting/rows/${row_id}/reopen?reason=${encodeURIComponent(reason || '')}`,
        method: 'POST'
      }),
      invalidatesTags: ['CuttingGrid']
    }),
    reassignProductionEvent: builder.mutation({
      query: ({ id, employee_code, override_timestamp }) => ({
        url: `/api/v1/production/events/${id}/reassign`,
        method: 'PATCH',
        body: { employee_code, override_timestamp }
      }),
      invalidatesTags: (result, error, { id }) => [{ type: 'Production', id }]
    }),
    // GET /production/events — the raw event feed; each row carries its id.
    // Stage-history reads don't expose event ids, so deletes look them up here.
    getProductionEvents: builder.query({
      query: (params = {}) => {
        const qs = new URLSearchParams();
        for (const key of ['sku_id', 'employee_id', 'start', 'end']) {
          if (params[key]) qs.append(key, params[key]);
        }
        return `/api/v1/production/events?${qs.toString()}`;
      },
      transformResponse: (res) => (Array.isArray(res) ? res : res?.items || [])
    }),
    // DM · MD only. reason is required — the API 422s without it. 409 when the
    // event sits inside a CLOSED payroll run (fix via a payroll adjustment).
    deleteProductionEvent: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/api/v1/production/events/${encodeURIComponent(id)}?reason=${encodeURIComponent(reason)}`,
        method: 'DELETE'
      }),
      invalidatesTags: (result, error, { id }) => [{ type: 'Production', id }]
    }),


    // --- STORE HUB APIs ---
    storeScan: builder.mutation({
      query: (scanData) => ({ url: '/api/v1/store/scan', method: 'POST', body: scanData }),
      invalidatesTags: ['Store', 'StoreList', 'StoreSubstitutions']
    }),
    storeSend: builder.mutation({
      query: ({ piece_ids, piece_barcodes }) => ({
        url: '/api/v1/store/send',
        method: 'POST',
        body: {
          ...(piece_ids ? { piece_ids } : {}),
          ...(piece_barcodes ? { piece_barcodes } : {})
        }
      }),
      invalidatesTags: ['Store', 'StoreList']
    }),
    listStorePieces: builder.query({
      query: (params = {}) => {
        const qs = new URLSearchParams();
        qs.append('limit', params.limit || 500);
        if (params.code) qs.append('code', params.code);
        if (params.state) qs.append('state', params.state);
        if (params.style_id) qs.append('style_id', params.style_id);
        if (params.offset) qs.append('offset', params.offset);
        return `/api/v1/store/pieces?${qs.toString()}`;
      },
      providesTags: ['StoreList']
    }),
    getStorePiece: builder.query({
      query: (pieceCode) => `/api/v1/store/pieces/${encodeURIComponent(pieceCode)}`,
      providesTags: (result, error, id) => [{ type: 'Store', id }]
    }),
    getPieceMaterials: builder.query({
      query: (pieceCode) => `/api/v1/store/pieces/${encodeURIComponent(pieceCode)}/materials`,
      providesTags: (result, error, id) => [{ type: 'Store', id }]
    }),
    listStoreSubstitutions: builder.query({
      query: (params = {}) => {
        const qs = new URLSearchParams();
        if (params.status) qs.append('status', params.status);
        if (params.limit) qs.append('limit', params.limit || 200);
        if (params.offset) qs.append('offset', params.offset || 0);
        return `/api/v1/store/substitutions?${qs.toString()}`;
      },
      providesTags: ['StoreSubstitutions']
    }),
    approveStoreSubstitution: builder.mutation({
      query: ({ requestId, note }) => ({
        url: `/api/v1/store/substitutions/${encodeURIComponent(requestId)}/approve`,
        method: 'POST',
        body: { note: note || null }
      }),
      invalidatesTags: ['Store', 'StoreList', 'StoreSubstitutions']
    }),
    rejectStoreSubstitution: builder.mutation({
      query: ({ requestId, note }) => ({
        url: `/api/v1/store/substitutions/${encodeURIComponent(requestId)}/reject`,
        method: 'POST',
        body: { note: note || null }
      }),
      invalidatesTags: ['Store', 'StoreList', 'StoreSubstitutions']
    }),

    // --- ACCESSORY APIs ---
    getStyleMaterialSpec: builder.query({
      query: (styleId) => `/api/v1/styles/${encodeURIComponent(styleId)}/material-spec`,
      providesTags: (_result, _error, styleId) => [{ type: 'AccessorySpec', id: styleId }]
    }),
    putStyleMaterialSpec: builder.mutation({
      query: ({ styleId, lines }) => ({
        url: `/api/v1/styles/${encodeURIComponent(styleId)}/material-spec`,
        method: 'PUT',
        body: { lines }
      }),
      invalidatesTags: (_result, _error, { styleId }) => [{ type: 'AccessorySpec', id: styleId }]
    }),
    addStyleMaterialSpecLine: builder.mutation({
      query: ({ styleId, line }) => ({
        url: `/api/v1/styles/${encodeURIComponent(styleId)}/material-spec/lines`,
        method: 'POST',
        body: line
      }),
      invalidatesTags: (_result, _error, { styleId }) => [{ type: 'AccessorySpec', id: styleId }]
    }),
    patchStyleMaterialSpecLine: builder.mutation({
      query: ({ styleId, lineId, patch }) => ({
        url: `/api/v1/styles/${encodeURIComponent(styleId)}/material-spec/lines/${encodeURIComponent(lineId)}`,
        method: 'PATCH',
        body: patch
      }),
      invalidatesTags: (_result, _error, { styleId }) => [{ type: 'AccessorySpec', id: styleId }]
    }),
    deleteStyleMaterialSpecLine: builder.mutation({
      query: ({ styleId, lineId }) => ({
        url: `/api/v1/styles/${encodeURIComponent(styleId)}/material-spec/lines/${encodeURIComponent(lineId)}`,
        method: 'DELETE'
      }),
      invalidatesTags: (_result, _error, { styleId }) => [{ type: 'AccessorySpec', id: styleId }]
    }),
    confirmStyleMaterialSpec: builder.mutation({
      query: ({ styleId, noAccessories }) => ({
        url: `/api/v1/styles/${encodeURIComponent(styleId)}/material-spec/confirm`,
        method: 'POST',
        body: { no_accessories: !!noAccessories, no_accessories_declared: !!noAccessories }
      }),
      invalidatesTags: (_result, _error, { styleId }) => [{ type: 'AccessorySpec', id: styleId }]
    }),
    copyStyleMaterialSpec: builder.mutation({
      query: ({ styleId, sourceStyleId, fromStyleId, includeSkuOverrides = false }) => ({
        url: `/api/v1/styles/${encodeURIComponent(styleId)}/material-spec/copy-from`,
        method: 'POST',
        body: { source_style_id: sourceStyleId || fromStyleId, from_style_id: sourceStyleId || fromStyleId, include_sku_overrides: includeSkuOverrides }
      }),
      invalidatesTags: (_result, _error, { styleId }) => [{ type: 'AccessorySpec', id: styleId }]
    }),
    getStyleMaterialRequirement: builder.query({
      query: (styleId) => `/api/v1/styles/${encodeURIComponent(styleId)}/material-spec/requirement`,
      providesTags: (_result, _error, styleId) => [{ type: 'AccessoryRequirement', id: styleId }]
    }),
    recordMaterialIssue: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/materials/issues',
        method: 'POST',
        body: payload
      })
    }),
    issueAccessoryKit: builder.mutation({
      query: (payload) => {
        const body = { part: 'ACCESSORY' };
        if (payload.employee) {
          if (payload.employee.employee_barcode || payload.employee.barcode) body.employee_barcode = payload.employee.employee_barcode || payload.employee.barcode;
          else if (payload.employee.id) body.employee_id = payload.employee.id;
        }
        if (payload.pieceId) body.piece_id = payload.pieceId;
        else if (payload.pieceBarcode) body.piece_barcode = payload.pieceBarcode;
        if (Array.isArray(payload.lines) && payload.lines.length > 0) body.lines = payload.lines;
        return {
          url: '/api/v1/store/scan',
          method: 'POST',
          body
        };
      },
      invalidatesTags: ['Store', 'StoreList', 'AccessoryRequirement']
    }),
    createSupplierOrder: builder.mutation({
      query: (orderData) => ({
        url: '/api/v1/suppliers/orders',
        method: 'POST',
        body: orderData
      })
    }),
    // ==========================================
    // WAGES APIs (Piece Rates, Run Engine, Ledger)
    // ==========================================

    // ─── 1. PIECE RATES & STYLES ───
    getWageOrders: builder.query({
      query: (params = {}) => {
        const qs = new URLSearchParams();
        if (params.on) qs.append('on', params.on);
        if (params.unpricedOnly !== undefined) qs.append('unpriced_only', params.unpricedOnly);
        return `/api/v1/wages/orders${qs.toString() ? `?${qs.toString()}` : ''}`;
      },
      providesTags: ['WageOrder']
    }),
    getWageStyles: builder.query({
      query: (params) => {
        const qs = new URLSearchParams();
        if (params?.order_number) qs.append('order_number', params.order_number);
        if (params?.client_id) qs.append('client_id', params.client_id);
        if (params?.unpriced_only !== undefined) qs.append('unpriced_only', params.unpriced_only);
        if (params?.on) qs.append('on', params.on);
        return `/api/v1/wages/styles${qs.toString() ? `?${qs.toString()}` : ''}`;
      },
      providesTags: ['WageStyle']
    }),
    getClientStyles: builder.query({
      query: (params = {}) => {
        const qs = new URLSearchParams(params);
        return `/api/v1/clients/styles${qs.toString() ? `?${qs.toString()}` : ''}`;
      },
      providesTags: ['ClientStyle']
    }),
    getRateSheet: builder.query({
      query: (styleCode) => `/api/v1/wages/rate-sheet?style_code=${encodeURIComponent(styleCode)}`,
      providesTags: ['WageRate']
    }),
    getRateHistory: builder.query({
      query: ({ styleCode, operationCode }) =>
        `/api/v1/wages/rate-history?style_code=${encodeURIComponent(styleCode)}&operation_code=${encodeURIComponent(operationCode)}`,
      providesTags: ['WageRate']
    }),
    setWageRateSingle: builder.mutation({
      query: (payload) => ({
        url: `/api/v1/wages/rates`,
        method: 'POST',
        body: payload
      }),
      invalidatesTags: ['WageRate']
    }),
    setWageRatesBulk: builder.mutation({
      query: (payload) => ({
        url: `/api/v1/wages/rates/bulk`,
        method: 'POST',
        body: payload
      }),
      invalidatesTags: ['WageRate']
    }),

    // ─── 2. RUN ENGINE (COMPUTATION) ───
    computeWageRun: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/wages/runs',
        method: 'POST',
        body: payload
      }),
      invalidatesTags: ['WageRun', 'WageLedger']
    }),
    closeWageRun: builder.mutation({
      query: (runId) => ({
        url: `/api/v1/wages/runs/${encodeURIComponent(runId)}/close`,
        method: 'POST'
      }),
      invalidatesTags: ['WageRun', 'WageLedger']
    }),
    reopenWageRun: builder.mutation({
      query: ({ runId, reason }) => ({
        url: `/api/v1/wages/runs/${encodeURIComponent(runId)}/reopen`,
        method: 'POST',
        body: { reason }
      }),
      invalidatesTags: ['WageRun', 'WageLedger']
    }),
    recomputeWageRun: builder.mutation({
      query: ({ runId, confirmClosed = false }) => ({
        url: `/api/v1/wages/runs/${encodeURIComponent(runId)}/recompute`,
        method: 'POST',
        body: { confirm_closed: confirmClosed }
      }),
      invalidatesTags: ['WageRun', 'WageLedger']
    }),
    deleteWageRun: builder.mutation({
      query: (runId) => ({
        url: `/api/v1/wages/runs/${encodeURIComponent(runId)}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['WageRun', 'WageLedger']
    }),
    getWageRunBreakdown: builder.query({
      query: (runId) => `/api/v1/wages/runs/${encodeURIComponent(runId)}/breakdown`,
      providesTags: ['WageRun']
    }),
    getWageRunPieces: builder.query({
      query: ({ runId, styleCode, limit, offset }) => {
        const qs = new URLSearchParams();
        if (styleCode) qs.append('style_code', styleCode);
        if (limit !== undefined && limit !== null) qs.append('limit', limit);
        if (offset !== undefined && offset !== null) qs.append('offset', offset);
        return `/api/v1/wages/runs/${encodeURIComponent(runId)}/pieces${qs.toString() ? `?${qs.toString()}` : ''}`;
      },
      providesTags: ['WageRun']
    }),

    // ─── 3. LEDGER ───
    getWageLedger: builder.query({
      query: (params = {}) => {
        const qs = new URLSearchParams();
        if (params.orderNumber) qs.append('order_number', params.orderNumber);
        if (params.styleCode) qs.append('style_code', params.styleCode);
        if (params.dateFrom) qs.append('date_from', params.dateFrom);
        if (params.dateTo) qs.append('date_to', params.dateTo);
        if (params.status) qs.append('status', params.status);
        if (params.limit) qs.append('limit', params.limit);
        if (params.offset) qs.append('offset', params.offset);
        return `/api/v1/wages/ledger${qs.toString() ? `?${qs.toString()}` : ''}`;
      }
    }),
  })
});

// React Hooks auto-generated!
export const {
  useLoginMutation,
  useBarcodeResolveQuery,
  useLazyBarcodeResolveQuery,
  useGetMeQuery,
  useGetBarcodeOrdersQuery,
  useLazyGetBarcodeOrdersQuery,
  useGetPieceStateQuery,
  useLazyGetPieceStateQuery,
  useGetSkusQuery,
  useGetSkuPiecesQuery,
  useLazyGetSkuPiecesQuery,
  useGetMaterialLotsQuery,
  useLazyGetMaterialLotsQuery,
  useProductionCuttingMutation,
  useProductionLogTwoDoorMutation,
  useIssueCuttingJobSheetMutation,
  useGetCuttingGridQuery,
  useLazyGetCuttingGridQuery,
  useGetCuttingSheetQuery,
  useLazyGetCuttingSheetQuery,
  useGenerateCuttingRowsMutation,
  useAssignCuttingCuttersMutation,
  useGetEmployeeNamesQuery,
  useCreateCuttingSheetMutation,
  useUpdateCuttingSheetMutation,
  useDeleteCuttingSheetMutation,
  useUpdateCuttingRowMutation,
  useApproveCuttingRowMutation,
  useReopenCuttingRowMutation,
  useReassignProductionEventMutation,
  useDeleteProductionEventMutation,
  useLazyGetProductionEventsQuery,
  useStoreScanMutation,
  useStoreSendMutation,
  useListStorePiecesQuery,
  useLazyListStorePiecesQuery,
  useGetStorePieceQuery,
  useLazyGetStorePieceQuery,
  useGetPieceMaterialsQuery,
  useLazyGetPieceMaterialsQuery,
  useListStoreSubstitutionsQuery,
  useLazyListStoreSubstitutionsQuery,
  useApproveStoreSubstitutionMutation,
  useRejectStoreSubstitutionMutation,
  useGetStyleMaterialSpecQuery,
  useLazyGetStyleMaterialSpecQuery,
  usePutStyleMaterialSpecMutation,
  useAddStyleMaterialSpecLineMutation,
  usePatchStyleMaterialSpecLineMutation,
  useDeleteStyleMaterialSpecLineMutation,
  useConfirmStyleMaterialSpecMutation,
  useCopyStyleMaterialSpecMutation,
  useGetStyleMaterialRequirementQuery,
  useLazyGetStyleMaterialRequirementQuery,
  useRecordMaterialIssueMutation,
  useIssueAccessoryKitMutation,
  useCreateSupplierOrderMutation,
  useGetWageOrdersQuery,
  useLazyGetWageOrdersQuery,
  useGetWageStylesQuery,
  useLazyGetWageStylesQuery,
  useGetClientStylesQuery,
  useLazyGetClientStylesQuery,
  useGetRateSheetQuery,
  useLazyGetRateSheetQuery,
  useGetRateHistoryQuery,
  useLazyGetRateHistoryQuery,
  useSetWageRateSingleMutation,
  useSetWageRatesBulkMutation,
  useComputeWageRunMutation,
  useCloseWageRunMutation,
  useReopenWageRunMutation,
  useRecomputeWageRunMutation,
  useDeleteWageRunMutation,
  useGetWageRunBreakdownQuery,
  useLazyGetWageRunBreakdownQuery,
  useGetWageRunPiecesQuery,
  useLazyGetWageRunPiecesQuery,
  useGetWageLedgerQuery,
  useLazyGetWageLedgerQuery,

} = apiSlice

/**
 * Fetch every page from GET /api/v1/employees so rosters and directories
 * are not truncated by the backend's default 50-row page limit.
 */
export async function fetchAllEmployees(fetchWithBQ) {
  const all = [];
  const seen = new Set();
  let offset = 0;
  const limit = 200;
  while (offset < 10000) {
    const res = await fetchWithBQ(`/api/v1/employees?limit=${limit}&offset=${offset}`);
    if (res.error) return { error: res.error };
    const data = res.data;
    const items = Array.isArray(data) ? data : data?.items || [];
    if (items.length === 0) break;
    let added = 0;
    for (const item of items) {
      const key = item?.id ?? item?.employee_id;
      if (key == null || !seen.has(key)) {
        if (key != null) seen.add(key);
        all.push(item);
        added++;
      }
    }
    if (added === 0 || Array.isArray(data) || data?.has_more === false) break;
    if (data?.has_more === undefined && typeof data?.total === 'number' && all.length >= data.total) break;
    if (data?.has_more === undefined && typeof data?.total !== 'number' && items.length < limit) break;
    offset += items.length;
  }
  return { data: all };
}
