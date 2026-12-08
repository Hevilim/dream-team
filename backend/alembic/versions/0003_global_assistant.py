"""Site-wide assistant: conversations and proposals that belong to no project.

Additive: ``ai_conversations.project_id`` and ``ai_proposals.project_id`` become nullable (null
means the global assistant). No data is rewritten. The downgrade removes the global rows first,
because the old schema cannot hold them.

Revision ID: 0003
Revises: 0002
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '0003'
down_revision: Union[str, Sequence[str], None] = '0002'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.alter_column('ai_conversations', 'project_id', existing_type=sa.UUID(), nullable=True)
    op.alter_column('ai_proposals', 'project_id', existing_type=sa.UUID(), nullable=True)


def downgrade() -> None:
    """Downgrade schema."""
    op.execute('DELETE FROM ai_proposals WHERE project_id IS NULL')
    op.execute('DELETE FROM ai_conversations WHERE project_id IS NULL')
    op.alter_column('ai_proposals', 'project_id', existing_type=sa.UUID(), nullable=False)
    op.alter_column('ai_conversations', 'project_id', existing_type=sa.UUID(), nullable=False)
