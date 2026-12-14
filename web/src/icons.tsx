const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const I = (d: string) => (p: { size?: number }) => (
  <svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" aria-hidden="true" {...P}><path d={d} /></svg>
);
export const IconToday = I('M4 7h16M4 7v12a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2M8 2v4M16 2v4M8 12h3v3H8z');
export const IconTasks = I('M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2');
export const IconProjects = I('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z');
export const IconRecords = I('M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M8 13h8M8 17h6');
export const IconMeetings = I('M3 4h18v13H10l-5 4v-4H3zM7 9h10M7 13h6');
export const IconMore = I('M5 12h.01M12 12h.01M19 12h.01');
export const IconRefresh = I('M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4M4 13a8 8 0 0 0 14.9 3.5M20 20v-4h-4');
export const IconPlus = I('M12 5v14M5 12h14');
export const IconBack = I('M15 18l-6-6 6-6');
export const IconClose = I('M6 6l12 12M18 6L6 18');
export const IconExternal = I('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5');
export const IconCheck = I('M5 12.5l4.5 4.5L19 7.5');
export const IconSearch = I('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4');
export const IconAlert = I('M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z');
export const IconCalendar = I('M4 6h16v14H4zM4 10h16M8 3v4M16 3v4');
