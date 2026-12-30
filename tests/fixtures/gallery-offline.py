"""No external connections and no credentials required."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools/gallery"))
import meshy


class GalleryOffline(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dest = Path(temp.name)
        self.args = meshy.parse(["create", "--out", temp.name, "--prompt", "a colorful toy", "--yes"])
        self.key = patch.object(meshy, "key", return_value="fixture")
        self.api = patch.object(meshy, "api")
        self.key.start()
        self.call = self.api.start()
        self.addCleanup(self.key.stop)
        self.addCleanup(self.api.stop)

    def test_dry_run_and_limits(self):
        self.args.dry_run = True
        self.assertEqual(meshy.execute(self.args)["endpoint"], "text-to-3d")
        self.args.prompt = "x" * 801
        with self.assertRaises(ValueError):
            meshy.execute(self.args)
        self.args.prompt = "test"
        self.args.dry_run = self.args.yes = False
        with self.assertRaisesRegex(ValueError, "credits"):
            meshy.execute(self.args)
        self.call.assert_not_called()

    def test_only_one_post_and_separate_remesh(self):
        task_id = "fixture-id-1234"
        self.call.side_effect = [
            (202, {"result": task_id}),
            (200, {"id": task_id, "status": "SUCCEEDED", "consumed_credits": 30,
                   "output": {"model_urls": {"glb": "https://example.invalid/signed"}}}),
        ]
        meshy.execute(self.args)
        self.assertEqual(meshy.execute(self.args)["consumed_credits"], 30)
        self.assertEqual(self.call.call_count, 2)
        self.assertNotIn("signed", (self.dest / "create.json").read_text())
        self.args.prompt = "a different prompt"
        with self.assertRaisesRegex(ValueError, "differs"):
            meshy.execute(self.args)
        args = meshy.parse(["remesh", "--out", str(self.dest), "--dry-run"])
        remesh = meshy.execute(args)
        self.assertEqual(remesh["request"]["input_task_id"], task_id)
        self.assertEqual(remesh["request"]["target_polycount"], 10000)
        self.assertEqual(remesh["request"]["topology"], "triangle")
        for n in (100, 5000, 300000):
            args.triangles = n
            self.assertEqual(meshy.execute(args)["request"]["target_polycount"], n)
        for n in (99, 300001):
            args.triangles = n
            with self.assertRaisesRegex(ValueError, "Remesh target"):
                meshy.execute(args)

    def test_ambiguous_post_never_auto_retried(self):
        self.call.side_effect = RuntimeError("timeout")
        with self.assertRaises(RuntimeError):
            meshy.execute(self.args)
        with self.assertRaisesRegex(ValueError, "Uncertain"):
            meshy.execute(self.args)
        self.call.assert_called_once()

    def test_public_receipt_omits_image_contents(self):
        fixture = self.dest / "front.png"
        fixture.write_bytes(b"\x89PNG\r\n\x1a\n" + bytes(50))
        args = meshy.parse(["create", "--views", str(fixture), "--texture-views", str(fixture),
                            "--out", str(self.dest), "--dry-run"])
        data = meshy.execute(args)
        self.assertNotIn("base64", json.dumps(data))
        self.assertEqual(data["request"]["image_urls"], data["request"]["texture_image_urls"])
        self.call.assert_not_called()

    def test_optional_texture_and_unchanged_image_order(self):
        a, b = self.dest / "side 2.JPG", self.dest / "01.webp"
        a.write_bytes(b"\xff\xd8\xff" + bytes(50))
        b.write_bytes(b"RIFF" + bytes(4) + b"WEBP" + bytes(50))
        args = meshy.parse(["create", "--out", str(self.dest), "--views", str(a), "--dry-run"])
        endpoint, body, receipt = meshy.request(args)
        self.assertEqual(endpoint, "multi-image-to-3d")
        self.assertNotIn("texture_image_urls", body)
        self.assertNotIn("texture_image_urls", receipt)
        self.assertEqual(len(body["image_urls"]), 1)
        self.assertTrue(body["image_urls"][0].startswith("data:image/jpeg;base64,"))
        args.views = [b, a, a, b]
        args.texture_views = [b]
        _, body, receipt = meshy.request(args)
        self.assertEqual([x["file"] for x in receipt["image_urls"]], [b.name, a.name, a.name, b.name])
        self.assertEqual(body["texture_image_urls"], [body["image_urls"][0]])
        self.assertTrue(body["image_urls"][0].startswith("data:image/webp;base64,"))
        for arg, field in (("views", "image_urls"), ("texture_views", "texture_image_urls")):
            args.views = [a]
            setattr(args, arg, [a] * 5)
            with self.assertRaisesRegex(ValueError, field):
                meshy.execute(args)
        self.call.assert_not_called()


if __name__ == "__main__":
    main()
