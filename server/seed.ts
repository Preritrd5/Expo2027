import crypto from 'crypto';
import type { ExpoDatabase } from '../src/shared/types.ts';
import { hashPassword } from './auth.ts';

function demoHash(): string {
  return hashPassword(crypto.randomBytes(24).toString('hex'));
}

export function createSeedDatabase(): ExpoDatabase {
  const now = '2026-12-20T09:00:00.000Z';

  const users = [
    {
      id: 'usr_admin',
      email: 'admin@innovedge.edu',
      passwordHash: demoHash(),
      role: 'admin' as const,
      fullName: 'Dr Denny Andrews',
      phone: '+91 98450 10001',
      isDemo: true,
      isActive: true,
      createdAt: now,
    },
    {
      id: 'usr_student',
      email: 'ananya.rao@campus.edu',
      passwordHash: demoHash(),
      role: 'student' as const,
      fullName: 'Ananya Rao',
      phone: '+91 98450 60001',
      isDemo: true,
      isActive: true,
      createdAt: now,
    },
    {
      id: 'usr_volunteer',
      email: 'volunteer@innovedge.edu',
      passwordHash: demoHash(),
      role: 'volunteer' as const,
      fullName: 'Meera Nair',
      phone: '+91 98450 50001',
      isDemo: true,
      isActive: true,
      createdAt: now,
    },
    {
      id: 'usr_judge',
      email: 'elena.voss@panel.org',
      passwordHash: demoHash(),
      role: 'judge' as const,
      fullName: 'Elena Voss',
      phone: '+91 98450 30001',
      isDemo: true,
      isActive: true,
      createdAt: now,
    },
  ];

  const criteria = [
    { id: 'cr_1', name: 'Innovation', description: 'Originality and creative problem approach.', maxMarks: 20, sortOrder: 1 },
    { id: 'cr_2', name: 'Technical Depth', description: 'Implementation quality and working prototype.', maxMarks: 20, sortOrder: 2 },
    { id: 'cr_3', name: 'Presentation', description: 'Clarity of explanation and live demo.', maxMarks: 20, sortOrder: 3 },
    { id: 'cr_4', name: 'Problem Solving', description: 'Handling edge cases and real constraints.', maxMarks: 20, sortOrder: 4 },
    { id: 'cr_5', name: 'Practical Impact', description: 'Real-world usability and scalability.', maxMarks: 20, sortOrder: 5 },
  ];

  return {
    config: {
      title: 'Innovnexus',
      clubName: 'Innovedge Club',
      tagline: 'Annual Project Expo',
      coordinators: ['Dr Denny Andrews', 'Dr Bhavya'],
      eventDate: '2026-12-28',
      venue: 'Innovation Atrium & Block C Labs',
      description: 'Official project exhibition hosted by Innovedge Club where student teams present live engineering prototypes to industry judges.',
    },
    users,
    teams: [],
    members: [],
    rooms: [],
    judges: [],
    criteria,
    evaluations: [],
    certificateSettings: {
      eventName: 'Innovnexus Project Expo',
      clubName: 'Innovedge Club',
      issuerLine: 'Innovedge Club · Department Project Expo',
      bodyText: 'has successfully presented their engineering project at Innovnexus Project Expo organized by Innovedge Club.',
      primaryColor: '#0F172A',
      accentColor: '#0284C7',
      signatories: [
        {
          id: 'sig_denny',
          name: 'Dr Denny Andrews',
          title: 'Faculty Coordinator',
          organization: 'Innovedge Club',
        },
        {
          id: 'sig_bhavya',
          name: 'Dr Bhavya',
          title: 'Faculty Coordinator',
          organization: 'Innovedge Club',
        },
      ],
      updatedAt: now,
    },
    meta: {
      adminClaimed: false,
      version: 2,
      certificateAccessEnabled: true,
    },
  };
}
