import QRCode from 'qrcode';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import JSZip from 'jszip';
import type { CertificateTemplateSettings, Team, TeamMember } from '../shared/types.ts';

export async function generateQrDataUrl(value: string, width = 360): Promise<string> {
  return QRCode.toDataURL(value, {
    width,
    margin: 1,
    color: { dark: '#0B1221', light: '#FFFFFF' },
    errorCorrectionLevel: 'M',
  });
}

export async function buildStudentCertificatePdf(
  student: TeamMember,
  team: Team,
  settings: CertificateTemplateSettings,
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = 297;
  const h = 210;

  if (settings.backgroundDataUrl) {
    try {
      doc.addImage(settings.backgroundDataUrl, 'PNG', 0, 0, w, h);
    } catch {
      drawFrame(doc, w, h, settings);
    }
  } else {
    drawFrame(doc, w, h, settings);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(2, 132, 199);
  doc.text(settings.clubName.toUpperCase(), w / 2, 32, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(settings.issuerLine, w / 2, 38, { align: 'center' });

  doc.setFont('times', 'bold');
  doc.setFontSize(34);
  doc.setTextColor(15, 23, 42);
  doc.text('Certificate of Participation', w / 2, 57, { align: 'center' });

  doc.setDrawColor(2, 132, 199);
  doc.setLineWidth(0.7);
  doc.line(w / 2 - 42, 64, w / 2 + 42, 64);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(71, 85, 105);
  doc.text('This certifies that', w / 2, 78, { align: 'center' });

  doc.setFont('times', 'bold');
  doc.setFontSize(30);
  doc.setTextColor(15, 23, 42);
  doc.text(student.fullName, w / 2, 94, { align: 'center' });

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(w / 2 - 66, 99, w / 2 + 66, 99);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11.5);
  doc.setTextColor(51, 65, 85);
  const details = `${student.studentCode} · ${student.department} (${student.section}) · ${student.className}`;
  doc.text(details, w / 2, 110, { align: 'center' });

  const project = `Team "${team.teamName}" — Project: "${team.projectTitle}"`;
  doc.text(doc.splitTextToSize(project, 215), w / 2, 119, { align: 'center' });

  doc.setFontSize(11);
  doc.setTextColor(71, 85, 105);
  doc.text(doc.splitTextToSize(settings.bodyText, 210), w / 2, 132, { align: 'center' });

  const sigs = settings.signatories.length
    ? settings.signatories.slice(0, 3)
    : [
        { id: 'd1', name: 'Dr Denny Andrews', title: 'Faculty Coordinator', organization: 'Innovedge Club' },
        { id: 'd2', name: 'Dr Bhavya', title: 'Faculty Coordinator', organization: 'Innovedge Club' },
      ];

  const spacing = Math.min(90, 190 / sigs.length);
  const startX = w / 2 - ((sigs.length - 1) * spacing) / 2;
  sigs.forEach((sig, i) => {
    const cx = startX + i * spacing;
    if (sig.signatureDataUrl) {
      try {
        doc.addImage(sig.signatureDataUrl, 'PNG', cx - 18, 148, 36, 13);
      } catch {
        // skip invalid image
      }
    }
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.35);
    doc.line(cx - 28, 165, cx + 28, 165);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(sig.name, cx, 171, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(sig.title, cx, 175.5, { align: 'center' });
    if (sig.organization) doc.text(sig.organization, cx, 180, { align: 'center' });
  });

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`ID: ${team.teamCode}-${student.studentCode}`, 20, h - 16);
  doc.text(
    `Issued: ${(team.certificateApprovedAt || new Date().toISOString()).slice(0, 10)}`,
    w - 20,
    h - 16,
    { align: 'right' },
  );

  return doc;
}

