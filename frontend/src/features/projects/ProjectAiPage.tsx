import { ClipboardList, ListPlus, MessageCircleQuestion } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { useAiUsage } from '@/api';
import { Alert, Tabs, TabsList, TabsTrigger } from '@/components/ui';
import { AssistantTab } from './ai/AssistantTab';
import { PlannerTab } from './ai/PlannerTab';
import { ReportTab } from './ai/ReportTab';
import { UsageMeter } from './ai/UsageMeter';
import './ai/ai.css';
import { useProjectContext } from './ProjectLayout';

const VIEWS = ['assistant', 'planner', 'report'] as const;
type View = (typeof VIEWS)[number];
const ICONS = { assistant: MessageCircleQuestion, planner: ListPlus, report: ClipboardList };

/** AI workspace of a project: assistant (streaming Q&A), planner (brief → tasks), status report. */
export default function ProjectAiPage() {
  const { t } = useTranslation();
  const { project, canManage } = useProjectContext();
  const [params, setParams] = useSearchParams();
  const usage = useAiUsage();

  const requested = params.get('view');
  const view: View = VIEWS.includes(requested as View) ? (requested as View) : 'assistant';
  const setView = (next: string) =>
    setParams(next === 'assistant' ? {} : { view: next }, { replace: true });

  return (
    <div>
      <Tabs value={view} onValueChange={setView}>
        <div className="mb-4 flex flex-col gap-x-6 gap-y-3 sm:flex-row sm:items-end sm:justify-between">
          <TabsList aria-label={t('ai:views.label')} className="min-w-0 flex-1 border-b-0 sm:border-b">
            {VIEWS.map((key) => {
              const Icon = ICONS[key];
              return (
                <TabsTrigger key={key} value={key}>
                  <Icon />
                  {t(`ai:views.${key}`)}
                </TabsTrigger>
              );
            })}
          </TabsList>
          <UsageMeter className="shrink-0 sm:mb-1.5 sm:w-52" />
        </div>
      </Tabs>

      {usage.data?.enabled === false && (
        <Alert tone="warning" className="mb-4" title={t('ai:disabled.title')}>
          {t('ai:disabled.text')}
        </Alert>
      )}

      <div role="tabpanel" aria-label={t(`ai:views.${view}`)}>
        {view === 'assistant' && <AssistantTab project={project} canManage={canManage} />}
        {view === 'planner' && <PlannerTab project={project} canManage={canManage} />}
        {view === 'report' && <ReportTab project={project} />}
      </div>
    </div>
  );
}
