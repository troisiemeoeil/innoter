import { TRAILER, grossWeightT, totalHeightM } from '@/mock-data/module-loads';
import { fmtDuration, fmtSigned, fmtTime } from './engine';
import type { DeliveryRecord } from './types';

// The built-in PDF fonts only cover Latin-1.
const safe = (s: string) =>
   s
      .replace(/₂/g, '2')
      .replace(/[–—−]/g, '-')
      .replace(/×/g, 'x')
      .replace(/…/g, '...')
      .replace(/[^\x00-\xff]/g, '');

export interface MapImage {
   dataUrl: string;
   width: number;
   height: number;
}

export function recordRows(r: DeliveryRecord): [string, string, string, string][] {
   const plannedDur = r.planned.etaMin - r.planned.departureMin;
   const actualDur = r.actual.arrivalMin - r.actual.departureMin;
   const diff = (a: number, p: number, unit: string, digits = 0) => {
      const d = a - p;
      const v = Math.abs(d).toFixed(digits);
      return `${d > 0 ? '+' : d < 0 ? '−' : '±'}${v} ${unit}`;
   };
   return [
      ['Departure', fmtTime(r.planned.departureMin), fmtTime(r.actual.departureMin), '±0 min'],
      [
         'Arrival at site',
         fmtTime(r.planned.etaMin),
         fmtTime(r.actual.arrivalMin),
         fmtSigned(r.actual.arrivalMin - r.planned.etaMin),
      ],
      [
         'Duration',
         fmtDuration(plannedDur),
         fmtDuration(actualDur),
         fmtSigned(actualDur - plannedDur),
      ],
      [
         'Distance',
         `${r.planned.distanceKm.toFixed(1)} km`,
         `${r.actual.distanceKm.toFixed(1)} km`,
         diff(r.actual.distanceKm, r.planned.distanceKm, 'km', 1),
      ],
      [
         'Fuel',
         `${Math.round(r.planned.fuelL)} L`,
         `${Math.round(r.actual.fuelL)} L`,
         diff(r.actual.fuelL, r.planned.fuelL, 'L'),
      ],
      [
         'CO₂',
         `${Math.round(r.planned.co2Kg)} kg`,
         `${Math.round(r.actual.co2Kg)} kg`,
         diff(r.actual.co2Kg, r.planned.co2Kg, 'kg'),
      ],
   ];
}

export function slotVerdict(r: DeliveryRecord): string {
   const a = r.actual.arrivalMin;
   if (a < r.slotStartMin) return `${fmtDuration(r.slotStartMin - a)} before the slot opened`;
   if (a > r.slotEndMin) return `${fmtDuration(a - r.slotEndMin)} after the slot closed`;
   return 'within the site slot';
}

