"""One localhost: the API under /api, the built web app (with its own routes) everywhere else."""

from fastapi.testclient import TestClient

from app import serve


def test_api_and_web_on_one_server(tmp_path, monkeypatch):
    monkeypatch.setenv("HAVENLAND_DATA_DIR", str(tmp_path / "data"))
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>Havenland</html>", encoding="utf-8")
    (dist / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    with TestClient(serve.build(dist)) as c:
        assert c.get("/api/health").status_code == 200
        assert c.get("/api/auth/me").json() is None  # the API's own startup ran (accounts open)
        assert c.get("/assets/app.js").text == "console.log(1)"
        for page in ("/", "/app", "/settings", "/report/abc123"):
            r = c.get(page)
            assert r.status_code == 200 and "Havenland" in r.text, page


def test_says_when_the_web_app_isnt_built(tmp_path, monkeypatch):
    monkeypatch.setenv("HAVENLAND_DATA_DIR", str(tmp_path / "data"))
    with TestClient(serve.build(tmp_path / "nothing")) as c:
        assert "npm run build" in c.get("/").json()["error"]
