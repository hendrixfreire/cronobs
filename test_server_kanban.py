import re
import unittest
from pathlib import Path

import server


class KanbanSemanticsContractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = (Path(server.__file__).parent / "static" / "dashboard.js").read_text(encoding="utf-8")

    def function_body(self, name, next_name):
        match = re.search(
            rf"function {name}\([^)]*\) \{{(?P<body>.*?)\n\}}\n\nfunction {next_name}",
            self.source,
            re.S,
        )
        self.assertIsNotNone(match, f"função {name} não encontrada")
        return match.group("body")

    def test_next_window_uses_exact_timestamp_without_schedule_mapping(self):
        group_body = self.function_body("kanbanGroupForDimension", "kanbanTargets")

        self.assertIn("fmtExactDateTime(job.next_run_at)", group_body)
        self.assertIn("value: job.next_run_at", group_body)
        self.assertNotIn("scheduleMap", self.source)
        self.assertIn("second: '2-digit'", self.source)
        self.assertIn("timeZoneName: 'short'", self.source)

    def test_next_window_is_read_only(self):
        drag_body = self.function_body("handleKanbanDragStart", "handleKanbanDragEnd")
        drop_body = self.function_body("handleKanbanDrop", "pendingEditForDrop")

        self.assertIn("kanbanDimension === 'next_window'", drag_body)
        self.assertIn("ev.preventDefault()", drag_body)
        self.assertIn("kanbanDimension === 'next_window'", drop_body)
        self.assertIn("draggable=\"${kanbanEditable ? 'true' : 'false'}\"", self.source)
        self.assertIn("kanban-column${editable ? '' : ' read-only'}", self.source)

    def test_profile_moves_are_queued_instead_of_saved_on_drop(self):
        drop_body = self.function_body("handleKanbanDrop", "pendingEditForDrop")
        pending_body = self.function_body("pendingEditForDrop", "kanbanDimensionValue")

        self.assertIn("queueKanbanEdit(edit)", drop_body)
        self.assertNotIn("apiPost", drop_body)
        self.assertIn("type: 'move'", pending_body)
        self.assertIn("pendingEdit?.type === 'move' ? pendingEdit.profile : profile", self.source)

    def test_pending_changes_are_persisted_reviewable_and_discardable(self):
        self.assertIn("cronobs-kanban-pending-v1", self.source)
        self.assertIn("function persistPendingKanbanEdits()", self.source)
        self.assertIn("function reviewKanbanEdits()", self.source)
        self.assertIn("function discardKanbanEdits()", self.source)
        self.assertIn("kanbanReviewHtml()", self.source)
        self.assertIn("pendingKanbanEdits.clear()", self.source)

    def test_server_conflicts_are_visible_and_block_saving(self):
        conflict_body = self.function_body("pendingKanbanConflict", "updatePendingConflictIssue")
        review_body = self.function_body("showKanbanReview", "reviewKanbanEdits")

        self.assertIn("kanbanDimensionValue(serverJob, edit.dimension)", conflict_body)
        self.assertIn("hasConflict", review_body)
        self.assertIn("allowSave && !hasConflict", review_body)
        self.assertIn("kanban-conflicts", self.source)

    def test_one_pending_dimension_per_job_is_enforced(self):
        queue_body = self.function_body("queueKanbanEdit", "applyPendingEditLocally")

        self.assertIn("existing.dimension !== edit.dimension", queue_body)
        # A mensagem é traduzida; o contrato é avisar pela chave de i18n.
        self.assertIn("t('edup')", queue_body)


if __name__ == "__main__":
    unittest.main()
