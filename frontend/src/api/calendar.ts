/** Contract v2: `GET /calendar?from=&to=` — my task deadlines, project deadlines, chosen meetings. */
import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { ID, ISODate, ISODateTime, Task } from './types';

export interface CalendarProject {
  id: ID;
  name: string;
  color: string;
  start_date: ISODate;
  deadline: ISODate;
}

export interface CalendarMeeting {
  id: ID;
  project_id: ID;
  project_name: string;
  title: string;
  starts_at: ISODateTime;
  duration_minutes: number;
}

export interface CalendarData {
  /** Tasks assigned to me with a deadline in range (done ones included). */
  tasks: Task[];
  /** Active projects I am a member of whose deadline is in range. */
  projects: CalendarProject[];
  meetings: CalendarMeeting[];
}

/** `from` / `to` are inclusive and span at most 366 days. */
export const calendarApi = {
  get: (from: ISODate, to: ISODate) => api.get<CalendarData>('/calendar', { query: { from, to } }),
};

export function useCalendar(from: ISODate, to: ISODate) {
  return useQuery({
    queryKey: qk.calendar.range(from, to),
    queryFn: () => calendarApi.get(from, to),
    placeholderData: (prev) => prev,
  });
}