function drawFrame(doc: jsPDF, w: number, h: number, settings: CertificateTemplateSettings): void {
  doc.setFillColor(250, 251, 252);
  doc.rect(0, 0, w, h, 'F');
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1.4);
  doc.rect(10, 10, w - 20, h - 20);
  doc.setDrawColor(settings.accentColor === '#0284C7' ? 2 : 14, 132, 199);
  doc.setLineWidth(0.45);
  doc.rect(14, 14, w - 28, h - 28);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.9);
  const s = 12;
  doc.line(17, 17, 17 + s, 17);
  doc.line(17, 17, 17, 17 + s);
  doc.line(w - 17, 17, w - 17 - s, 17);
  doc.line(w - 17, 17, w - 17, 17 + s);
  doc.line(17, h - 17, 17 + s, h - 17);
  doc.line(17, h - 17, 17, h - 17 - s);
  doc.line(w - 17, h - 17, w - 17 - s, h - 17);
  doc.line(w - 17, h - 17, w - 17, h - 17 - s);
}

export async function downloadStudentCertificatePdf(
  student: TeamMember,
  team: Team,
  settings: CertificateTemplateSettings,
): Promise<void> {
  const doc = await buildStudentCertificatePdf(student, team, settings);
  doc.save(`Innovnexus_${student.studentCode}_${student.fullName.replace(/\W+/g, '_')}.pdf`);
}

export async function downloadTeamCertificatesZip(
  teams: Array<Team & { members: TeamMember[] }>,
  settings: CertificateTemplateSettings,
): Promise<void> {
  const zip = new JSZip();
  for (const t of teams) {
    for (const m of t.members) {
      const doc = await buildStudentCertificatePdf(m, t, settings);
      zip.file(
        `${t.teamCode}_${t.teamName.replace(/\W+/g, '_')}/${m.studentCode}_${m.fullName.replace(/\W+/g, '_')}.pdf`,
        doc.output('arraybuffer'),
      );
    }
  }
  const content = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(content, `Innovnexus_Approved_Certificates.zip`);
}

export interface AttendancePdfRow {
  teamCode: string;
  teamName: string;
  fullName: string;
  studentCode: string;
  department: string;
  section: string;
  subject: string;
  className: string;
  roomNo: string;
  markedAt: string;
}

export function downloadAttendancePdf(title: string, rows: AttendancePdfRow[]): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(`Innovnexus — Marked Present Attendance List`, 14, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${title}  |  Total Present: ${rows.length}  |  Generated: ${new Date().toLocaleString()}`, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [['#', 'Team Name', 'Student Name', 'USN / ID', 'Dept', 'Sec', 'Subject', 'Class', 'Room No', 'Time']],
    body: rows.map((r, i) => [
      String(i + 1),
      `${r.teamName} (${r.teamCode})`,
      r.fullName,
      r.studentCode,
      r.department,
      r.section,
      r.subject,
      r.className,
      r.roomNo,
      r.markedAt ? new Date(r.markedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5, halign: 'left' },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59], cellPadding: 2.5 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      4: { cellWidth: 16 },
      5: { cellWidth: 12, halign: 'center' },
      8: { cellWidth: 20, halign: 'center' },
      9: { cellWidth: 20, halign: 'center' },
    },
  });

  doc.save(`Innovnexus_Present_Attendance.pdf`);
}

export function downloadRoomAllocationPdf(
  rooms: Array<{ roomNo: string; building: string; floor: string; capacity: number; teams: Team[] }>,
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('Innovnexus — Room Allocation Schedule', 14, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Innovedge Club Project Expo · Generated ${new Date().toLocaleDateString()}`, 14, 24);

  const body: string[][] = [];
  for (const r of rooms) {
    if (r.teams.length === 0) {
      body.push([`${r.roomNo} (${r.building}, ${r.floor})`, `0/${r.capacity}`, '—', 'Empty', '—']);
    } else {
      r.teams.forEach((t, i) => {
        body.push([
          i === 0 ? `${r.roomNo}\n${r.building}, ${r.floor}` : '',
          i === 0 ? `${r.teams.length}/${r.capacity}` : '',
          `${t.teamCode} · ${t.department}-${t.section}`,
          t.teamName,
          t.projectTitle,
        ]);
      });
    }
  }

  autoTable(doc, {
    startY: 30,
    head: [['Room No', 'Load', 'Team ID / Dept', 'Team Name', 'Project Title']],
    body,
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
  });

  doc.save('Innovnexus_Room_Allocation.pdf');
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
