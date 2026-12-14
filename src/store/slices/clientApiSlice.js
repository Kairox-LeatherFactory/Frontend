import { apiSlice } from './apiSlice';

export const entryApiSlice = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    // --- CLIENTS & ORDERS ---
    getClients: builder.query({
      query: (includeInactive = true) => `/api/v1/clients${includeInactive ? '?include_inactive=true' : ''}`,
      transformResponse: (response) => Array.isArray(response) ? response : (response?.items || response?.clients || []),
      providesTags: ['Clients'],
    }),
    getClientsPage: builder.query({
      query: ({ includeInactive = true, limit = 9, offset = 0 } = {}) => {
        const qs = new URLSearchParams();
        if (includeInactive) qs.set('include_inactive', 'true');
        qs.set('limit', String(limit));
        qs.set('offset', String(offset));
        return `/api/v1/clients?${qs.toString()}`;
      },
      transformResponse: (response) => {
        if (Array.isArray(response)) {
          return { items: response, total: response.length, has_more: false };
        }
        const items = response?.items || response?.clients || [];
        return {
          items,
          total: typeof response?.total === 'number' ? response.total : items.length,
          has_more: typeof response?.has_more === 'boolean' ? response.has_more : false,
        };
      },
      providesTags: ['Clients'],
    }),
    
    createClient: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/clients',
        method: 'POST',
        body: payload,
      }),
      invalidatesTags: ['Clients'],
    }),

    updateClient: builder.mutation({
      query: ({ id, ...payload }) => ({
        url: `/api/v1/clients/${encodeURIComponent(id)}`,
        method: 'PATCH',
        body: payload,
      }),
      invalidatesTags: ['Clients'],
    }),

    deleteClient: builder.mutation({
      query: (clientId) => ({
        url: `/api/v1/clients/${encodeURIComponent(clientId)}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Clients'],
    }),

    getClientOrders: builder.query({
      query: (clientId) => `/api/v1/clients/${encodeURIComponent(clientId)}/orders`,
      transformResponse: (response) => Array.isArray(response) ? response : (response?.items || response?.orders || []),
      providesTags: (_result, _error, clientId) => [{ type: 'ClientOrders', id: clientId }],
    }),

    addClientOrder: builder.mutation({
      query: ({ clientId, payload }) => ({
        url: `/api/v1/clients/${encodeURIComponent(clientId)}/orders`,
        method: 'POST',
        body: payload,
      }),
      invalidatesTags: (_result, _error, { clientId }) => [
        { type: 'ClientOrders', id: clientId },
        'Clients',
      ],
    }),

    // --- PRODUCTION ENTRY DATA ---
    getOperations: builder.query({
      query: () => '/api/v1/production/operations',
      providesTags: ['Operations'],
    }),

    getEvents: builder.query({
      query: () => '/api/v1/production/events',
      providesTags: ['Events'],
    }),

    addScanEvent: builder.mutation({
      query: (payload) => {
        const logPayload = {
          screen_context: 'PIPELINE',
          actor: {
            employee_id: payload.employee_id
          },
          targets: {
            sku_id: payload.sku_id,
            piece_seqs: payload.piece_seqs || []
          },
          work_date: payload.work_date
        };
        return {
          url: '/api/v1/production/log',
          method: 'POST',
          body: logPayload,
        };
      },
      invalidatesTags: ['Events', 'Piece'],
    }),
  }),
});

export const {
  useGetClientsQuery,
  useGetClientsPageQuery,
  useCreateClientMutation,
  useUpdateClientMutation,
  useDeleteClientMutation,
  useGetClientOrdersQuery,
  useAddClientOrderMutation,
  useGetOperationsQuery,
  useLazyGetOperationsQuery,
  useGetEventsQuery,
  useAddScanEventMutation,
} = entryApiSlice;
