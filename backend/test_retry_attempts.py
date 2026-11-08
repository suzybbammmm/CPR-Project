"""재도전(retry) 기록 보존 + 최고 점수 대표 기록 테스트. 실행마다 임시 DB를 사용한다."""
import tempfile
import unittest
from pathlib import Path

import db


def attempt(uuid, session_id, participant_id, score, **extra):
    base = {
        "attempt_uuid": uuid, "session_id": session_id, "participant_id": participant_id,
        "player_order": 0, "score": score, "grade": "A", "scoring_version": 2,
        "depth_good_percent": 50, "rate_good_percent": 50, "max_combo": 1,
        "compression_count": 10, "victim_type": "adult",
    }
    base.update(extra)
    return base


class RetryAttemptTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.old_path = db.DB_PATH
        db.DB_PATH = str(Path(self.temp.name) / "retry.db")
        self.conn = await db.init_db()
        self.event_id = await db.get_or_create_auto_event(self.conn)
        self.session_id = await db.create_session(self.conn, self.event_id, "retry-session", "adult", 1, "live")
        self.pid = await db.get_or_create_participant(self.conn, self.event_id, "20240001", "김재도", "01012345678")

    async def asyncTearDown(self):
        await self.conn.close()
        db.DB_PATH = self.old_path
        self.temp.cleanup()

    async def board(self):
        return await db.get_leaderboard(self.conn, self.event_id, "adult", 2)

    async def test_every_attempt_is_kept_but_leaderboard_shows_only_the_best(self):
        for i, score in enumerate([60, 85, 70]):
            await db.save_attempt(self.conn, attempt(f"a{i}", self.session_id, self.pid, score))
        rows = await self.board()
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]["score"], rows[0]["attempt_count"]), (85, 3))
        admin = await db.get_admin_attempts(self.conn)
        self.assertEqual(admin["total"], 3)
        self.assertEqual(admin["participant_total"], 1)
        self.assertEqual(sorted(r["attempt_no"] for r in admin["attempts"]), [1, 2, 3])
        best = [r for r in admin["attempts"] if r["is_best"]]
        self.assertEqual([(r["score"], r["attempt_no"]) for r in best], [(85, 2)])

    async def test_lower_retry_keeps_old_best_and_higher_retry_replaces_it(self):
        await db.save_attempt(self.conn, attempt("first", self.session_id, self.pid, 80, xp=80, max_combo=5))
        await db.save_attempt(self.conn, attempt("lower", self.session_id, self.pid, 50, xp=50))
        rows = await self.board()
        self.assertEqual((rows[0]["score"], rows[0]["xp"], rows[0]["max_combo"]), (80, 80, 5))
        await db.save_attempt(self.conn, attempt("higher", self.session_id, self.pid, 95, xp=95, max_combo=9))
        rows = await self.board()
        self.assertEqual((rows[0]["score"], rows[0]["xp"], rows[0]["max_combo"], rows[0]["attempt_count"]), (95, 95, 9, 3))

    async def test_equal_scores_use_documented_tie_break_order(self):
        await db.save_attempt(self.conn, attempt("t1", self.session_id, self.pid, 80, depth_good_percent=60, rate_good_percent=90, max_combo=9))
        await db.save_attempt(self.conn, attempt("t2", self.session_id, self.pid, 80, depth_good_percent=70, rate_good_percent=10, max_combo=1))
        self.assertEqual((await self.board())[0]["depth_good_percent"], 70)  # depth% beats rate% and combo
        await db.save_attempt(self.conn, attempt("t3", self.session_id, self.pid, 80, depth_good_percent=70, rate_good_percent=20, max_combo=1))
        self.assertEqual((await self.board())[0]["rate_good_percent"], 20)
        await db.save_attempt(self.conn, attempt("t4", self.session_id, self.pid, 80, depth_good_percent=70, rate_good_percent=20, max_combo=4))
        self.assertEqual((await self.board())[0]["max_combo"], 4)
        await db.save_attempt(self.conn, attempt("t5", self.session_id, self.pid, 80, depth_good_percent=70, rate_good_percent=20, max_combo=4))
        admin = await db.get_admin_attempts(self.conn)
        self.assertEqual([r["attempt_uuid"] for r in admin["attempts"] if r["is_best"]], ["t4"])  # earlier wins last tie

    async def test_same_attempt_uuid_is_never_stored_twice(self):
        first = await db.save_attempt(self.conn, attempt("dup", self.session_id, self.pid, 70))
        second = await db.save_attempt(self.conn, attempt("dup", self.session_id, self.pid, 99))
        self.assertFalse(first["existing"])
        self.assertTrue(second["existing"])
        self.assertEqual(second["id"], first["id"])
        self.assertEqual((await db.get_admin_attempts(self.conn))["total"], 1)
        self.assertEqual((await self.board())[0]["score"], 70)

    async def test_invalidated_best_falls_back_and_counts_stay_consistent(self):
        await db.save_attempt(self.conn, attempt("x1", self.session_id, self.pid, 60))
        top = await db.save_attempt(self.conn, attempt("x2", self.session_id, self.pid, 90))
        await db.invalidate_attempt(self.conn, top["id"], "테스트")
        self.assertEqual((await self.board())[0]["score"], 60)
        admin = await db.get_admin_attempts(self.conn)
        self.assertEqual((admin["total"], admin["valid_total"]), (2, 1))
        self.assertEqual((await db.get_stats(self.conn))["total_attempts"], admin["valid_total"])
        self.assertEqual([r["score"] for r in admin["attempts"] if r["is_best"]], [60])

    async def test_best_is_kept_per_scoring_version_for_old_records(self):
        await db.save_attempt(self.conn, attempt("v1", self.session_id, self.pid, 40, scoring_version=1))
        await db.save_attempt(self.conn, attempt("v2", self.session_id, self.pid, 30, scoring_version=2))
        self.assertEqual((await db.get_leaderboard(self.conn, self.event_id, "adult", 1))[0]["score"], 40)
        self.assertEqual((await self.board())[0]["score"], 30)
        self.assertEqual(sum(r["is_best"] for r in (await db.get_admin_attempts(self.conn))["attempts"]), 2)

    async def test_public_ranking_stays_masked(self):
        await db.save_attempt(self.conn, attempt("m1", self.session_id, self.pid, 70))
        row = (await self.board())[0]
        self.assertEqual(row["masked_name"], "김*도")
        self.assertEqual(row["masked_student_number"], "2024****")
        for hidden in ("phone", "name", "student_number"):
            self.assertNotIn(hidden, row)


if __name__ == "__main__":
    unittest.main()
