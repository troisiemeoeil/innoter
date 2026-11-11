import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DeliveryRecord } from '@/lib/logistics/types';

type LogisticsStore = {
   /** Completed deliveries. Persisted so each record can open in its own tab. */
   records: DeliveryRecord[];
   addRecord: (record: DeliveryRecord) => void;
   removeRecord: (id: string) => void;
};

export const useLogisticsStore = create<LogisticsStore>()(
   persist(
      (set) => ({
         records: [],
         addRecord: (record) => set((s) => ({ records: [record, ...s.records].slice(0, 25) })),
         removeRecord: (id) => set((s) => ({ records: s.records.filter((r) => r.id !== id) })),
      }),
      { name: 'innoter-delivery-records' }
   )
);
