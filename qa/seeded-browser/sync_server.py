"""A made-up sync server for the browser checks. Same answers as supabase/migrations and Supabase sign-in, kept in memory."""
import json

EMAIL, PASSWORD = "owner@example.test", "synthetic-browser-password"


class MadeUpSyncServer:
    def __init__(self):
        self.rows, self.change, self.copy, self.online, self.requests = {}, 0, "copy-1", True, []

    def reply(self, method, path, query, body, access):
        """(status, answer). path starts after the server address; query is a dict of plain values."""
        self.requests.append((method, path))
        body = json.loads(body) if body else {}
        if path == "/auth/v1/token":
            if query.get("grant_type") == "password" and (body.get("email"), body.get("password")) != (EMAIL, PASSWORD):
                return 400, {"error_code": "invalid_credentials"}
            return 200, {"access_token": "made-up-access", "refresh_token": "made-up-refresh", "expires_in": 3600}
        if path == "/auth/v1/logout":
            return 204, None
        if access != "Bearer made-up-access":
            return 401, {}
        if path == "/rest/v1/sync_state":
            return 200, [{"copy_id": self.copy, "format": 1, "change": self.change}]
        if path == "/rest/v1/records":
            after = int(query["change"].removeprefix("gt."))
            return 200, sorted((r for r in self.rows.values() if r["change"] > after), key=lambda r: r["change"])[:1000]
        if path == "/rest/v1/rpc/save_records":
            return 200, {"results": [self.save(item) for item in body["items"]], "change": self.change}
        return 404, {}

    def save(self, item):
        name = json.dumps(item["key"])
        version = self.rows.get(name, {"version": 0})["version"]
        if version != item["expected"]:
            return {"refused": "version"}
        self.change += 1
        self.rows[name] = {"key": item["key"], "value": item["value"], "version": version + 1, "change": self.change}
        return {"version": version + 1}

    def other_device(self, kind, value, *key):
        """Another device saves or, with None, removes one record."""
        full = [kind, *key]
        version = self.rows.get(json.dumps(full), {"version": 0})["version"]
        assert "version" in self.save({"key": full, "value": value, "expected": version})
