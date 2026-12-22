import * as XLSX from 'xlsx';

export function exportToExcel(rows: Record<string, unknown>[], sheetName: string, fileName: string): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export interface ImportedTeamRow {
  teamName: string;
  projectTitle: string;
  department: string;
  section: string;
  subject: string;
  className: string;
  roomNo: string;
  studentCode: string;
  fullName: string;
  email: string;
  phone: string;
  isLeader: boolean;
}

export async function parseTeamsExcel(file: File): Promise<ImportedTeamRow[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  return raw
    .map((r) => {
      const get = (keys: string[]) => {
        for (const k of Object.keys(r)) {
          if (keys.includes(k.trim().toLowerCase())) return String(r[k] ?? '').trim();
        }
        return '';
      };
      const leaderStr = get(['isleader', 'leader', 'role']).toLowerCase();
      return {
        teamName: get(['teamname', 'team name', 'team']),
        projectTitle: get(['projecttitle', 'project title', 'project']),
        department: get(['department', 'dept']),
        section: get(['section', 'sec']) || 'A',
        subject: get(['subject', 'subj']) || 'Project Expo',
        className: get(['classname', 'class', 'cls']) || 'Final Year',
        roomNo: get(['roomno', 'room no', 'room']),
        studentCode: get(['studentcode', 'student id', 'usn', 'rollno']),
        fullName: get(['fullname', 'full name', 'name', 'student name']),
        email: get(['email', 'email address']),
        phone: get(['phone', 'mobile', 'contact']),
        isLeader: leaderStr === 'true' || leaderStr === 'yes' || leaderStr === '1' || leaderStr === 'leader',
      };
    })
    .filter((r) => r.teamName && r.studentCode && r.fullName && r.email);
}

export function downloadTeamImportTemplate(): void {
  exportToExcel(
    [
      {
        TeamName: 'Nova Spark',
        ProjectTitle: 'Smart Solar Tracker',
        Department: 'ECE',
        Section: 'A',
        Subject: 'Embedded Systems',
        Class: '6th Sem ECE-A',
        RoomNo: 'B-108',
        StudentCode: '1VE23EC099',
        FullName: 'Aarav Sharma',
        Email: 'aarav@campus.edu',
        Phone: '+91 90000 00001',
        IsLeader: 'yes',
      },
      {
        TeamName: 'Nova Spark',
        ProjectTitle: 'Smart Solar Tracker',
        Department: 'ECE',
        Section: 'A',
        Subject: 'Embedded Systems',
        Class: '6th Sem ECE-A',
        RoomNo: 'B-108',
        StudentCode: '1VE23EC100',
        FullName: 'Diya Patel',
        Email: 'diya@campus.edu',
        Phone: '+91 90000 00002',
        IsLeader: 'no',
      },
    ],
    'InnovnexusTeams',
    'Innovnexus_Teams_Template.xlsx',
  );
}
