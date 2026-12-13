from fastapi.testclient import TestClient

from app.main import create_app


def test_lists_and_serves_splats(settings):
    splats = settings.data_dir / "splats"
    splats.mkdir()
    (splats / "site.spz").write_bytes(b"spz!")
    (splats / "notes.txt").write_text("ignored")

    with TestClient(create_app(settings)) as client:
        listing = client.get("/assets/splats").json()
        assert listing == [{"name": "site.spz", "url": "/files/splats/site.spz", "size_bytes": 4}]
        assert client.get("/files/splats/site.spz").content == b"spz!"
