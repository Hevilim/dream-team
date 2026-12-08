import { FolderKanban, Inbox, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Priority, Task, TaskStatus, UserPublic } from '@/api/types';
import { Logo, LogoMark } from '@/components/brand/Logo';
import { Marker } from '@/components/brand/Marker';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import {
  Alert,
  Avatar,
  AvatarStack,
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  DatePicker,
  Dialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  FormField,
  HealthBadge,
  IconButton,
  Input,
  Kbd,
  PageHeader,
  Pagination,
  PasswordInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PriorityBadge,
  ProgressBar,
  ProgressRing,
  RoleBadge,
  SearchInput,
  Segmented,
  SegmentedProgress,
  Select,
  Sheet,
  Skeleton,
  SkeletonCards,
  SkeletonList,
  SkeletonText,
  Spinner,
  StatCard,
  StatusBadge,
  Switch,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
  Tooltip,
  useConfirm,
  type Column,
} from '@/components/ui';

/* Development-only gallery of the UI kit (route /kitchen-sink, not registered in production).
   Strings are hard-coded on purpose: this page is a developer tool, not product UI. */

const users: UserPublic[] = [
  { id: 'u1', username: 'aruzhan', full_name: 'Аружан Қайратова', avatar_url: null },
  { id: 'u2', username: 'timur', full_name: 'Тимур Ахметов', avatar_url: null },
  { id: 'u3', username: 'dana', full_name: 'Dana Serikova', avatar_url: null },
  { id: 'u4', username: 'alibek', full_name: 'Әлібек Нұрланұлы', avatar_url: null },
  { id: 'u5', username: 'madina', full_name: null, avatar_url: null },
  { id: 'u6', username: 'yerlan', full_name: 'Ерлан Ғ.', avatar_url: null },
];

const task = (i: number, status: TaskStatus, priority: Priority): Task => ({
  id: `t${i}`,
  project_id: 'p1',
  project_name: 'Mobile app',
  title: [
    'Design the onboarding screens',
    'Дерекқорды баптау',
    'Написать API для задач',
    'Prepare the defence slides',
  ][i % 4] as string,
  description: '',
  status,
  priority,
  deadline: `2026-12-${10 + i}`,
  assignee: users[i % users.length] ?? null,
  created_by: users[0] as UserPublic,
  position: i,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  completed_at: null,
  labels: [],
  subtasks_total: 0,
  subtasks_done: 0,
  comments_count: 0,
  attachments_count: 0,
  start_date: null,
  estimate_hours: null,
});
const tasks = [
  task(0, 'in_progress', 'high'),
  task(1, 'not_done', 'medium'),
  task(2, 'done', 'low'),
  task(3, 'not_done', 'high'),
];

const columns: Column<Task>[] = [
  { key: 'title', header: 'Task', cell: (t) => t.title, mobile: 'title' },
  { key: 'status', header: 'Status', cell: (t) => <StatusBadge status={t.status} /> },
  { key: 'priority', header: 'Priority', cell: (t) => <PriorityBadge priority={t.priority} /> },
  {
    key: 'assignee',
    header: 'Assignee',
    cell: (t) => t.assignee && <Avatar user={t.assignee} size="sm" />,
  },
  {
    key: 'deadline',
    header: 'Deadline',
    cell: (t) => <span className="tabular">{t.deadline}</span>,
    align: 'right',
  },
  {
    key: 'actions',
    header: '',
    mobile: 'actions',
    align: 'right',
    className: 'w-12',
    cell: () => <IconButton size="sm" label="More" icon={<MoreHorizontal />} />,
  },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-line border-t py-8">
      <h2 className="text-muted mb-4 text-sm font-semibold tracking-wide uppercase">{title}</h2>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}
const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3">{children}</div>
);

