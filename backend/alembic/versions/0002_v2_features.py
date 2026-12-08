"""v2: rich tasks, chat upgrades, AI conversations/proposals, notes, meetings, feed, share links,
2FA, web push, achievements, announcements, stars.

Upgrades a populated v1 database in place: only new tables and new columns (nullable or with a
server default) are added, nothing is rewritten or dropped. The activity feed is back-filled from
the existing tasks so that it is not empty right after the upgrade.

Revision ID: 0002
Revises: 0001
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '0002'
down_revision: Union[str, Sequence[str], None] = '0001'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('app_settings',
    sa.Column('key', sa.String(length=50), nullable=False),
    sa.Column('value', sa.Text(), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('key', name=op.f('pk_app_settings'))
    )
    op.create_table('ai_briefings',
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('language', sa.String(length=2), nullable=False),
    sa.Column('content', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('generated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_ai_briefings_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', name=op.f('pk_ai_briefings'))
    )
    op.create_table('announcements',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('body', sa.Text(), server_default='', nullable=False),
    sa.Column('level', sa.String(length=10), nullable=False),
    sa.Column('starts_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('ends_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_by_id', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("level IN ('info', 'warning')", name=op.f('ck_announcements_level')),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_announcements_created_by_id_users'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_announcements'))
    )
    op.create_index('ix_announcements_created', 'announcements', ['created_at'], unique=False)
    op.create_table('push_subscriptions',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('endpoint', sa.Text(), nullable=False),
    sa.Column('p256dh', sa.String(length=255), nullable=False),
    sa.Column('auth', sa.String(length=255), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_push_subscriptions_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_push_subscriptions')),
    sa.UniqueConstraint('endpoint', name=op.f('uq_push_subscriptions_endpoint'))
    )
    op.create_index(op.f('ix_push_subscriptions_user_id'), 'push_subscriptions', ['user_id'], unique=False)
    op.create_table('user_achievements',
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('key', sa.String(length=30), nullable=False),
    sa.Column('unlocked_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_user_achievements_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', 'key', name=op.f('pk_user_achievements'))
    )
    op.create_table('ai_conversations',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('title', sa.String(length=120), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_ai_conversations_project_id_projects'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_ai_conversations_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_conversations'))
    )
    op.create_index('ix_ai_conversations_owner', 'ai_conversations', ['user_id', 'project_id', 'updated_at'], unique=False)
    op.create_table('chat_reads',
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('last_read_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_chat_reads_project_id_projects'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_chat_reads_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('project_id', 'user_id', name=op.f('pk_chat_reads'))
    )
    op.create_index(op.f('ix_chat_reads_user_id'), 'chat_reads', ['user_id'], unique=False)
    op.create_table('labels',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('name', sa.String(length=40), nullable=False),
    sa.Column('color', sa.String(length=7), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_labels_project_id_projects'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_labels')),
    sa.UniqueConstraint('project_id', 'name', name='uq_labels_project_name')
    )
    op.create_table('meetings',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('duration_minutes', sa.Integer(), nullable=False),
    sa.Column('chosen_slot_id', sa.UUID(), nullable=True),
    sa.Column('created_by_id', sa.UUID(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_meetings_created_by_id_users'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_meetings_project_id_projects'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_meetings'))
    )
    op.create_index(op.f('ix_meetings_project_id'), 'meetings', ['project_id'], unique=False)
    op.create_table('notes',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('content', sa.Text(), nullable=False),
    sa.Column('author_id', sa.UUID(), nullable=False),
    sa.Column('updated_by_id', sa.UUID(), nullable=False),
    sa.Column('is_pinned', sa.Boolean(), server_default='false', nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['author_id'], ['users.id'], name=op.f('fk_notes_author_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_notes_project_id_projects'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['updated_by_id'], ['users.id'], name=op.f('fk_notes_updated_by_id_users'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_notes'))
    )
    op.create_index(op.f('ix_notes_author_id'), 'notes', ['author_id'], unique=False)
    op.create_index('ix_notes_project_updated', 'notes', ['project_id', 'updated_at'], unique=False)
    op.create_index(op.f('ix_notes_updated_by_id'), 'notes', ['updated_by_id'], unique=False)
    op.create_table('project_events',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('actor_id', sa.UUID(), nullable=True),
    sa.Column('type', sa.String(length=40), nullable=False),
    sa.Column('data', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['actor_id'], ['users.id'], name=op.f('fk_project_events_actor_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_project_events_project_id_projects'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_project_events'))
    )
    op.create_index('ix_project_events_actor_created', 'project_events', ['actor_id', 'created_at'], unique=False)
    op.create_index('ix_project_events_project_created', 'project_events', ['project_id', 'created_at'], unique=False)
    op.create_table('project_stars',
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_project_stars_project_id_projects'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_project_stars_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('project_id', 'user_id', name=op.f('pk_project_stars'))
    )
    op.create_index(op.f('ix_project_stars_user_id'), 'project_stars', ['user_id'], unique=False)
    op.create_table('share_links',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('token_hash', sa.String(length=64), nullable=False),
    sa.Column('token', sa.Text(), nullable=False),
    sa.Column('include_contribution', sa.Boolean(), server_default='false', nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_by_id', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('views', sa.Integer(), server_default='0', nullable=False),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_share_links_created_by_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_share_links_project_id_projects'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_share_links')),
    sa.UniqueConstraint('project_id', name=op.f('uq_share_links_project_id')),
    sa.UniqueConstraint('token_hash', name=op.f('uq_share_links_token_hash'))
    )
    op.create_table('ai_proposals',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('conversation_id', sa.UUID(), nullable=True),
    sa.Column('actions', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('results', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('resolved_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("status IN ('pending', 'applied', 'dismissed')", name=op.f('ck_ai_proposals_status')),
    sa.ForeignKeyConstraint(['conversation_id'], ['ai_conversations.id'], name=op.f('fk_ai_proposals_conversation_id_ai_conversations'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_ai_proposals_project_id_projects'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_ai_proposals_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_proposals'))
    )
    op.create_index('ix_ai_proposals_user', 'ai_proposals', ['user_id', 'created_at'], unique=False)
    op.create_table('meeting_slots',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('meeting_id', sa.UUID(), nullable=False),
    sa.Column('starts_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['meeting_id'], ['meetings.id'], name=op.f('fk_meeting_slots_meeting_id_meetings'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_meeting_slots'))
    )
    op.create_index(op.f('ix_meeting_slots_meeting_id'), 'meeting_slots', ['meeting_id'], unique=False)
    # Circular reference (meeting -> chosen slot -> meeting): added once both tables exist.
    op.create_foreign_key('fk_meetings_chosen_slot', 'meetings', 'meeting_slots', ['chosen_slot_id'], ['id'], ondelete='SET NULL')
    op.create_table('message_mentions',
    sa.Column('message_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.ForeignKeyConstraint(['message_id'], ['messages.id'], name=op.f('fk_message_mentions_message_id_messages'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_message_mentions_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('message_id', 'user_id', name=op.f('pk_message_mentions'))
    )
    op.create_index(op.f('ix_message_mentions_user_id'), 'message_mentions', ['user_id'], unique=False)
    op.create_table('message_reactions',
    sa.Column('message_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('emoji', sa.String(length=16), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['message_id'], ['messages.id'], name=op.f('fk_message_reactions_message_id_messages'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_message_reactions_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('message_id', 'user_id', 'emoji', name=op.f('pk_message_reactions'))
    )
    op.create_index(op.f('ix_message_reactions_user_id'), 'message_reactions', ['user_id'], unique=False)
    op.create_table('message_translations',
    sa.Column('message_id', sa.UUID(), nullable=False),
    sa.Column('target', sa.String(length=2), nullable=False),
    sa.Column('source_lang', sa.String(length=8), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['message_id'], ['messages.id'], name=op.f('fk_message_translations_message_id_messages'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('message_id', 'target', name=op.f('pk_message_translations'))
    )
    op.create_table('polls',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('project_id', sa.UUID(), nullable=False),
    sa.Column('message_id', sa.UUID(), nullable=False),
    sa.Column('question', sa.String(length=300), nullable=False),
    sa.Column('multiple', sa.Boolean(), server_default='false', nullable=False),
    sa.Column('closed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_by_id', sa.UUID(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_polls_created_by_id_users'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['message_id'], ['messages.id'], name=op.f('fk_polls_message_id_messages'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_polls_project_id_projects'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_polls')),
    sa.UniqueConstraint('message_id', name=op.f('uq_polls_message_id'))
    )
    op.create_index(op.f('ix_polls_project_id'), 'polls', ['project_id'], unique=False)
    op.create_table('subtasks',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('task_id', sa.UUID(), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('is_done', sa.Boolean(), server_default='false', nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['task_id'], ['tasks.id'], name=op.f('fk_subtasks_task_id_tasks'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_subtasks'))
    )
    op.create_index('ix_subtasks_task_position', 'subtasks', ['task_id', 'position'], unique=False)
    op.create_table('task_comments',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('task_id', sa.UUID(), nullable=False),
    sa.Column('author_id', sa.UUID(), nullable=False),
    sa.Column('body', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('edited_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['author_id'], ['users.id'], name=op.f('fk_task_comments_author_id_users'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['task_id'], ['tasks.id'], name=op.f('fk_task_comments_task_id_tasks'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_task_comments'))
    )
    op.create_index(op.f('ix_task_comments_author_id'), 'task_comments', ['author_id'], unique=False)
    op.create_index('ix_task_comments_task_created', 'task_comments', ['task_id', 'created_at'], unique=False)
    op.create_table('task_events',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('task_id', sa.UUID(), nullable=False),
    sa.Column('actor_id', sa.UUID(), nullable=True),
    sa.Column('type', sa.String(length=30), nullable=False),
    sa.Column('data', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['actor_id'], ['users.id'], name=op.f('fk_task_events_actor_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['task_id'], ['tasks.id'], name=op.f('fk_task_events_task_id_tasks'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_task_events'))
    )
    op.create_index(op.f('ix_task_events_actor_id'), 'task_events', ['actor_id'], unique=False)
    op.create_index('ix_task_events_task_created', 'task_events', ['task_id', 'created_at'], unique=False)
    op.create_table('task_labels',
    sa.Column('task_id', sa.UUID(), nullable=False),
    sa.Column('label_id', sa.UUID(), nullable=False),
    sa.ForeignKeyConstraint(['label_id'], ['labels.id'], name=op.f('fk_task_labels_label_id_labels'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['task_id'], ['tasks.id'], name=op.f('fk_task_labels_task_id_tasks'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('task_id', 'label_id', name=op.f('pk_task_labels'))
    )
    op.create_index(op.f('ix_task_labels_label_id'), 'task_labels', ['label_id'], unique=False)
    op.create_table('ai_conversation_messages',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('conversation_id', sa.UUID(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('role', sa.String(length=10), nullable=False),
    sa.Column('content', sa.Text(), nullable=False),
    sa.Column('proposal_id', sa.UUID(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("role IN ('user', 'assistant')", name=op.f('ck_ai_conversation_messages_role')),
    sa.ForeignKeyConstraint(['conversation_id'], ['ai_conversations.id'], name=op.f('fk_ai_conversation_messages_conversation_id_ai_conversations'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['proposal_id'], ['ai_proposals.id'], name=op.f('fk_ai_conversation_messages_proposal_id_ai_proposals'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_conversation_messages'))
    )
    op.create_index('ix_ai_conversation_messages_order', 'ai_conversation_messages', ['conversation_id', 'position'], unique=False)
    op.create_table('meeting_responses',
    sa.Column('slot_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('answer', sa.String(length=5), nullable=False),
    sa.CheckConstraint("answer IN ('yes', 'maybe', 'no')", name=op.f('ck_meeting_responses_answer')),
    sa.ForeignKeyConstraint(['slot_id'], ['meeting_slots.id'], name=op.f('fk_meeting_responses_slot_id_meeting_slots'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_meeting_responses_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('slot_id', 'user_id', name=op.f('pk_meeting_responses'))
    )
    op.create_index(op.f('ix_meeting_responses_user_id'), 'meeting_responses', ['user_id'], unique=False)
    op.create_table('poll_options',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('poll_id', sa.UUID(), nullable=False),
    sa.Column('text', sa.String(length=200), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['poll_id'], ['polls.id'], name=op.f('fk_poll_options_poll_id_polls'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_poll_options'))
    )
    op.create_index(op.f('ix_poll_options_poll_id'), 'poll_options', ['poll_id'], unique=False)
    op.create_table('task_comment_mentions',
    sa.Column('comment_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.ForeignKeyConstraint(['comment_id'], ['task_comments.id'], name=op.f('fk_task_comment_mentions_comment_id_task_comments'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_task_comment_mentions_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('comment_id', 'user_id', name=op.f('pk_task_comment_mentions'))
    )
    op.create_index(op.f('ix_task_comment_mentions_user_id'), 'task_comment_mentions', ['user_id'], unique=False)
    op.create_table('poll_votes',
    sa.Column('option_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('poll_id', sa.UUID(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['option_id'], ['poll_options.id'], name=op.f('fk_poll_votes_option_id_poll_options'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['poll_id'], ['polls.id'], name=op.f('fk_poll_votes_poll_id_polls'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_poll_votes_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('option_id', 'user_id', name=op.f('pk_poll_votes'))
    )
    op.create_index(op.f('ix_poll_votes_poll_id'), 'poll_votes', ['poll_id'], unique=False)
    op.create_index(op.f('ix_poll_votes_user_id'), 'poll_votes', ['user_id'], unique=False)
    op.add_column('files', sa.Column('task_id', sa.UUID(), nullable=True))
    op.add_column('files', sa.Column('message_id', sa.UUID(), nullable=True))
    op.create_index('ix_files_message', 'files', ['message_id'], unique=False, postgresql_where=sa.text('message_id IS NOT NULL'))
    op.create_index('ix_files_task', 'files', ['task_id'], unique=False, postgresql_where=sa.text('task_id IS NOT NULL'))
    op.create_foreign_key(op.f('fk_files_message_id_messages'), 'files', 'messages', ['message_id'], ['id'], ondelete='SET NULL')
    op.create_foreign_key(op.f('fk_files_task_id_tasks'), 'files', 'tasks', ['task_id'], ['id'], ondelete='SET NULL')
    op.add_column('messages', sa.Column('kind', sa.String(length=8), server_default='user', nullable=False))
    op.add_column('messages', sa.Column('reply_to_id', sa.UUID(), nullable=True))
    op.add_column('messages', sa.Column('edited_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('messages', sa.Column('pinned_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('messages', sa.Column('pinned_by_id', sa.UUID(), nullable=True))
    op.create_index('ix_messages_pinned', 'messages', ['project_id'], unique=False, postgresql_where=sa.text('pinned_at IS NOT NULL'))
    op.create_foreign_key(op.f('fk_messages_pinned_by_id_users'), 'messages', 'users', ['pinned_by_id'], ['id'], ondelete='SET NULL')
    op.create_foreign_key(op.f('fk_messages_reply_to_id_messages'), 'messages', 'messages', ['reply_to_id'], ['id'], ondelete='SET NULL')
    op.add_column('projects', sa.Column('template_key', sa.String(length=40), nullable=True))
    op.add_column('tasks', sa.Column('start_date', sa.Date(), nullable=True))
    op.add_column('tasks', sa.Column('estimate_hours', sa.Numeric(precision=6, scale=1), nullable=True))
    op.add_column('users', sa.Column('is_bot', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('users', sa.Column('totp_secret', sa.Text(), nullable=True))
    op.add_column('users', sa.Column('totp_enabled', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('users', sa.Column('totp_recovery_codes', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column('users', sa.Column('totp_last_step', sa.BigInteger(), nullable=True))
    op.add_column('users', sa.Column('notification_prefs', postgresql.JSONB(astext_type=sa.Text()), server_default='{}', nullable=False))
    op.add_column('users', sa.Column('onboarding_dismissed', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('users', sa.Column('calendar_token_hash', sa.String(length=64), nullable=True))
    op.create_unique_constraint(op.f('uq_users_calendar_token_hash'), 'users', ['calendar_token_hash'])
    op.create_check_constraint(op.f('ck_messages_kind'), 'messages', "kind IN ('user', 'ai', 'system')")

    # Back-fill the activity feed and the task history from what v1 already knows.
    op.execute(
        """
        INSERT INTO project_events (id, project_id, actor_id, type, data, created_at)
        SELECT gen_random_uuid(), t.project_id, t.created_by_id, 'task_created',
               jsonb_build_object('task_id', t.id, 'task_title', t.title), t.created_at
        FROM tasks t
        """
    )
    op.execute(
        """
        INSERT INTO project_events (id, project_id, actor_id, type, data, created_at)
        SELECT gen_random_uuid(), t.project_id, t.assignee_id, 'task_done',
               jsonb_build_object('task_id', t.id, 'task_title', t.title), t.completed_at
        FROM tasks t
        WHERE t.status = 'done' AND t.completed_at IS NOT NULL
        """
    )
    op.execute(
        """
        INSERT INTO project_events (id, project_id, actor_id, type, data, created_at)
        SELECT gen_random_uuid(), p.id, p.owner_id, 'project_created',
               jsonb_build_object('project_name', p.name), p.created_at
        FROM projects p
        """
    )
    op.execute(
        """
        INSERT INTO project_events (id, project_id, actor_id, type, data, created_at)
        SELECT gen_random_uuid(), f.project_id, f.uploader_id, 'file_uploaded',
               jsonb_build_object('file_id', f.id, 'filename', f.filename), f.created_at
        FROM files f
        """
    )
    op.execute(
        """
        INSERT INTO task_events (id, task_id, actor_id, type, data, created_at)
        SELECT gen_random_uuid(), t.id, t.created_by_id, 'created', '{}'::jsonb, t.created_at
        FROM tasks t
        """
    )
    op.execute(
        """
        INSERT INTO task_events (id, task_id, actor_id, type, data, created_at)
        SELECT gen_random_uuid(), t.id, t.assignee_id, 'status_changed',
               jsonb_build_object('from', 'in_progress', 'to', 'done'), t.completed_at
        FROM tasks t
        WHERE t.status = 'done' AND t.completed_at IS NOT NULL
        """
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f('ck_messages_kind'), 'messages', type_='check')
    op.drop_constraint('fk_meetings_chosen_slot', 'meetings', type_='foreignkey')
    op.drop_constraint(op.f('uq_users_calendar_token_hash'), 'users', type_='unique')
    op.drop_column('users', 'calendar_token_hash')
    op.drop_column('users', 'onboarding_dismissed')
    op.drop_column('users', 'notification_prefs')
    op.drop_column('users', 'totp_last_step')
    op.drop_column('users', 'totp_recovery_codes')
    op.drop_column('users', 'totp_enabled')
    op.drop_column('users', 'totp_secret')
    op.drop_column('users', 'is_bot')
    op.drop_column('tasks', 'estimate_hours')
    op.drop_column('tasks', 'start_date')
    op.drop_column('projects', 'template_key')
    op.drop_constraint(op.f('fk_messages_reply_to_id_messages'), 'messages', type_='foreignkey')
    op.drop_constraint(op.f('fk_messages_pinned_by_id_users'), 'messages', type_='foreignkey')
    op.drop_index('ix_messages_pinned', table_name='messages', postgresql_where=sa.text('pinned_at IS NOT NULL'))
    op.drop_column('messages', 'pinned_by_id')
    op.drop_column('messages', 'pinned_at')
    op.drop_column('messages', 'edited_at')
    op.drop_column('messages', 'reply_to_id')
    op.drop_column('messages', 'kind')
    op.drop_constraint(op.f('fk_files_task_id_tasks'), 'files', type_='foreignkey')
    op.drop_constraint(op.f('fk_files_message_id_messages'), 'files', type_='foreignkey')
    op.drop_index('ix_files_task', table_name='files', postgresql_where=sa.text('task_id IS NOT NULL'))
    op.drop_index('ix_files_message', table_name='files', postgresql_where=sa.text('message_id IS NOT NULL'))
    op.drop_column('files', 'message_id')
    op.drop_column('files', 'task_id')
    op.drop_index(op.f('ix_poll_votes_user_id'), table_name='poll_votes')
    op.drop_index(op.f('ix_poll_votes_poll_id'), table_name='poll_votes')
    op.drop_table('poll_votes')
    op.drop_index(op.f('ix_task_comment_mentions_user_id'), table_name='task_comment_mentions')
    op.drop_table('task_comment_mentions')
    op.drop_index(op.f('ix_poll_options_poll_id'), table_name='poll_options')
    op.drop_table('poll_options')
    op.drop_index(op.f('ix_meeting_responses_user_id'), table_name='meeting_responses')
    op.drop_table('meeting_responses')
    op.drop_index('ix_ai_conversation_messages_order', table_name='ai_conversation_messages')
    op.drop_table('ai_conversation_messages')
    op.drop_index(op.f('ix_task_labels_label_id'), table_name='task_labels')
    op.drop_table('task_labels')
    op.drop_index('ix_task_events_task_created', table_name='task_events')
    op.drop_index(op.f('ix_task_events_actor_id'), table_name='task_events')
    op.drop_table('task_events')
    op.drop_index('ix_task_comments_task_created', table_name='task_comments')
    op.drop_index(op.f('ix_task_comments_author_id'), table_name='task_comments')
    op.drop_table('task_comments')
    op.drop_index('ix_subtasks_task_position', table_name='subtasks')
    op.drop_table('subtasks')
    op.drop_index(op.f('ix_polls_project_id'), table_name='polls')
    op.drop_table('polls')
    op.drop_table('message_translations')
    op.drop_index(op.f('ix_message_reactions_user_id'), table_name='message_reactions')
    op.drop_table('message_reactions')
    op.drop_index(op.f('ix_message_mentions_user_id'), table_name='message_mentions')
    op.drop_table('message_mentions')
    op.drop_index(op.f('ix_meeting_slots_meeting_id'), table_name='meeting_slots')
    op.drop_table('meeting_slots')
    op.drop_index('ix_ai_proposals_user', table_name='ai_proposals')
    op.drop_table('ai_proposals')
    op.drop_table('share_links')
    op.drop_index(op.f('ix_project_stars_user_id'), table_name='project_stars')
    op.drop_table('project_stars')
    op.drop_index('ix_project_events_project_created', table_name='project_events')
    op.drop_index('ix_project_events_actor_created', table_name='project_events')
    op.drop_table('project_events')
    op.drop_index(op.f('ix_notes_updated_by_id'), table_name='notes')
    op.drop_index('ix_notes_project_updated', table_name='notes')
    op.drop_index(op.f('ix_notes_author_id'), table_name='notes')
    op.drop_table('notes')
    op.drop_index(op.f('ix_meetings_project_id'), table_name='meetings')
    op.drop_table('meetings')
    op.drop_table('labels')
    op.drop_index(op.f('ix_chat_reads_user_id'), table_name='chat_reads')
    op.drop_table('chat_reads')
    op.drop_index('ix_ai_conversations_owner', table_name='ai_conversations')
    op.drop_table('ai_conversations')
    op.drop_table('user_achievements')
    op.drop_index(op.f('ix_push_subscriptions_user_id'), table_name='push_subscriptions')
    op.drop_table('push_subscriptions')
    op.drop_index('ix_announcements_created', table_name='announcements')
    op.drop_table('announcements')
    op.drop_table('ai_briefings')
    op.drop_table('app_settings')
