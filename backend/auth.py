"""
Authentication, session management, and solution comment attribution helpers.
"""
from datetime import datetime, timezone
import re
import secrets
import threading

from .pfs_client import DEFAULT_PFS_PORT, PFS_SITES

_HUNTSVILLE_SITE = next(
    (s for s in PFS_SITES if s.get("key") == "huntsville"),
    {
        "key": "huntsville",
        "name": "Huntsville",
        "database": "PFSHSP4",
        "host": "pfs-gw-hsp4.corp.bench.com",
        "port": DEFAULT_PFS_PORT,
    },
)

AUTH_PFS_SITE_KEY = _HUNTSVILLE_SITE["key"]
AUTH_PFS_SITE_NAME = _HUNTSVILLE_SITE["name"]
AUTH_PFS_DATABASE = _HUNTSVILLE_SITE["database"]
AUTH_PFS_HOST = _HUNTSVILLE_SITE["host"]
AUTH_PFS_PORT = int(_HUNTSVILLE_SITE.get("port") or DEFAULT_PFS_PORT)

_COMMENT_PREFIX_RE = re.compile(r"^\[([^\[\]|]+?)(?:\s*\|\s*([^\[\]]+?))?\]:\s*(.*)$")


def normalize_display_username(user_id):
    """Strips any Windows/domain prefix (e.g. 'BEI\\jdoe' -> 'jdoe') while preserving casing."""
    cleaned = str(user_id or "").strip()
    if "\\" in cleaned:
        cleaned = cleaned.rsplit("\\", 1)[-1]
    elif "/" in cleaned:
        cleaned = cleaned.rsplit("/", 1)[-1]
    return cleaned.strip()


def format_comment_timestamp(dt=None):
    """Formats a timestamp in local M/D/YYYY h:mm AM/PM style for comment attribution."""
    target = dt if dt is not None else datetime.now()
    hr24 = target.hour
    ampm = "PM" if hr24 >= 12 else "AM"
    hr12 = (hr24 % 12) or 12
    return f"{target.month}/{target.day}/{target.year} {hr12}:{target.minute:02d} {ampm}"


def stamp_solution_comment(previous_comment, new_comment, username, timestamp=None):
    """
    Stamps new or modified lines in a solution memo with '[username | timestamp]: '.
    - Any unchanged line already present in previous_comment (including legacy unprefixed
      lines or prior authors' timestamped lines) is preserved verbatim.
    - Newly added or modified lines are stamped with '[username | M/D/YYYY h:mm AM/PM]: '.
    - Clearing the memo returns ''.
    """
    user_clean = normalize_display_username(username)
    new_norm = str(new_comment or "").replace("\r\n", "\n").replace("\r", "\n")
    if not new_norm.strip():
        return ""

    prev_norm = str(previous_comment or "").replace("\r\n", "\n").replace("\r", "\n")
    prev_lines = {
        line.strip()
        for line in prev_norm.split("\n")
        if line and line.strip()
    }
    ts = str(timestamp or "").strip() or format_comment_timestamp()

    result_lines = []
    for raw_line in new_norm.split("\n"):
        stripped = raw_line.strip()
        if not stripped:
            continue
        if stripped in prev_lines:
            result_lines.append(stripped)
            continue
        match = _COMMENT_PREFIX_RE.match(stripped)
        if match:
            body = match.group(3).strip()
            if not body:
                continue
            result_lines.append(f"[{user_clean} | {ts}]: {body}")
        else:
            result_lines.append(f"[{user_clean} | {ts}]: {stripped}")

    return "\n".join(result_lines)


def append_solution_comment(previous_comment, new_addition, username, timestamp=None):
    """
    Appends new comment line(s) onto previous_comment in oldest-on-top order.
    Preserves all existing lines (including legacy unprefixed lines) verbatim on top,
    and stamps each non-empty added line at the bottom with '[username | timestamp]: '.
    """
    user_clean = normalize_display_username(username)
    prev_norm = str(previous_comment or "").replace("\r\n", "\n").replace("\r", "\n")
    existing_lines = [line.strip() for line in prev_norm.split("\n") if line and line.strip()]

    add_norm = str(new_addition or "").replace("\r\n", "\n").replace("\r", "\n")
    if not add_norm.strip():
        return "\n".join(existing_lines)

    ts = str(timestamp or "").strip() or format_comment_timestamp()
    added_lines = []
    for raw_line in add_norm.split("\n"):
        stripped = raw_line.strip()
        if not stripped:
            continue
        match = _COMMENT_PREFIX_RE.match(stripped)
        if match:
            body = match.group(3).strip()
            if not body:
                continue
            added_lines.append(f"[{user_clean} | {ts}]: {body}")
        else:
            added_lines.append(f"[{user_clean} | {ts}]: {stripped}")

    if not added_lines:
        return "\n".join(existing_lines)
    return "\n".join(existing_lines + added_lines)


def public_session_info(sess):
    """Returns non-sensitive session metadata safe to send to clients."""
    if not sess:
        return None
    return {
        "username": sess.get("username", ""),
        "rawUserId": sess.get("raw_user_id", ""),
        "siteKey": AUTH_PFS_SITE_KEY,
        "siteName": AUTH_PFS_SITE_NAME,
        "database": sess.get("database", AUTH_PFS_DATABASE),
        "createdAt": sess.get("created_at", ""),
    }


class SessionManager:
    """Thread-safe in-memory store for authenticated PFS user sessions."""

    def __init__(self):
        self._lock = threading.Lock()
        self._sessions = {}

    def create_session(self, raw_user_id, password, host, port, database):
        token = secrets.token_urlsafe(32)
        raw_clean = str(raw_user_id or "").strip()
        username = normalize_display_username(raw_clean)
        created_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        sess = {
            "token": token,
            "raw_user_id": raw_clean,
            "username": username,
            "password": str(password or ""),
            "host": str(host or "").strip(),
            "port": int(port),
            "database": str(database or "").strip(),
            "created_at": created_at,
        }
        with self._lock:
            self._sessions[token] = sess
        return dict(sess)

    def get_session(self, token):
        if not token:
            return None
        with self._lock:
            sess = self._sessions.get(token)
            return dict(sess) if sess else None

    def delete_session(self, token):
        if not token:
            return False
        with self._lock:
            return self._sessions.pop(token, None) is not None

    def clear_all(self):
        with self._lock:
            self._sessions.clear()


session_manager = SessionManager()