export async function exportRecordPdf(record: DeliveryRecord, map: MapImage | null) {
   const { jsPDF } = await import('jspdf');
   const doc = new jsPDF({ unit: 'mm', format: 'a4' });
   const M = 15;
   const W = 210 - M * 2;
   let y = M;

   const ensure = (h: number) => {
      if (y + h > 297 - M) {
         doc.addPage();
         y = M;
      }
   };
   const heading = (text: string) => {
      ensure(14);
      y += 4;
      doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(20);
      doc.text(safe(text), M, y);
      y += 2;
      doc.setDrawColor(200).line(M, y, M + W, y);
      y += 5;
   };
   const paragraph = (text: string, indent = 0) => {
      doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(40);
      const lines = doc.splitTextToSize(safe(text), W - indent) as string[];
      ensure(lines.length * 4.4);
      doc.text(lines, M + indent, y);
      y += lines.length * 4.4;
   };
   const table = (cols: number[], rows: string[][], header: string[]) => {
      const draw = (cells: string[], bold: boolean) => {
         doc.setFont('helvetica', bold ? 'bold' : 'normal')
            .setFontSize(9)
            .setTextColor(bold ? 90 : 30);
         const wrapped = cells.map((c, i) => doc.splitTextToSize(safe(c), cols[i] - 3) as string[]);
         const h = Math.max(...wrapped.map((w) => w.length)) * 4.2 + 2.4;
         ensure(h);
         let x = M;
         wrapped.forEach((w, i) => {
            doc.text(w, x + 1, y + 3.6);
            x += cols[i];
         });
         y += h;
         doc.setDrawColor(225).line(M, y, M + W, y);
      };
      draw(header, true);
      rows.forEach((r) => draw(r, false));
      y += 2;
   };

   // Header
   doc.setFont('helvetica', 'bold').setFontSize(17).setTextColor(15);
   doc.text('Delivery record', M, y + 5);
   doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(110);
   doc.text(safe(`Record ${record.id}`), M + W, y + 2, { align: 'right' });
   doc.text(safe(`Generated ${new Date().toLocaleString('en-GB')}`), M + W, y + 6.5, {
      align: 'right',
   });
   y += 11;
   doc.setFontSize(11).setTextColor(40);
   doc.text(safe(`${record.moduleName} (${record.moduleId})`), M, y);
   y += 6;
   paragraph(
      `Supplier: ${record.supplier}   ·   Transporter: ${record.transporter}   ·   Scheduled: ${record.scheduledDate}`
   );
   paragraph(`From: ${record.origin}   ·   To: construction site, Kokkola`);
   paragraph(
      `Load: ${record.load.lengthM} x ${record.load.widthM} x ${record.load.heightM} m, ${record.load.weightT} t on ${TRAILER.name.toLowerCase()}. Total height ${totalHeightM(record.load).toFixed(1)} m, gross weight ${grossWeightT(record.load).toFixed(1)} t.`
   );
   paragraph(
      `Site slot ${fmtTime(record.slotStartMin)}-${fmtTime(record.slotEndMin)}: the truck arrived ${slotVerdict(record)}.`
   );

   heading('Plan against actual');
   table(
      [46, 44, 44, 46],
      [
         [
            'Route',
            `${record.planned.label} via ${record.planned.summary}`,
            record.actual.replans > 0
               ? `Re-planned ${record.actual.replans} time${record.actual.replans > 1 ? 's' : ''} en route`
               : 'As planned',
            '',
         ],
         ...recordRows(record),
      ],
      ['', 'Planned', 'Actual', 'Difference']
   );

   if (map) {
      const h = Math.min(95, (W * map.height) / map.width);
      const w = (h * map.width) / map.height;
      heading('Route driven against plan');
      ensure(h + 8);
      doc.addImage(map.dataUrl, 'JPEG', M, y, w, h);
      y += h + 4;
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(110);
      doc.text(
         'Green: route driven.   Blue dashed: planned route.   Orange: stops.   Red: incidents.',
         M,
         y
      );
      y += 4;
   }

   heading('Stops');
   if (record.stops.length === 0) paragraph('No stops recorded.');
   else
      table(
         [26, 110, 44],
         record.stops.map((s) => [fmtTime(s.atMin), s.label, fmtDuration(s.durationMin)]),
         ['Time', 'Stop', 'Duration']
      );

   heading('Incidents along the route');
   if (record.alerts.length === 0) paragraph('No incidents reported.');
   else
      table(
         [26, 40, 84, 30],
         record.alerts.map((a) => [
            fmtTime(a.spawnedAtMin),
            a.title,
            a.detail,
            a.status === 'avoided' ? 'Avoided' : a.status === 'passed' ? 'Driven through' : 'Open',
         ]),
         ['Reported', 'Incident', 'Detail', 'Outcome']
      );

   heading('Site notifications');
   if (record.notifications.length === 0) paragraph('No notifications sent.');
   else
      table(
         [26, 30, 124],
         record.notifications.map((n) => [
            fmtTime(n.atMin),
            n.kind === 'auto' ? 'Automatic' : 'Manual',
            n.text,
         ]),
         ['Time', 'Type', 'Message']
      );

   ensure(34);
   y += 14;
   doc.setDrawColor(120);
   doc.line(M, y, M + 75, y);
   doc.line(M + W - 75, y, M + W, y);
   doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(110);
   doc.text('Driver', M, y + 4);
   doc.text('Received at site', M + W - 75, y + 4);
   y += 12;
   doc.text('Transport data in this record comes from the Innoter logistics simulation.', M, y);

   doc.save(`delivery-record-${record.id}.pdf`);
}
