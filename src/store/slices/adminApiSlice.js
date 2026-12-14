import { apiSlice, fetchAllEmployees } from './apiSlice';

export const adminApiSlice = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getUsers: builder.query({
      query: () => '/api/v1/users',
      transformResponse: (res) => {
        if (Array.isArray(res)) return res;
        return res?.items || res?.users || res?.data || [];
      },
      providesTags: ['Users'],
    }),
    getUsersPage: builder.query({
      query: ({ limit = 10, offset = 0 } = {}) => {
        const qs = new URLSearchParams();
        qs.set('limit', String(limit));
        qs.set('offset', String(offset));
        return `/api/v1/users?${qs.toString()}`;
      },
      transformResponse: (res, _meta, arg) => {
        if (Array.isArray(res)) {
          return { items: res, total: res.length, has_more: false };
        }
        const items = res?.items || res?.users || res?.data || [];
        const total = typeof res?.total === 'number' ? res.total : items.length;
        const limit = arg?.limit ?? 10;
        const hasMore =
          typeof res?.has_more === 'boolean'
            ? res.has_more
            : (typeof res?.total === 'number' ? items.length < res.total : items.length >= limit);
        return {
          items,
          total,
          has_more: hasMore,
        };
      },
      providesTags: ['Users'],
    }),
    getEmployees: builder.query({
      queryFn: (_arg, _queryApi, _extraOptions, fetchWithBQ) => fetchAllEmployees(fetchWithBQ),
      providesTags: ['Employees'],
    }),
    getEmployee: builder.query({
      query: (id) => `/api/v1/employees/${id}`,
      providesTags: (result, error, id) => [{ type: 'Employees', id }],
    }),
    createUser: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/users',
        method: 'POST',
        body: payload,
      }),
      invalidatesTags: ['Users'],
    }),
    createEmployee: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/employees',
        method: 'POST',
        body: payload,
      }),
      invalidatesTags: ['Employees'],
    }),
    patchEmployeeBarcode: builder.mutation({
      query: ({ employeeId, action }) => ({
        url: `/api/v1/employees/${employeeId}/barcode`,
        method: 'PATCH',
        body: { action },
      }),
      invalidatesTags: ['Employees'],
    }),
    updateEmployee: builder.mutation({
      query: ({ id, ...patch }) => ({
        url: `/api/v1/employees/${id}`,
        method: 'PATCH',
        body: patch,
      }),
      invalidatesTags: ['Employees'],
    }),
    deleteEmployee: builder.mutation({
      query: (id) => ({
        url: `/api/v1/employees/${id}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Employees'],
    }),
  }),
  overrideExisting: true,
});

export const {
  useGetUsersQuery,
  useGetUsersPageQuery,
  useGetEmployeesQuery,
  useLazyGetEmployeesQuery,
  useGetEmployeeQuery,
  useLazyGetEmployeeQuery,
  useCreateUserMutation,
  useCreateEmployeeMutation,
  usePatchEmployeeBarcodeMutation,
  useUpdateEmployeeMutation,
  useDeleteEmployeeMutation,
} = adminApiSlice;
