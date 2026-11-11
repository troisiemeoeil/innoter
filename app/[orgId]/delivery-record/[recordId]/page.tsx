'use client';
import { useParams } from 'next/navigation';
import DeliveryRecordView from '@/components/common/logistics/delivery-record';

export default function DeliveryRecordPage() {
   const params = useParams<{ recordId: string }>();
   return <DeliveryRecordView recordId={params?.recordId ?? ''} />;
}
