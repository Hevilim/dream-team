"""Profile, avatar and user directory."""

from tests.utils import API, PASSWORD, demo, error_code, execute, logs_for, png_bytes, register


async def test_update_profile_and_encryption_at_rest(client):
    account = await register(client, "profile1")
    response = await client.patch(
        f"{API}/users/me",
        json={
            "full_name": "Aliya N",
            "phone": "+7 701 123 45 67",
            "bio": "Secret bio",
            "language": "kk",
        },
        headers=account.headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert (body["full_name"], body["phone"], body["bio"], body["language"]) == (
        "Aliya N",
        "+7 701 123 45 67",
        "Secret bio",
        "kk",
    )
    # FR-34: the database only holds ciphertext.
    ((phone, bio),) = await execute("SELECT phone, bio FROM users WHERE id = :id", id=account.id)
    assert "701" not in phone and "Secret" not in bio
    assert phone.startswith("gAAAA") and bio.startswith("gAAAA")
    assert len(await logs_for(account.id, "user.profile_updated")) == 1


async def test_update_profile_clears_optional_fields(client):
    account = await register(client)
    await client.patch(
        f"{API}/users/me", json={"phone": "+77011234567", "bio": "x"}, headers=account.headers
    )
    response = await client.patch(
        f"{API}/users/me", json={"phone": "", "bio": None}, headers=account.headers
    )
    assert response.status_code == 200
    assert response.json()["phone"] is None and response.json()["bio"] is None


async def test_update_profile_validation_and_conflicts(client):
    alice = await register(client, "alice_u")
    await register(client, "bob_u")
    bad_phone = await client.patch(
        f"{API}/users/me", json={"phone": "call me"}, headers=alice.headers
    )
    assert bad_phone.status_code == 422
    assert bad_phone.json()["error"]["fields"] == {"phone": "invalid_format"}
    taken = await client.patch(f"{API}/users/me", json={"username": "BOB_U"}, headers=alice.headers)
    assert taken.status_code == 409 and error_code(taken) == "username_taken"
    taken = await client.patch(
        f"{API}/users/me", json={"email": "bob_u@example.com"}, headers=alice.headers
    )
    assert taken.status_code == 409 and error_code(taken) == "email_taken"
    # Changing only the case of one's own username is fine.
    same = await client.patch(
        f"{API}/users/me", json={"username": "Alice_U"}, headers=alice.headers
    )
    assert same.status_code == 200 and same.json()["username"] == "Alice_U"


async def test_avatar_upload_is_validated_and_served_publicly(client, upload_dir):
    account = await register(client)
    response = await client.post(
        f"{API}/users/me/avatar",
        files={"file": ("me.png", png_bytes(900), "image/png")},
        headers=account.headers,
    )
    assert response.status_code == 200, response.text
    url = response.json()["avatar_url"]
    assert url.startswith("http://test/api/v1/media/avatars/") and url.endswith(".webp")
    public = await client.get(url)  # no Authorization header
    assert public.status_code == 200
    assert public.headers["content-type"] == "image/webp"
    assert public.headers["x-content-type-options"] == "nosniff"
    assert public.content[:4] == b"RIFF"

    # Replacing removes the old file; deleting removes the new one.
    second = await client.post(
        f"{API}/users/me/avatar",
        files={"file": ("me.png", png_bytes(32, "blue"), "image/png")},
        headers=account.headers,
    )
    assert second.json()["avatar_url"] != url
    assert (await client.get(url)).status_code == 404
    removed = await client.delete(f"{API}/users/me/avatar", headers=account.headers)
    assert removed.status_code == 200 and removed.json()["avatar_url"] is None
    assert list((upload_dir / "avatars").glob("*.webp")) == []


async def test_avatar_rejects_fake_images_and_big_files(client):
    account = await register(client)
    fake = await client.post(
        f"{API}/users/me/avatar",
        files={"file": ("evil.png", b"<script>alert(1)</script>", "image/png")},
        headers=account.headers,
    )
    assert fake.status_code == 415 and error_code(fake) == "file_type_not_allowed"
    big = await client.post(
        f"{API}/users/me/avatar",
        files={"file": ("big.png", b"\x89PNG" + b"0" * (2 * 1024 * 1024 + 50_000), "image/png")},
        headers=account.headers,
    )
    assert big.status_code == 413 and error_code(big) == "file_too_large"
    missing = await client.post(f"{API}/users/me/avatar", json={}, headers=account.headers)
    assert missing.status_code == 422
    assert (await client.get(f"{API}/media/avatars/../../etc/passwd")).status_code == 404
    assert (await client.get(f"{API}/media/avatars/nope.webp")).status_code == 404


async def test_user_search_rules(client):
    me = await register(client, "searcher", full_name="Zarina Search")
    target = await register(client, "zarema_k", full_name="Zarema K")
    inactive = await register(client, "zara_inactive")
    await execute("UPDATE users SET is_active = false WHERE id = :id", id=inactive.id)
    await demo(client)  # creates a guest and the sample teammates

    found = await client.get(f"{API}/users", params={"q": "ZAR"}, headers=me.headers)
    assert found.status_code == 200
    assert [u["id"] for u in found.json()] == [target.id]  # not self, not inactive
    assert set(found.json()[0]) == {"id", "username", "full_name", "avatar_url"}
    by_name = await client.get(f"{API}/users", params={"q": "rema k"}, headers=me.headers)
    assert [u["id"] for u in by_name.json()] == [target.id]
    assert (await client.get(f"{API}/users", params={"q": "z"}, headers=me.headers)).json() == []
    # Real users never see sample teammates or demo guests.
    assert (
        await client.get(f"{API}/users", params={"q": "aigerim"}, headers=me.headers)
    ).json() == []
    assert (
        await client.get(f"{API}/users", params={"q": "guest_"}, headers=me.headers)
    ).json() == []
    assert (await client.get(f"{API}/users", params={"q": "%"}, headers=me.headers)).json() == []


async def test_public_profile(client):
    me = await register(client)
    other = await register(client, "shown", full_name="Shown User")
    response = await client.get(f"{API}/users/{other.id}", headers=me.headers)
    assert response.status_code == 200
    assert set(response.json()) == {
        "id",
        "username",
        "full_name",
        "avatar_url",
        "bio",
        "role",
        "created_at",
    }
    missing = await client.get(
        f"{API}/users/00000000-0000-0000-0000-000000000000", headers=me.headers
    )
    assert missing.status_code == 404
    assert (await client.get(f"{API}/users/{other.id}")).status_code == 401


async def test_password_is_never_trimmed(client):
    account = await register(client, password=" Passw0rd with spaces ")
    wrong = await client.post(
        f"{API}/auth/login",
        json={"identifier": account.user["username"], "password": "Passw0rd with spaces"},
    )
    assert wrong.status_code == 401
    ok = await client.post(
        f"{API}/auth/login",
        json={"identifier": account.user["username"], "password": " Passw0rd with spaces "},
    )
    assert ok.status_code == 200
    assert account.password != PASSWORD
