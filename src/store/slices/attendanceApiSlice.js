import { apiSlice, fetchAllEmployees } from './apiSlice';
export const attendanceApiSlice = 
apiSlice.injectEndpoints({
    endpoints:(builder)=>({
        // 1. Get My Status
    getMyStatus: builder.query({
      query: () => '/api/v1/attendance/me',
      providesTags: ['Attendance']
    }),

    // 2. Get My History (with limit + offset)
    getMyHistory: builder.query({
      query: ({ start, end, limit = 10, offset = 0 }) => {
        const qs = new URLSearchParams();
        if (start) qs.set('start', start);
        if (end) qs.set('end', end);
        qs.set('limit', String(limit));
        qs.set('offset', String(offset));
        return `/api/v1/attendance/me?${qs.toString()}`;
      },
      transformResponse: (res) => {
        if (Array.isArray(res)) {
          return { items: res, total: res.length, has_more: false };
        }
        const items = res?.items || res?.history || res?.data || [];
        return {
          items,
          total: typeof res?.total === 'number' ? res.total : items.length,
          has_more: typeof res?.has_more === 'boolean' ? res.has_more : false,
        };
      },
      providesTags: ['Attendance']
    }),

    // 3. Self Check-In
    checkIn: builder.mutation({
      query: () => ({
        url: '/api/v1/attendance/check-in',
        method: 'POST',
        body: {}
      }),
      invalidatesTags: ['Attendance'],
    }),

    // 4. Self Check-Out
    checkOut: builder.mutation({
      query: () => ({
        url: '/api/v1/attendance/check-out',
        method: 'POST',
        body: {}
      }),
      invalidatesTags: ['Attendance']
    }),
  
// 5. Get All Employees (For Floor Command)
    getEmployees: builder.query({
      queryFn: (_arg, _queryApi, _extraOptions, fetchWithBQ) => fetchAllEmployees(fetchWithBQ),
      providesTags: ['Employee']
    }),
    // 5b. Server-side paginated Employees (10 per page: limit + offset)
    getEmployeesPage: builder.query({
      query: ({ limit = 10, offset = 0 } = {}) => {
        const qs = new URLSearchParams();
        qs.set('limit', String(limit));
        qs.set('offset', String(offset));
        return `/api/v1/employees?${qs.toString()}`;
      },
      transformResponse: (res, _meta, arg) => {
        if (Array.isArray(res)) {
          return { items: res, total: res.length, has_more: false };
        }
        const items = res?.items || [];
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
      providesTags: ['Employee']
    }),
    // 6. Get Today's Overall Attendance (For Floor Command & HR)
    getAttendanceToday: builder.query({
      query: () => '/api/v1/attendance/today',
      providesTags: ['Attendance']
    }),
    // 6b. Server-side paginated Today's Attendance (10 per scroll: limit + offset)
    getAttendanceTodayPage: builder.query({
      query: ({ limit = 10, offset = 0 } = {}) => {
        const qs = new URLSearchParams();
        qs.set('limit', String(limit));
        qs.set('offset', String(offset));
        return `/api/v1/attendance/today?${qs.toString()}`;
      },
      transformResponse: (res) => {
        if (Array.isArray(res)) {
          return { items: res, total: res.length, has_more: false };
        }
        const items = res?.items || res?.roster || res?.data || [];
        return {
          items,
          total: typeof res?.total === 'number' ? res.total : items.length,
          has_more: typeof res?.has_more === 'boolean' ? res.has_more : false,
        };
      },
      providesTags: ['Attendance']
    }),
    // // 7. Get Attendance Config
    // getAttendanceConfig: builder.query({
    //   query: () => '/api/v1/attendance/config',
 
    // }),
    // updateAttendanceConfig: builder.mutation({
    //   query: (body) => ({
    //     url: '/api/v1/attendance/config',
    //     method: 'PATCH',
    //     body,
    //   }),
    // }),
    // 8. Floor Command Barcode Scan Check-In
    scanCheckIn: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/attendance/scan-check-in',
        method: 'POST',
        body: payload
      }),
      invalidatesTags: ['Attendance']
    }),

    // 9. Add New Employee
    addEmployee: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/employees',
        method: 'POST',
        body: payload
      }),
      invalidatesTags: ['Employee']
    }),

    // 10. Proxy Check-In (Bulk)
    proxyCheckIn: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/attendance/proxy/check-in',
        method: 'POST',
        body: payload
      }),
      invalidatesTags: ['Attendance']
    }),

    // 11. Proxy Check-Out (Bulk)
    proxyCheckOut: builder.mutation({
      query: (payload) => ({
        url: '/api/v1/attendance/proxy/check-out',
        method: 'POST',
        body: payload
      }),
      invalidatesTags: ['Attendance']
    }),

    // 12. Correct Attendance / Re-allocate (PATCH)
    updateAttendance: builder.mutation({
      query: ({ id, ...patch }) => ({
        url: `/api/v1/attendance/${id}`,
        method: 'PATCH',
        body: patch
      }),
      invalidatesTags: ['Attendance']
    }),

    // 13. Hard Delete Attendance
    deleteAttendance: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/api/v1/attendance/${id}?reason=${encodeURIComponent(reason)}`,
        method: 'DELETE'
      }),
      invalidatesTags: ['Attendance']
    }),
    }),
    overrideExisting: true
})
export const {
     useGetMyStatusQuery, 
  useGetMyHistoryQuery, 
  useCheckInMutation, 
  useCheckOutMutation,
  useGetEmployeesQuery,
  useGetEmployeesPageQuery,
  useGetAttendanceTodayQuery,
  useGetAttendanceTodayPageQuery,
  useLazyGetAttendanceTodayQuery,
  useGetAttendanceConfigQuery,
  useUpdateAttendanceConfigMutation,
  useScanCheckInMutation,
  useAddEmployeeMutation,
  useProxyCheckInMutation,
  useProxyCheckOutMutation,
  useUpdateAttendanceMutation,
  useDeleteAttendanceMutation,
}=attendanceApiSlice