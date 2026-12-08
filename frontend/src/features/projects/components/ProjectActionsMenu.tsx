import { Archive, ArchiveRestore, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { toastError } from '@/api/errors';
import { useDeleteProject, useUpdateProject } from '@/api/projects';
import type { Project } from '@/api/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Dialog } from '@/components/ui/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { locallyDeletedProjects } from '../lib';
import { ProjectFormDialog } from './ProjectFormDialog';

export interface ProjectActionsMenuProps {
  project: Project;
  /** After the project was deleted (e.g. leave the workspace). */
  onDeleted?: () => void;
  size?: 'sm' | 'md';
  variant?: 'ghost' | 'secondary';
  className?: string;
}

/** Manager actions for a project: edit, archive / restore, delete (typed confirmation). */
export function ProjectActionsMenu({
  project,
  onDeleted,
  size = 'sm',
  variant = 'ghost',
  className,
}: ProjectActionsMenuProps) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const update = useUpdateProject(project.id);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const archived = project.status === 'archived';

  const archive = async () => {
    const ok = await confirm({
      title: t('projects:archive.title', { name: project.name }),
      description: t('projects:archive.text'),
      confirmLabel: t('projects:actions.archive'),
      tone: 'primary',
      onConfirm: () => update.mutateAsync({ status: 'archived' }),
    });
    if (ok) toast.success(t('projects:toast.archived'));
  };
  const restore = () =>
    update.mutate(
      { status: 'active' },
      { onSuccess: () => toast.success(t('projects:toast.restored')), onError: toastError },
    );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            label={t('projects:actions.menu', { name: project.name })}
            icon={<Ellipsis />}
            size={size}
            variant={variant}
            noTooltip
            className={className}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem icon={<Pencil />} onSelect={() => setEditOpen(true)}>
            {t('projects:actions.edit')}
          </DropdownMenuItem>
          {archived ? (
            <DropdownMenuItem icon={<ArchiveRestore />} onSelect={restore}>
              {t('projects:actions.restore')}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem icon={<Archive />} onSelect={() => void archive()}>
              {t('projects:actions.archive')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={() => setDeleteOpen(true)}>
            {t('projects:actions.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ProjectFormDialog open={editOpen} onOpenChange={setEditOpen} project={project} />
      <DeleteProjectDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        project={project}
        onDeleted={onDeleted}
      />
    </>
  );
}

/** Deleting cascades tasks, files and chat — the user has to type the project name (AC-20). */
function DeleteProjectDialog({
  open,
  onOpenChange,
  project,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
  onDeleted?: () => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const remove = useDeleteProject();
  const [typed, setTyped] = useState('');
  const matches = typed.trim().toLocaleLowerCase() === project.name.trim().toLocaleLowerCase();

  const setOpen = (next: boolean) => {
    if (remove.isPending) return;
    if (!next) setTyped('');
    onOpenChange(next);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!matches) return;
    locallyDeletedProjects.add(project.id);
    remove.mutate(project.id, {
      onSuccess: () => {
        toast.success(t('projects:toast.deleted', { name: project.name }));
        setTyped('');
        onOpenChange(false);
        onDeleted?.();
      },
      onError: (err) => {
        locallyDeletedProjects.delete(project.id);
        toastError(err);
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={t('projects:delete.title', { name: project.name })}
      size="md"
      dismissible={!remove.isPending}
      footer={
        <>
          <Button onClick={() => setOpen(false)} disabled={remove.isPending}>
            {t('common:cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="danger"
            disabled={!matches}
            loading={remove.isPending}
          >
            {t('projects:delete.confirm')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <Alert tone="danger">{t('projects:delete.text', { count: project.progress.total })}</Alert>
        <FormField label={t('projects:delete.typeLabel', { name: project.name })}>
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={project.name}
          />
        </FormField>
      </form>
    </Dialog>
  );
}
