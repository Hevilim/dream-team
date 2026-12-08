/**
 * Public surface of the API layer — import everything from '@/api':
 *   import { useProjects, useCreateTask, qk, isApiError, type Task } from '@/api';
 */
export * from './types';
export * from './client';
export * from './errors';
export * from './keys';
export * from './queryClient';
export * from './sse';
export * from './health';
export * from './auth';
export * from './users';
export * from './teams';
export * from './projects';
export * from './tasks';
export * from './files';
export * from './messages';
export * from './polls';
export * from './notifications';
export * from './search';
export * from './admin';
export * from './ai';
/* v2 collaboration (track D) */
export * from './notes';
export * from './meetings';
export * from './templates';
export * from './activity';
export * from './contribution';
export * from './share';
export * from './exports';
/* v2 platform (track E) */
export * from './twoFactor';
export * from './push';
export * from './achievements';
export * from './announcements';
export * from './favourites';
/* v2 rich tasks (track A) */
export * from './taskExtras';
export * from './calendar';
