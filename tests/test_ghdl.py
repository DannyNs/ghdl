"""Integration tests for the GHDL helper and single-table execution format."""

import contextlib
import importlib.util
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SOURCE_ROOT = Path(__file__).resolve().parents[1]


class GHDLHelperTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        shutil.copytree(SOURCE_ROOT / ".ghdl", self.root / ".ghdl")
        shutil.copy2(SOURCE_ROOT / "AGENTS.md", self.root / "AGENTS.md")
        self.script = self.root / ".ghdl" / "scripts" / "ghdl.py"
        spec = importlib.util.spec_from_file_location("ghdl_under_test", self.script)
        self.ghdl = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.ghdl)
        self.ghdl.ROOT = self.root
        self.ghdl.GH_D = self.root / "ghdl"
        self.ghdl.ITEMS_D = self.root / "ghdl" / "items"
        self.ghdl.ARCHIVE_D = self.root / "ghdl" / "archive"
        self.ghdl.ARCHIVE_INDEX = self.ghdl.ARCHIVE_D / "INDEX.md"
        self.ghdl.TEMPLATES_D = self.root / ".ghdl" / "templates"
        self.ghdl.BOARD_FILE = self.ghdl.GH_D / "BOARD.md"
        self.ghdl.task_file.__defaults__ = (self.ghdl.ITEMS_D,)
        self.ghdl.run_file.__defaults__ = (self.ghdl.ITEMS_D,)

    def tearDown(self):
        self.temp.cleanup()

    def run_ghdl(self, *args, expected=0):
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = self.ghdl.main(list(args))
        result = type(
            "Result",
            (),
            {
                "returncode": code,
                "stdout": stdout.getvalue(),
                "stderr": stderr.getvalue(),
            },
        )()
        self.assertEqual(
            result.returncode,
            expected,
            msg="command={!r}\nstdout={}\nstderr={}".format(
                args, result.stdout, result.stderr
            ),
        )
        return result

    def init(self):
        self.run_ghdl("init")

    def item_dir(self, item_id, area="items"):
        return self.root / "ghdl" / area / item_id

    def new_item(self, title, *extra):
        result = self.run_ghdl("new", "--title", title, *extra)
        item_id = result.stdout.split("Created ", 1)[1].split(":", 1)[0]
        task_path = self.item_dir(item_id) / "task.md"
        content = task_path.read_text(encoding="utf-8").replace(
            "- AC-1:", "- AC-1: The requested outcome is observable and testable."
        )
        task_path.write_text(content, encoding="utf-8")
        self.run_ghdl("board")
        return item_id, task_path

    def read_metadata(self, task_path):
        content = task_path.read_text(encoding="utf-8")
        start = content.index("<!-- GHDL_ITEM_BEGIN") + len("<!-- GHDL_ITEM_BEGIN")
        end = content.index("GHDL_ITEM_END -->", start)
        return json.loads(content[start:end].strip()), content

    def write_metadata(self, task_path, metadata, content):
        start = content.index("<!-- GHDL_ITEM_BEGIN") + len("<!-- GHDL_ITEM_BEGIN")
        end = content.index("GHDL_ITEM_END -->", start)
        content = (
            content[:start]
            + "\n"
            + json.dumps(metadata, ensure_ascii=False, indent=2)
            + "\n"
            + content[end:]
        )
        task_path.write_text(content, encoding="utf-8")

    def set_item_status(self, item_id, status):
        task_path = self.item_dir(item_id) / "task.md"
        metadata, content = self.read_metadata(task_path)
        metadata["status"] = status
        self.write_metadata(task_path, metadata, content)

    def set_node(self, item_id, node_id, status, attempts, evidence="", blocker=""):
        path = self.item_dir(item_id) / "run-state.md"
        lines = path.read_text(encoding="utf-8").splitlines()
        # State table row: Node | Type | Depends on | Status | Attempts (padding-tolerant match)
        for index, line in enumerate(lines):
            stripped = line.strip()
            if not stripped.startswith("|"):
                continue
            cells = [part.strip() for part in stripped.strip("|").split("|")]
            if cells and cells[0] == node_id:
                cells[3] = status
                cells[4] = str(attempts)
                lines[index] = "| " + " | ".join(cells) + " |"
                break
        else:
            self.fail("Node {} not found".format(node_id))
        # Descriptive fields live in the per-node '### <node>' section.
        text = "\n".join(lines)
        block_re = re.compile(
            r"(^###\s+" + re.escape(node_id) + r"\s*$\n)(.*?)(?=^(?:##|###)\s|$)",
            re.MULTILINE | re.DOTALL,
        )

        def _replace_fields(match):
            header, body = match.group(1), match.group(2)
            if evidence:
                body = re.sub(
                    r"^- Evidence:.*$",
                    "- Evidence: " + evidence,
                    body,
                    flags=re.MULTILINE,
                )
            if blocker:
                body = re.sub(
                    r"^- Blocker:.*$", "- Blocker: " + blocker, body, flags=re.MULTILINE
                )
            return header + body

        text = block_re.sub(_replace_fields, text)
        path.write_text(text + "\n", encoding="utf-8")

    def pass_implementation_nodes(self, item_id):
        self.set_node(
            item_id,
            "DISCOVER",
            "PASS",
            1,
            "Inspected repository, git status, source, and tests",
        )
        self.set_node(
            item_id,
            "IMPLEMENT",
            "PASS",
            1,
            "Implemented scoped change and added regression test",
        )

    def pass_all_nodes(self, item_id):
        for node_id, evidence in (
            ("DISCOVER", "Repository inspected"),
            ("IMPLEMENT", "Scoped implementation complete"),
            ("VERIFY", "Focused tests passed"),
            ("REVIEW", "Final diff reviewed"),
        ):
            self.set_node(item_id, node_id, "PASS", 1, evidence)

    def prepare_done_evidence(self, item_id):
        self.pass_all_nodes(item_id)
        path = self.item_dir(item_id) / "run-state.md"
        lines = path.read_text(encoding="utf-8").splitlines()

        # Rewrite table rows by their leading key cell (padding-tolerant).
        def rewrite_row(key, new_cells):
            for index, line in enumerate(lines):
                stripped = line.strip()
                if not stripped.startswith("|"):
                    continue
                cells = [part.strip() for part in stripped.strip("|").split("|")]
                if cells and cells[0] == key:
                    lines[index] = "| " + " | ".join(new_cells) + " |"
                    break
            else:
                self.fail("Row {} not found".format(key))

        rewrite_row(
            "Focused tests",
            [
                "Focused tests",
                "Yes",
                "python -m unittest",
                "PASS",
                "focused tests passed, exit code 0",
            ],
        )
        rewrite_row(
            "Broader tests",
            ["Broader tests", "Assess", "—", "N/A", "No broader suite applies"],
        )
        rewrite_row(
            "Build / type-check / lint",
            [
                "Build / type-check / lint",
                "Assess",
                "—",
                "N/A",
                "No build step in this project",
            ],
        )
        rewrite_row(
            "Manual / integration checks",
            [
                "Manual / integration checks",
                "Assess",
                "—",
                "N/A",
                "Automated coverage proves the criterion",
            ],
        )
        rewrite_row("AC-1", ["AC-1", "PASS", "Verified by focused integration test"])
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    def test_init_creates_structure_and_preserves_existing_product(self):
        product = self.root / "ghdl" / "PRODUCT.md"
        product.parent.mkdir(parents=True)
        product.write_text("user-owned product context\n", encoding="utf-8")
        self.init()
        self.assertEqual(
            product.read_text(encoding="utf-8"), "user-owned product context\n"
        )
        self.assertTrue((self.root / "ghdl" / "BOARD.md").is_file())
        self.assertTrue((self.root / "ghdl" / "archive" / "INDEX.md").is_file())

    def test_adoption_changes_no_framework_file(self):
        before = {
            path.relative_to(self.root / ".ghdl").as_posix(): path.read_bytes()
            for path in (self.root / ".ghdl").rglob("*")
            if path.is_file()
        }
        agents_before = (self.root / "AGENTS.md").read_bytes()
        self.init()
        after = {
            path.relative_to(self.root / ".ghdl").as_posix(): path.read_bytes()
            for path in (self.root / ".ghdl").rglob("*")
            if path.is_file()
        }
        self.assertEqual(after, before)
        self.assertEqual((self.root / "AGENTS.md").read_bytes(), agents_before)
        self.assertEqual(
            {path.name for path in self.root.iterdir()}, {"AGENTS.md", ".ghdl", "ghdl"}
        )

    def test_cli_entrypoint_runs_as_a_script(self):
        result = subprocess.run(
            [sys.executable, str(self.script), "init"],
            cwd=self.root,
            capture_output=True,
            text=True,
            check=False,
            timeout=30,
        )
        self.assertEqual(result.returncode, 0, msg=result.stderr)
        self.assertTrue((self.root / "ghdl" / "BOARD.md").is_file())

    def test_new_item_has_only_its_task_contract(self):
        self.init()
        item_id, task_path = self.new_item("An item")
        self.assertTrue(task_path.is_file())
        self.assertEqual(
            {path.name for path in self.item_dir(item_id).iterdir()}, {"task.md"}
        )
        board = (self.root / "ghdl" / "BOARD.md").read_text(encoding="utf-8")
        self.assertIn("[{}](items/{}/task.md)".format(item_id, item_id), board)

    def test_timestamp_id_and_collision_suffix(self):
        self.init()
        item_a, _ = self.new_item("First")
        item_b, _ = self.new_item("Second")
        timestamp_re = re.compile(r"^GHDL-\d{8}-\d{2}_\d{2}_\d{2}(?:-\d+)?$")
        self.assertRegex(item_a, timestamp_re)
        self.assertRegex(item_b, timestamp_re)
        self.assertNotEqual(item_a, item_b)

    def test_explicit_id_suffix(self):
        self.init()
        result = self.run_ghdl("new", "--title", "Suffixed", "--id-suffix", "7")
        item_id = result.stdout.split("Created ", 1)[1].split(":", 1)[0]
        self.assertTrue(item_id.endswith("-7"))

    def test_ready_requires_acceptance_criteria(self):
        self.init()
        result = self.run_ghdl("new", "--title", "No criteria")
        item_id = result.stdout.split("Created ", 1)[1].split(":", 1)[0]
        self.run_ghdl("transition", item_id, "READY", expected=2)

    def test_item_dependencies_must_be_done_before_ready(self):
        self.init()
        first, _ = self.new_item("Prerequisite")
        second, _ = self.new_item("Dependent", "--depends-on", first)
        self.run_ghdl("transition", first, "READY")
        self.run_ghdl("transition", second, "READY", expected=2)

    def test_claim_adds_single_execution_state(self):
        self.init()
        item_id, _ = self.new_item("Run state")
        self.run_ghdl("transition", item_id, "READY")
        self.run_ghdl("transition", item_id, "IN_PROGRESS", "--worktree", "agent-a")
        self.assertEqual(
            {path.name for path in self.item_dir(item_id).iterdir()},
            {"task.md", "run-state.md"},
        )

    def test_wip_limit_is_per_worktree(self):
        self.init()
        first, _ = self.new_item("First")
        second, _ = self.new_item("Second")
        self.run_ghdl("transition", first, "READY")
        self.run_ghdl("transition", second, "READY")
        self.run_ghdl("transition", first, "IN_PROGRESS", "--worktree", "agent-a")
        self.run_ghdl(
            "transition", second, "IN_PROGRESS", "--worktree", "agent-a", expected=2
        )
        self.run_ghdl("transition", second, "IN_PROGRESS", "--worktree", "agent-b")
        self.run_ghdl("validate")

    def test_node_cannot_pass_before_dependency(self):
        self.init()
        item_id, _ = self.new_item("DAG dependency guard")
        self.run_ghdl("transition", item_id, "READY")
        self.run_ghdl("transition", item_id, "IN_PROGRESS")
        self.set_node(item_id, "IMPLEMENT", "PASS", 1, "premature evidence")
        self.run_ghdl("validate", expected=2)

    def test_duplicate_node_ids_are_rejected(self):
        self.init()
        item_id, _ = self.new_item("Duplicate nodes")
        self.run_ghdl("transition", item_id, "READY")
        self.run_ghdl("transition", item_id, "IN_PROGRESS")
        path = self.item_dir(item_id) / "run-state.md"
        text = path.read_text(encoding="utf-8")
        line = next(
            line
            for line in text.splitlines()
            if line.strip().startswith("|")
            and line.strip().strip("|").split("|")[0].strip() == "DISCOVER"
        )
        path.write_text(text.replace(line, line + "\n" + line), encoding="utf-8")
        self.run_ghdl("validate", expected=2)

    def test_implementation_transition_requires_inspect_and_implement_evidence(self):
        self.init()
        item_id, _ = self.new_item("Implementation gate")
        self.run_ghdl("transition", item_id, "READY")
        self.run_ghdl("transition", item_id, "IN_PROGRESS")
        self.run_ghdl("transition", item_id, "VERIFY", expected=2)
        self.pass_implementation_nodes(item_id)
        self.run_ghdl("transition", item_id, "VERIFY")

    def test_done_requires_all_nodes_checks_and_acceptance_evidence(self):
        self.init()
        item_id, _ = self.new_item("Completion gate")
        self.run_ghdl("transition", item_id, "READY")
        self.run_ghdl("transition", item_id, "IN_PROGRESS")
        self.pass_implementation_nodes(item_id)
        self.run_ghdl("transition", item_id, "VERIFY")
        self.run_ghdl("transition", item_id, "DONE", expected=2)
        self.prepare_done_evidence(item_id)
        self.run_ghdl("transition", item_id, "DONE")
        self.run_ghdl("validate")

    def test_checkbox_acceptance_syntax_is_not_supported(self):
        self.init()
        _item_id, task_path = self.new_item("Strict acceptance syntax")
        task = task_path.read_text(encoding="utf-8").replace(
            "- AC-1: The requested outcome is observable and testable.",
            "- [ ] AC-1: The requested outcome is observable and testable.",
        )
        task_path.write_text(task, encoding="utf-8")
        result = self.run_ghdl("transition", _item_id, "READY", expected=2)
        self.assertIn("acceptance criterion", result.stderr.lower())

    def test_archive_moves_eligible_items_and_writes_plain_index(self):
        self.init()
        first, _ = self.new_item("No dependencies")
        second, _ = self.new_item("Another independent item")
        self.run_ghdl("archive")
        for item_id in (first, second):
            self.assertFalse(self.item_dir(item_id).exists())
            self.assertTrue(self.item_dir(item_id, "archive").is_dir())
            self.assertTrue((self.item_dir(item_id, "archive") / "task.md").is_file())
        index = (self.root / "ghdl" / "archive" / "INDEX.md").read_text(
            encoding="utf-8"
        )
        self.assertEqual(
            index.splitlines(),
            sorted(
                [
                    "{} No dependencies".format(first),
                    "{} Another independent item".format(second),
                ]
            ),
        )
        self.assertNotIn("[", index)

    def test_archive_respects_incoming_and_outgoing_relationships(self):
        self.init()
        prerequisite, _ = self.new_item("Prerequisite")
        dependent, _ = self.new_item("Dependent", "--depends-on", prerequisite)
        blocked_prerequisite, _ = self.new_item("Still required")
        active_dependent, _ = self.new_item(
            "Active dependent", "--depends-on", blocked_prerequisite
        )
        self.set_item_status(prerequisite, "DONE")
        self.set_item_status(dependent, "CANCELLED")
        self.set_item_status(active_dependent, "BACKLOG")
        self.run_ghdl("board")
        result = self.run_ghdl("archive")
        self.assertTrue(self.item_dir(prerequisite, "archive").is_dir())
        self.assertTrue(self.item_dir(dependent, "archive").is_dir())
        self.assertTrue(self.item_dir(blocked_prerequisite).is_dir())
        self.assertTrue(self.item_dir(active_dependent).is_dir())
        self.assertIn("SKIPPED {}".format(blocked_prerequisite), result.stdout)
        self.assertIn("SKIPPED {}".format(active_dependent), result.stdout)

    def test_cancelled_dependency_is_terminal_for_archive(self):
        self.init()
        cancelled, _ = self.new_item("Cancelled prerequisite")
        dependent, _ = self.new_item("Depends on cancelled", "--depends-on", cancelled)
        self.set_item_status(cancelled, "CANCELLED")
        self.run_ghdl("board")
        self.run_ghdl("archive")
        self.assertTrue(self.item_dir(cancelled).is_dir())
        self.assertTrue(self.item_dir(dependent, "archive").is_dir())

    def test_archive_index_and_restore(self):
        self.init()
        item_id, _ = self.new_item("Restorable")
        self.run_ghdl("archive")
        index_path = self.root / "ghdl" / "archive" / "INDEX.md"
        self.assertIn(
            "{} Restorable".format(item_id), index_path.read_text(encoding="utf-8")
        )
        self.run_ghdl("restore", item_id)
        self.assertTrue(self.item_dir(item_id).is_dir())
        self.assertFalse(self.item_dir(item_id, "archive").exists())
        self.assertNotIn(item_id, index_path.read_text(encoding="utf-8"))

    def test_malformed_archive_index_prevents_archive(self):
        self.init()
        item_id, _ = self.new_item("Index check")
        index_path = self.root / "ghdl" / "archive" / "INDEX.md"
        index_path.write_text("not a valid index\n", encoding="utf-8")
        self.run_ghdl("archive", expected=2)
        self.assertTrue(self.item_dir(item_id).exists())
        self.assertEqual(index_path.read_text(encoding="utf-8"), "not a valid index\n")


if __name__ == "__main__":
    unittest.main()
