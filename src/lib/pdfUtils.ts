import type { jsPDF as JsPDFType } from 'jspdf';
import type { CertificateTemplateSettings, Team, TeamMember } from '../shared/types.ts';
import { generateQrDataUrl, triggerBlobDownload } from './qrUtils.ts';
export { generateQrDataUrl, triggerBlobDownload };

function detectJsPdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  const lower = dataUrl.slice(0, 40).toLowerCase();
  if (lower.includes('image/jpeg') || lower.includes('image/jpg')) return 'JPEG';
  if (lower.includes('image/webp')) return 'WEBP';
  return 'PNG';
}

export async function buildStudentCertificatePdf(
  student: TeamMember,
  team: Team,
  settings: CertificateTemplateSettings,
): Promise<JsPDFType> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = 297;
  const h = 210;

  if (settings.backgroundDataUrl) {
    try {
      doc.addImage(
        settings.backgroundDataUrl,
        detectJsPdfImageFormat(settings.backgroundDataUrl),
        0,
        0,
        w,
        h,
      );
    } catch {
      drawFrame(doc, w, h, settings);
    }
  } else {
    drawFrame(doc, w, h, settings);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(2, 132, 199);
  doc.text(settings.clubName.toUpperCase(), w / 2, 29, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.eventName || 'Project Expo 2027', w / 2, 35, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(settings.issuerLine, w / 2, 40.5, { align: 'center' });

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
  const semTag = team.semester ? `Sem ${team.semester} · ` : '';
  const subjTag = team.subjectCode ? `${team.subjectCode} (${team.subject})` : team.subject;
  const details = `${student.studentCode} · ${student.department} (${student.section}) · ${semTag}${subjTag}`;
  doc.text(doc.splitTextToSize(details, 220), w / 2, 110, { align: 'center' });

  const project = `Team "${team.teamName}" — Project: "${team.projectTitle}"`;
  doc.text(doc.splitTextToSize(project, 215), w / 2, 119, { align: 'center' });

  doc.setFontSize(11);
  doc.setTextColor(71, 85, 105);
  doc.text(doc.splitTextToSize(settings.bodyText, 210), w / 2, 132, { align: 'center' });

  const sigs = settings.signatories.length
    ? settings.signatories.slice(0, 3)
    : [
        { id: 'd1', name: 'Innovedge Club', title: 'Organizer', organization: 'Project Expo 2027' },
      ];

  const spacing = Math.min(90, 190 / sigs.length);
  const startX = w / 2 - ((sigs.length - 1) * spacing) / 2;
  sigs.forEach((sig, i) => {
    const cx = startX + i * spacing;
    if (sig.signatureDataUrl) {
      try {
        doc.addImage(
          sig.signatureDataUrl,
          detectJsPdfImageFormat(sig.signatureDataUrl),
          cx - 18,
          148,
          36,
          13,
        );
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

function parseHexRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function drawFrame(doc: JsPDFType, w: number, h: number, settings: CertificateTemplateSettings): void {
  const [pr, pg, pb] = parseHexRgb(settings.primaryColor, [15, 23, 42]);
  const [ar, ag, ab] = parseHexRgb(settings.accentColor, [2, 132, 199]);
  doc.setFillColor(250, 251, 252);
  doc.rect(0, 0, w, h, 'F');
  doc.setDrawColor(pr, pg, pb);
  doc.setLineWidth(1.4);
  doc.rect(10, 10, w - 20, h - 20);
  doc.setDrawColor(ar, ag, ab);
  doc.setLineWidth(0.45);
  doc.rect(14, 14, w - 28, h - 28);
  doc.setDrawColor(pr, pg, pb);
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
  doc.save(`Project_Expo_2027_${student.studentCode}_${student.fullName.replace(/\W+/g, '_')}.pdf`);
}

export interface CertificateZipProgress {
  stage: 'generating' | 'compressing';
  completed: number;
  total: number;
  percent: number;
}

function yieldFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return Promise.resolve();
}

export async function downloadTeamCertificatesZip(
  teams: Array<Team & { members: TeamMember[] }>,
  settings: CertificateTemplateSettings,
  onProgress?: (info: CertificateZipProgress) => void,
): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const total = teams.reduce((sum, t) => sum + t.members.length, 0);
  let completed = 0;

  onProgress?.({ stage: 'generating', completed: 0, total, percent: 0 });
  await yieldFrame();

  for (const t of teams) {
    for (const m of t.members) {
      const doc = await buildStudentCertificatePdf(m, t, settings);
      zip.file(
        `${t.teamCode}_${t.teamName.replace(/\W+/g, '_')}/${m.studentCode}_${m.fullName.replace(/\W+/g, '_')}.pdf`,
        doc.output('arraybuffer'),
      );
      completed += 1;
      onProgress?.({
        stage: 'generating',
        completed,
        total,
        percent: total > 0 ? Math.round((completed / total) * 100) : 100,
      });
      await yieldFrame();
    }
  }

  onProgress?.({ stage: 'compressing', completed, total, percent: 0 });
  const content = await zip.generateAsync({ type: 'blob' }, (metadata) => {
    onProgress?.({
      stage: 'compressing',
      completed,
      total,
      percent: Math.round(metadata.percent),
    });
  });
  triggerBlobDownload(content, `Project_Expo_2027_Approved_Certificates.zip`);
}

export interface AttendancePdfRow {
  studentId?: string;
  teamCode: string;
  teamName: string;
  fullName: string;
  studentCode: string;
  department: string;
  academicYear?: number;
  semester?: number;
  section: string;
  subjectCode?: string;
  subject: string;
  className: string;
  roomNo: string;
  markedAt: string;
}

export async function downloadAttendancePdf(title: string, rows: AttendancePdfRow[]): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(`Project Expo 2027 — Marked Present Attendance List`, 14, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${title}  |  Total Present: ${rows.length}  |  Generated: ${new Date().toLocaleString()}`, 14, 22);

  autoTable(doc, {
    startY: 28,
    showHead: 'everyPage',
    head: [['#', 'Team Name', 'Student Name', 'USN / ID', 'Dept', 'Sem', 'Sec', 'Subject', 'Room No', 'Time']],
    body: rows.map((r, i) => [
      String(i + 1),
      `${r.teamName} (${r.teamCode})`,
      r.fullName,
      r.studentCode,
      r.department,
      r.semester ? String(r.semester) : '—',
      r.section,
      r.subjectCode || r.subject,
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

  doc.save(`Project_Expo_2027_Present_Attendance.pdf`);
}

export async function downloadRoomAllocationPdf(
  rooms: Array<{ roomNo: string; building: string; floor: string; capacity: number; teams: Team[] }>,
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('Project Expo 2027 — Room Allocation Schedule', 14, 18);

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

  doc.save('Project_Expo_2027_Room_Allocation.pdf');
}

export async function downloadEvaluationResultsPdf(
  rows: Array<{
    officialRank?: number | null;
    teamCode: string;
    teamName: string;
    department: string;
    semester?: number;
    section: string;
    subjectCode?: string;
    subject?: string;
    roomNo: string;
    judge1Score?: { judgeName: string; totalScore: number | null; maxTotal: number } | null;
    judge2Score?: { judgeName: string; totalScore: number | null; maxTotal: number } | null;
    finalScore?: number | null;
    isFinalPublished?: boolean;
    avgScore: number;
    maxTotal: number;
    status?: string;
    details?: Array<{ judgeName: string; totalScore: number; maxTotal: number }>;
  }>,
  roundName = 'Main Project Evaluation',
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('Project Expo 2027 — Official Dual-Judge Marks & Rankings', 14, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${roundName} · Generated ${new Date().toLocaleDateString()}`, 14, 24);

  const fmtSlot = (slot?: { judgeName: string; totalScore: number | null; maxTotal: number } | null) =>
    slot
      ? slot.totalScore !== null
        ? `${slot.judgeName}: ${slot.totalScore}/${slot.maxTotal}`
        : `${slot.judgeName}: Pending`
      : '—';

  const body = rows.map((r) => {
    const published =
      r.isFinalPublished !== undefined ? r.isFinalPublished : r.status === 'COMPLETED';
    const statusLabel =
      r.status === 'COMPLETED'
        ? 'Fully Evaluated'
        : r.status === 'PARTIALLY_EVALUATED'
          ? 'Partially Evaluated'
          : r.status === 'UNASSIGNED'
            ? 'Unassigned'
            : 'Pending';
    const finalDisplay = published
      ? `${r.finalScore ?? r.avgScore}/${r.maxTotal}`
      : 'Pending';
    const academicCol = [
      `${r.department}-${r.section}`,
      r.semester ? `Sem ${r.semester}` : '',
      r.subjectCode || r.subject || '',
    ]
      .filter(Boolean)
      .join(' · ');
    return [
      published && r.officialRank !== null && r.officialRank !== undefined ? `#${r.officialRank}` : '—',
      `${r.teamCode} · ${r.teamName}`,
      academicCol,
      r.roomNo,
      r.judge1Score ? fmtSlot(r.judge1Score) : r.details?.[0] ? `${r.details[0].judgeName}: ${r.details[0].totalScore}/${r.details[0].maxTotal}` : '—',
      r.judge2Score ? fmtSlot(r.judge2Score) : r.details?.[1] ? `${r.details[1].judgeName}: ${r.details[1].totalScore}/${r.details[1].maxTotal}` : '—',
      finalDisplay,
      statusLabel,
    ];
  });

  autoTable(doc, {
    startY: 30,
    showHead: 'everyPage',
    head: [['Rank', 'Team', 'Cohort (Dept · Sem · Subj)', 'Room', 'Judge 1', 'Judge 2', 'Final Avg', 'Status']],
    body,
    theme: 'grid',
    headStyles: { fillColor: [20, 36, 66], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
  });

  doc.save('Project_Expo_2027_Evaluation_Results.pdf');
}