export default function KitchenSinkPage() {
  const confirm = useConfirm();
  const [dialog, setDialog] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sheet, setSheet] = useState<null | 'right' | 'bottom'>(null);
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(true);
  const [select, setSelect] = useState<string | undefined>('medium');
  const [date, setDate] = useState('2026-12-18');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(2);
  const [seg, setSeg] = useState<'board' | 'list'>('board');

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <PageHeader
        title="Kitchen sink"
        description="Every UI kit component. Switch theme and language in the corner to check both."
        actions={
          <>
            <LanguageSwitcher variant="full" />
            <ThemeToggle />
          </>
        }
      />

      <Section title="Brand">
        <Row>
          <Logo />
          <LogoMark size={40} />
          <LogoMark size={16} />
          <LogoMark size={32} mono className="text-ink" />
          <span className="sticker px-2.5 py-1 text-sm">56%</span>
        </Row>
        <div className="paper-dots border-line rounded-xl border p-6">
          <p className="font-display text-ink text-2xl leading-tight font-semibold">
            Marker on paper: <Marker>one highlight</Marker> per heading
          </p>
          <p className="font-display text-ink mt-2 text-lg font-semibold">
            Қазақша тақырып: <Marker>ә ғ қ ң ө ұ ү һ</Marker>
          </p>
        </div>
        <Row>
          {[
            'bg-canvas',
            'bg-surface',
            'bg-subtle',
            'bg-hover',
            'bg-brand',
            'bg-brand-soft',
            'bg-accent',
            'bg-success-solid',
            'bg-warning-solid',
            'bg-danger-solid',
            'bg-neutral-solid',
            'bg-info-solid',
          ].map((c) => (
            <div key={c} className="text-2xs text-muted text-center">
              <div className={`border-line size-12 rounded-lg border ${c}`} />
              {c.replace('bg-', '')}
            </div>
          ))}
        </Row>
      </Section>

      <Section title="Typography">
        <h1 className="text-3xl font-semibold">Display heading: Әлібек ғылыми жобаны қорғады</h1>
        <h2 className="text-ink text-xl font-semibold">
          Section heading: Командный проект без неразберихи
        </h2>
        <p className="text-muted max-w-prose text-sm">
          Body text in Inter. Kazakh glyphs: ә ғ қ ң ө ұ ү һ і Ә Ғ Қ Ң Ө Ұ Ү Һ І. Tabular numbers:{' '}
          <span className="tabular text-ink">1 234 567 · 08:15 · 42%</span>
        </p>
        <Row>
          <Kbd>mod</Kbd>
          <Kbd>K</Kbd>
          <Kbd>Esc</Kbd>
        </Row>
      </Section>

      <Section title="Buttons">
        <Row>
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="soft">Soft</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button variant="link">Link</Button>
        </Row>
        <Row>
          <Button variant="primary" size="sm">
            Small
          </Button>
          <Button variant="primary">Medium</Button>
          <Button variant="primary" size="lg">
            Large
          </Button>
          <Button variant="primary" leftIcon={<Plus />}>
            New project
          </Button>
          <Button variant="primary" loading>
            Saving
          </Button>
          <Button disabled>Disabled</Button>
        </Row>
        <Row>
          <IconButton label="Edit" icon={<Pencil />} />
          <IconButton label="Add" icon={<Plus />} variant="secondary" />
          <IconButton label="Add" icon={<Plus />} variant="soft" />
          <IconButton label="Delete" icon={<Trash2 />} variant="danger" />
          <IconButton label="Loading" icon={<Plus />} loading />
          <Spinner />
        </Row>
      </Section>

      <Section title="Form controls">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Project name" name="name" hint="2-120 characters.">
            <Input placeholder="Mobile app coursework" />
          </FormField>
          <FormField label="Email" name="email" error="invalid_email">
            <Input defaultValue="not-an-email" />
          </FormField>
          <FormField label="Password" name="password" error="too_short">
            <PasswordInput defaultValue="abc" />
          </FormField>
          <FormField label="Priority" name="priority">
            <Select
              value={select}
              onValueChange={setSelect}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
              ]}
            />
          </FormField>
          <FormField label="Deadline" name="deadline" optional>
            <DatePicker value={date} onChange={setDate} />
          </FormField>
          <FormField label="Search" name="q">
            <SearchInput value={search} onChange={setSearch} />
          </FormField>
          <FormField label="Description" name="description" optional className="sm:col-span-2">
            <Textarea placeholder="What needs to be done?" />
          </FormField>
        </div>
        <Row>
          <Checkbox
            checked={checked}
            onCheckedChange={setChecked}
            label="Notify the assignee"
            description="They get a notification right away."
          />
          <Checkbox
            checked="indeterminate"
            onCheckedChange={() => undefined}
            aria-label="Select all"
          />
        </Row>
        <div className="max-w-sm">
          <Switch
            checked={on}
            onCheckedChange={setOn}
            label="Email notifications"
            description="Deadlines and assignments."
          />
        </div>
        <Segmented
          label="View"
          value={seg}
          onValueChange={setSeg}
          options={[
            { value: 'board', label: 'Board' },
            { value: 'list', label: 'List' },
          ]}
        />
        <Alert tone="danger">Wrong email, username or password.</Alert>
        <Alert tone="warning" title="Deadline is close">
          Two tasks are due tomorrow.
        </Alert>
        <Alert tone="success">Saved.</Alert>
        <Alert tone="info">The demo workspace is deleted after 48 hours.</Alert>
      </Section>

      <Section title="Badges">
        <Row>
          <StatusBadge status="not_done" />
          <StatusBadge status="in_progress" />
          <StatusBadge status="done" />
          <PriorityBadge priority="low" />
          <PriorityBadge priority="medium" />
          <PriorityBadge priority="high" />
        </Row>
        <Row>
          <RoleBadge role="member" />
          <RoleBadge role="manager" />
          <RoleBadge role="admin" />
          <HealthBadge health="on_track" />
          <HealthBadge health="at_risk" />
          <HealthBadge health="off_track" />
        </Row>
        <Row>
          {(['neutral', 'brand', 'success', 'warning', 'danger', 'info', 'accent'] as const).map(
            (tone) => (
              <Badge key={tone} tone={tone} dot>
                {tone}
              </Badge>
            ),
          )}
          <Badge size="sm">small</Badge>
        </Row>
      </Section>

      <Section title="Avatars">
        <Row>
          {(['xs', 'sm', 'md', 'lg', 'xl'] as const).map((s, i) => (
            <Avatar key={s} user={users[i]} size={s} />
          ))}
          <Avatar user={users[1]} online />
          <Avatar user={users[2]} title />
          <AvatarStack users={users} max={4} size="md" />
          <AvatarStack users={users.slice(0, 3)} />
        </Row>
      </Section>

      <Section title="Progress">
        <div className="grid max-w-xl gap-4">
          <ProgressBar value={64} label="Progress" />
          <ProgressBar value={40} tone="warning" marker={62} label="Progress" />
          <ProgressBar value={100} tone="success" size="sm" label="Progress" />
          <SegmentedProgress done={6} inProgress={3} notDone={5} label="Tasks" />
        </div>
        <Row>
          <ProgressRing value={0} label="Progress" />
          <ProgressRing value={42} label="Progress" />
          <ProgressRing value={78} tone="success" size={72} thickness={7} label="Progress" />
          <ProgressRing value={100} tone="success" size={40} thickness={4} label="Progress" />
        </Row>
      </Section>

      <Section title="Cards">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Tasks done" value="24" hint="of 38" icon={<FolderKanban />} />
          <StatCard label="Overdue" value="3" />
          <Card interactive>
            <CardHeader
              title="Mobile app coursework"
              description="Due 18 Dec"
              actions={<IconButton size="sm" label="More" icon={<MoreHorizontal />} />}
            />
            <ProgressBar value={56} label="Progress" />
          </Card>
        </div>
      </Section>

      <Section title="Tabs">
        <Tabs defaultValue="a">
          <TabsList>
            <TabsTrigger value="a">Overview</TabsTrigger>
            <TabsTrigger value="b">Board</TabsTrigger>
            <TabsTrigger value="c">Files</TabsTrigger>
          </TabsList>
          <TabsContent value="a" className="text-muted text-sm">
            Overview content
          </TabsContent>
          <TabsContent value="b" className="text-muted text-sm">
            Board content
          </TabsContent>
          <TabsContent value="c" className="text-muted text-sm">
            Files content
          </TabsContent>
        </Tabs>
      </Section>

      <Section title="Overlays">
        <Row>
          <Button onClick={() => setDialog(true)}>Dialog</Button>
          <Button onClick={() => setConfirmOpen(true)}>ConfirmDialog</Button>
          <Button
            onClick={async () => {
              const ok = await confirm({
                title: 'Delete the task?',
                description: 'This cannot be undone.',
                onConfirm: () => new Promise((r) => setTimeout(r, 800)),
              });
              if (ok) toast.success('Task deleted');
            }}
          >
            useConfirm()
          </Button>
          <Button onClick={() => setSheet('right')}>Sheet (right)</Button>
          <Button onClick={() => setSheet('bottom')}>Sheet (bottom)</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button rightIcon={<MoreHorizontal />}>Dropdown</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Task</DropdownMenuLabel>
              <DropdownMenuItem icon={<Pencil />} trailing="E">
                Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={<Trash2 />} tone="danger">
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover>
            <PopoverTrigger asChild>
              <Button>Popover</Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="text-muted p-4 text-sm">
              Any content: filters, pickers, previews.
            </PopoverContent>
          </Popover>
          <Tooltip content="Tooltip text" shortcut={<Kbd>K</Kbd>}>
            <Button>Tooltip</Button>
          </Tooltip>
        </Row>
        <Row>
          <Button onClick={() => toast.success('Project created')}>Toast: success</Button>
          <Button onClick={() => toast.error('Something went wrong. Please try again.')}>
            Toast: error
          </Button>
          <Button
            onClick={() =>
              toast('New task for you: Design the onboarding', {
                description: 'Aruzhan · Mobile app',
              })
            }
          >
            Toast: notification
          </Button>
        </Row>
        <Dialog
          open={dialog}
          onOpenChange={setDialog}
          title="New project"
          description="Projects hold tasks, files and a chat."
          footer={
            <>
              <Button onClick={() => setDialog(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => setDialog(false)}>
                Create
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <FormField label="Name" name="name">
              <Input autoFocus />
            </FormField>
            <FormField label="Description" name="description" optional>
              <Textarea />
            </FormField>
          </div>
        </Dialog>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Delete “Mobile app coursework”?"
          description="All tasks, files and messages of the project will be deleted. This cannot be undone."
          onConfirm={() => new Promise((r) => setTimeout(r, 800))}
        />
        <Sheet
          open={sheet !== null}
          onOpenChange={(o) => !o && setSheet(null)}
          side={sheet ?? 'right'}
          title="Task details"
          description="Mobile app coursework"
          footer={
            <Button variant="primary" onClick={() => setSheet(null)}>
              Done
            </Button>
          }
        >
          <SkeletonText lines={6} />
        </Sheet>
      </Section>

      <Section title="Table → cards on mobile, pagination">
        <Table
          label="Tasks"
          columns={columns}
          rows={tasks}
          rowKey={(t) => t.id}
          onRowClick={(t) => toast(t.title)}
        />
        <Pagination page={page} pageSize={20} total={137} onPageChange={setPage} />
        <Table
          label="Loading"
          columns={columns}
          rows={undefined}
          rowKey={(t) => t.id}
          loading
          skeletonRows={2}
        />
      </Section>

      <Section title="Skeletons, empty and error states">
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <SkeletonList rows={3} />
          </Card>
          <Card>
            <Skeleton className="mb-4 h-5 w-32" />
            <SkeletonText />
          </Card>
        </div>
        <SkeletonCards count={3} />
        <Card padding="none">
          <EmptyState
            icon={<Inbox />}
            title="No tasks yet"
            description="Create the first task or let the AI planner draft a plan from a short brief."
            action={
              <Button variant="primary" leftIcon={<Plus />}>
                New task
              </Button>
            }
          />
        </Card>
        <Card padding="none">
          <ErrorState size="compact" onRetry={() => toast('Retry')} />
        </Card>
      </Section>
    </div>
  );
}
