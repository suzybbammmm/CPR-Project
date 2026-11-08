"""재도전 저장 API: 서버 재검증, 최고 기록 랭킹, 관리자 전체 기록. 임시 DB 사용."""
import tempfile
import unittest
from pathlib import Path

from aiohttp.test_utils import TestClient, TestServer
import api_server
import db

GOOD = [{"depth_cm": 5.5, "bpm": 110, "recoil_pct": 95} for _ in range(4)]
POOR = [{"depth_cm": 2.0, "bpm": 50, "recoil_pct": 70} for _ in range(4)]


class RetryApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.old_path = db.DB_PATH
        db.DB_PATH = str(Path(self.temp.name) / "retry-api.db")
        self.conn = await db.init_db()
        self.client = TestClient(TestServer(api_server.create_app()))
        await self.client.start_server()

    async def asyncTearDown(self):
        await self.client.close()
        await self.conn.close()
        db.DB_PATH = self.old_path
        self.temp.cleanup()

    def body(self, uuid, events, claimed):
        return {"attempt_uuid": uuid, "session_uuid": "retry-api-session", "student_number": "20240001",
                "name": "김재도", "phone": "010-1234-5678", "player_order": 0, "player_count": 1,
                "elapsed_seconds": 30, "victim_type": "adult", "score": claimed, "scoring_version": 2,
                "compression_events": events}

    async def test_retry_flow_end_to_end(self):
        # A forged/high front-end score is re-validated and corrected by the server.
        first = await self.client.post("/api/v1/attempts", json=self.body("r1", POOR, 100))
        self.assertEqual(first.status, 201)
        data = await first.json()
        self.assertEqual((data["score"], data["score_corrected"]), (0, True))
        # Higher retry becomes the representative record.
        self.assertEqual((await self.client.post("/api/v1/attempts", json=self.body("r2", GOOD, 100))).status, 201)
        # A later lower retry must not displace it.
        self.assertEqual((await self.client.post("/api/v1/attempts", json=self.body("r3", POOR, 0))).status, 201)
        # Re-sending the same attempt (network retry / refresh) is idempotent.
        again = await self.client.post("/api/v1/attempts", json=self.body("r2", GOOD, 100))
        self.assertEqual(again.status, 200)
        self.assertTrue((await again.json())["existing"])

        board = await (await self.client.get("/api/v1/leaderboard", params={"scoring_version": "2"})).json()
        self.assertEqual(len(board["entries"]), 1)
        self.assertEqual((board["entries"][0]["score"], board["entries"][0]["attempt_count"]), (100, 3))
        self.assertEqual(board["stats"]["total_attempts"], 3)
        self.assertNotIn("01012345678", str(board))

        admin = await (await self.client.get("/api/v1/admin/attempts")).json()
        self.assertEqual((admin["total"], admin["valid_total"], admin["participant_total"]), (3, 3, 1))
        self.assertEqual(sorted(r["attempt_no"] for r in admin["attempts"]), [1, 2, 3])
        self.assertEqual([r["attempt_uuid"] for r in admin["attempts"] if r["is_best"]], ["r2"])
        self.assertEqual(len({r["student_number"] for r in admin["attempts"]}), 1)


if __name__ == "__main__":
    unittest.main()
